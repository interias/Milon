"""Fortschritts-/Optik-Fotos: Timeline-Einträge mit bis zu 5 Ansichten.
Bilder werden serverseitig vereinheitlicht (RGB, max. Kante 1080 px, JPEG q85) und im
statischen Dateisystem (data/progress/) abgelegt. Ausgeliefert über /media/progress/<datei>."""
from __future__ import annotations

import os
import re
import uuid
from datetime import date as date_cls
from datetime import datetime
from io import BytesIO
from pathlib import Path

from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from PIL import Image, ImageOps
from sqlalchemy import select
from sqlmodel import Session

from ..config import PROGRESS_DIR
from ..db import engine
from ..models import ProgressEntry

router = APIRouter(prefix="/progress", tags=["progress"])

VIEWS = ["front", "side", "back", "pose1", "pose2"]
MAX_SIDE = 1080
JPEG_Q = 85


def _save_image(file: UploadFile) -> str:
    raw = file.file.read()
    if not raw:
        raise ValueError("leere Datei")
    img = Image.open(BytesIO(raw))
    img = ImageOps.exif_transpose(img)  # Orientierung aus EXIF anwenden
    img = img.convert("RGB")
    w, h = img.size
    if max(w, h) > MAX_SIDE:
        scale = MAX_SIDE / max(w, h)
        img = img.resize((round(w * scale), round(h * scale)))
    name = uuid.uuid4().hex + ".jpg"
    img.save(PROGRESS_DIR / name, "JPEG", quality=JPEG_Q, optimize=True)
    return name


def _to_dict(e: ProgressEntry) -> dict:
    return {
        "id": e.id,
        "taken_on": e.taken_on.isoformat(),
        "note": e.note,
        "photos": {v: getattr(e, v) for v in VIEWS},
        "created_at": e.created_at.isoformat() if e.created_at else None,
    }


def _unlink(filename: str | None) -> None:
    if filename:
        try:
            (PROGRESS_DIR / filename).unlink(missing_ok=True)
            for width in THUMB_WIDTHS:
                (THUMB_DIR / str(width) / filename).unlink(missing_ok=True)
        except OSError:
            pass


# Vorschaubilder (Phase 3): /media/progress/<datei>?w=320 — einmal erzeugt, liegen unter
# data/progress/thumbs/<breite>/. Dateinamen sind zufällige IDs, ein Bild ändert sich nie unter
# seinem Namen (neues Foto = neuer Name) → dauerhaft cachebar.
THUMB_DIR = PROGRESS_DIR / "thumbs"
THUMB_WIDTHS = (160, 320, 640)
THUMB_Q = 80
IMMUTABLE = "public, max-age=31536000, immutable"
_NAME = re.compile(r"^[0-9a-f]{32}\.jpg$")

media_router = APIRouter(prefix="/media/progress", tags=["progress"])


def thumbnail(filename: str, width: int) -> Path:
    """Pfad des Vorschaubilds (erzeugt es beim ersten Aufruf). Nie breiter als das Original."""
    target = THUMB_DIR / str(width) / filename
    if target.exists():
        return target
    with Image.open(PROGRESS_DIR / filename) as img:
        img = img.convert("RGB")
        if img.width > width:
            img = img.resize((width, round(img.height * width / img.width)), Image.Resampling.LANCZOS)
        target.parent.mkdir(parents=True, exist_ok=True)
        tmp = target.with_suffix(".tmp")
        img.save(tmp, "JPEG", quality=THUMB_Q, optimize=True, progressive=True)
        os.replace(tmp, target)  # atomar: parallele Abrufe sehen nie eine halbe Datei
    return target


@media_router.get("/{filename}")
def media(filename: str, w: int | None = None) -> FileResponse:
    if not _NAME.match(filename) or not (PROGRESS_DIR / filename).is_file():
        raise HTTPException(404, "Foto nicht gefunden")
    if w is None:
        path = PROGRESS_DIR / filename
    elif w in THUMB_WIDTHS:
        path = thumbnail(filename, w)
    else:
        raise HTTPException(422, f"Breite muss eine von {THUMB_WIDTHS} sein")
    return FileResponse(path, media_type="image/jpeg", headers={"Cache-Control": IMMUTABLE})


@router.get("")
def list_entries() -> list[dict]:
    with Session(engine) as s:
        rows = s.execute(
            select(ProgressEntry).order_by(ProgressEntry.taken_on.desc(), ProgressEntry.id.desc())
        ).scalars().all()
        return [_to_dict(e) for e in rows]


@router.post("")
def create_entry(
    taken_on: str = Form(...),
    note: str = Form(""),
    front: UploadFile | None = File(None),
    side: UploadFile | None = File(None),
    back: UploadFile | None = File(None),
    pose1: UploadFile | None = File(None),
    pose2: UploadFile | None = File(None),
) -> dict:
    try:
        d = date_cls.fromisoformat(taken_on)
    except ValueError:
        raise HTTPException(status_code=422, detail="Ungültiges Datum (YYYY-MM-DD).")

    files = {"front": front, "side": side, "back": back, "pose1": pose1, "pose2": pose2}
    saved: dict[str, str] = {}
    for view, f in files.items():
        if f is not None and (f.filename or "").strip():
            try:
                saved[view] = _save_image(f)
            except Exception as e:  # noqa: BLE001
                raise HTTPException(status_code=400, detail=f"Bild '{view}' nicht verarbeitbar: {e}")

    with Session(engine) as s:
        entry = ProgressEntry(taken_on=d, note=(note.strip() or None), created_at=datetime.now(), **saved)
        s.add(entry)
        s.commit()
        s.refresh(entry)
        return _to_dict(entry)


@router.put("/{entry_id}")
def update_entry(
    entry_id: int,
    taken_on: str = Form(...),
    note: str = Form(""),
    cleared: str = Form(""),  # kommagetrennte Ansichten, deren Foto entfernt werden soll
    front: UploadFile | None = File(None),
    side: UploadFile | None = File(None),
    back: UploadFile | None = File(None),
    pose1: UploadFile | None = File(None),
    pose2: UploadFile | None = File(None),
) -> dict:
    """Aktualisiert einen Eintrag: Datum/Notiz immer; je Ansicht — neues Bild = ersetzen
    (altes löschen), Name in `cleared` = entfernen, sonst behalten."""
    try:
        d = date_cls.fromisoformat(taken_on)
    except ValueError:
        raise HTTPException(status_code=422, detail="Ungültiges Datum (YYYY-MM-DD).")

    files = {"front": front, "side": side, "back": back, "pose1": pose1, "pose2": pose2}
    clear_set = {v.strip() for v in cleared.split(",") if v.strip()}
    with Session(engine) as s:
        entry = s.get(ProgressEntry, entry_id)
        if not entry:
            raise HTTPException(status_code=404, detail="Eintrag nicht gefunden")
        entry.taken_on = d
        entry.note = note.strip() or None
        for view, f in files.items():
            old = getattr(entry, view)
            if f is not None and (f.filename or "").strip():
                try:
                    new = _save_image(f)
                except Exception as e:  # noqa: BLE001
                    raise HTTPException(status_code=400, detail=f"Bild '{view}' nicht verarbeitbar: {e}")
                _unlink(old)
                setattr(entry, view, new)
            elif view in clear_set:
                _unlink(old)
                setattr(entry, view, None)
        s.add(entry)
        s.commit()
        s.refresh(entry)
        return _to_dict(entry)


@router.delete("/{entry_id}")
def delete_entry(entry_id: int) -> dict:
    with Session(engine) as s:
        entry = s.get(ProgressEntry, entry_id)
        if not entry:
            raise HTTPException(status_code=404, detail="Eintrag nicht gefunden")
        for view in VIEWS:
            _unlink(getattr(entry, view))
        s.delete(entry)
        s.commit()
    return {"deleted": entry_id}
