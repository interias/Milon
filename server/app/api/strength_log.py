"""Krafttraining in Milon loggen: Vorlagen, Übungskatalog, laufende Einheit (siehe metrics.strength_log)."""
from __future__ import annotations

from fastapi import APIRouter, BackgroundTasks, HTTPException
from pydantic import BaseModel

from ..metrics import strength_log

router = APIRouter(prefix="/training", tags=["training"])


@router.get("/catalog")
def training_catalog(refresh: bool = False) -> dict:
    return strength_log.catalog(refresh)


@router.get("/previous")
def training_previous(template_id: str | None = None, name: str | None = None) -> dict:
    return {"previous": strength_log.previous(template_id, name)}


@router.get("/templates")
def training_templates() -> dict:
    return strength_log.templates()


class TemplateInput(BaseModel):
    name: str
    notes: str | None = None
    exercises: list[dict]


@router.post("/templates")
def training_template_create(body: TemplateInput) -> dict:
    try:
        return strength_log.save_template(body.model_dump())
    except ValueError as exc:
        raise HTTPException(422, str(exc))


@router.put("/templates/{template_id}")
def training_template_update(template_id: int, body: TemplateInput) -> dict:
    try:
        return strength_log.save_template(body.model_dump(), template_id)
    except KeyError:
        raise HTTPException(404, "Unbekannte Vorlage.")
    except ValueError as exc:
        raise HTTPException(422, str(exc))


@router.delete("/templates/{template_id}")
def training_template_delete(template_id: int) -> dict:
    if not strength_log.delete_template(template_id):
        raise HTTPException(404, "Unbekannte Vorlage.")
    return {"deleted": template_id}


@router.get("/session")
def training_session() -> dict:
    return {"session": strength_log.active(), "recent": strength_log.recent()}


class StartInput(BaseModel):
    origin: str | None = None   # "plan:ok", "tpl:3" oder leer = leeres Training


@router.post("/session")
def training_start(body: StartInput) -> dict:
    try:
        return strength_log.start(body.origin)
    except RuntimeError as exc:
        raise HTTPException(409, str(exc))
    except KeyError:
        raise HTTPException(404, "Unbekannter Plan bzw. unbekannte Vorlage.")


class StateInput(BaseModel):
    state: dict
    title: str | None = None


@router.put("/session")
def training_update(body: StateInput) -> dict:
    result = strength_log.update(body.state, body.title)
    if result is None:
        raise HTTPException(404, "Es läuft kein Training.")
    return result


class ExerciseInput(BaseModel):
    template_id: str | None = None
    name: str
    type: str | None = None
    rest_s: int | None = None
    sets: int = 3


@router.post("/session/exercise")
def training_exercise(body: ExerciseInput) -> dict:
    """Neue Übung für die laufende Einheit (mit Vorher-Werten); die Oberfläche hängt sie selbst an."""
    return strength_log.session_exercise(body.model_dump())


@router.delete("/session")
def training_discard() -> dict:
    if not strength_log.discard():
        raise HTTPException(404, "Es läuft kein Training.")
    return {"discarded": True}


class FinishInput(BaseModel):
    title: str | None = None
    notes: str | None = None
    to_hevy: bool = True
    template_name: str | None = None   # gesetzt = als neue eigene Vorlage speichern


def _refresh_routines() -> None:
    from ..sync import scheduler
    scheduler.sync_hevy_routines()


@router.post("/session/finish")
def training_finish(body: FinishInput, background: BackgroundTasks) -> dict:
    try:
        result = strength_log.finish(body.title, body.notes, body.to_hevy, body.template_name)
    except LookupError as exc:
        raise HTTPException(404, str(exc))
    except ValueError as exc:
        raise HTTPException(422, str(exc))
    background.add_task(_refresh_routines)   # neue Sätze → neue Vorschläge in den Hevy-Routinen
    return result


@router.post("/sessions/{session_id}/hevy")
def training_send_to_hevy(session_id: int) -> dict:
    try:
        return strength_log.send_saved(session_id)
    except KeyError:
        raise HTTPException(404, "Unbekanntes Training.")
    except RuntimeError as exc:
        raise HTTPException(409, str(exc))
