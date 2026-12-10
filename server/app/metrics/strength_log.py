"""Krafttraining direkt in Milon loggen (wie in Hevy): Vorlagen, Übungskatalog, laufende Einheit, Speichern.

- Vorlagen: die festen Milon-Programme (`strength_plan.PLANS`, mit Vorschlag je Übung) und eigene
  Vorlagen (Tabelle `strength_templates`, frei anlegbar und änderbar).
- Übungskatalog: Planübungen + eigene Historie (`workout_sets`) + Hevys Übungsvorlagen
  (Tabelle `hevy_exercise_catalog`, wird bei Bedarf über die Hevy-API geholt, höchstens alle 7 Tage).
- Laufende Einheit: höchstens eine (`strength_sessions.status = 'active'`); den Inhalt (Übungen,
  Sätze, abgehakt) schreibt die Oberfläche als JSON laufend zurück, damit nichts verloren geht.
- Speichern: nur abgehakte Sätze. Mit Hevy-Key und Häkchen „in Hevy speichern“ geht das Training per
  POST /v1/workouts an Hevy und wird lokal unter der Hevy-ID abgelegt (source 'hevy') — der nächste
  Hevy-Sync aktualisiert dieselbe Zeile, es entsteht kein Doppel. Sonst lokal mit source 'milon';
  so ein Training lässt sich später noch an Hevy senden (dann wird es zur Hevy-Zeile).
"""
from __future__ import annotations

import json
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

import httpx
from sqlalchemy import delete
from sqlmodel import Field, Session, SQLModel, select

from ..config import settings
from ..db import engine
from ..models import Workout, WorkoutSet
from . import strength_plan

SOURCE = "milon"
SET_TYPES = ("warmup", "normal", "failure", "dropset")
HEVY_RPE = (6.0, 7.0, 7.5, 8.0, 8.5, 9.0, 9.5, 10.0)   # Werte, die Hevy für RPE annimmt
CATALOG_MAX_AGE = timedelta(days=7)
DEFAULT_TITLE = "Krafttraining"
DEFAULT_REST = 90

MUSCLE_DE = {
    "chest": "Brust", "lats": "Rücken", "upper_back": "Rücken", "lower_back": "Rücken", "traps": "Rücken",
    "shoulders": "Schultern", "biceps": "Bizeps", "triceps": "Trizeps", "forearms": "Unterarme",
    "quadriceps": "Beine", "hamstrings": "Beine", "glutes": "Beine", "calves": "Beine",
    "adductors": "Beine", "abductors": "Beine", "abdominals": "Core", "cardio": "Cardio",
}


class StrengthTemplate(SQLModel, table=True):
    """Eigene Trainingsvorlage; `exercises_json` = Liste von Übungen (siehe `_clean_template_exercise`)."""
    __tablename__ = "strength_templates"

    id: int | None = Field(default=None, primary_key=True)
    name: str
    notes: str | None = None
    exercises_json: str = "[]"
    updated_at: datetime = Field(default_factory=datetime.now)


class HevyExerciseCatalog(SQLModel, table=True):
    """Hevys Übungsvorlagen (Titel englisch), zwischengespeichert für die Übungsauswahl."""
    __tablename__ = "hevy_exercise_catalog"

    id: str = Field(primary_key=True)
    title: str
    type: str = "weight_reps"
    muscle: str | None = None
    equipment: str | None = None
    is_custom: bool = False
    fetched_at: datetime = Field(default_factory=datetime.now)


class StrengthSession(SQLModel, table=True):
    """Eine in Milon geloggte Einheit; `state_json` gehört der Oberfläche (Übungen + Sätze)."""
    __tablename__ = "strength_sessions"

    id: int | None = Field(default=None, primary_key=True)
    title: str = DEFAULT_TITLE
    origin: str | None = None          # "plan:ok", "tpl:3" oder leer
    status: str = Field(default="active", index=True)   # active | saved
    started_at: datetime
    ended_at: datetime | None = None
    state_json: str = "{}"
    workout_id: int | None = None
    hevy_id: str | None = None
    hevy_error: str | None = None


def _now() -> datetime:
    return datetime.now(ZoneInfo(settings.timezone)).replace(tzinfo=None, microsecond=0)


# ---------- Übungskatalog ----------

def _history() -> list[dict]:
    """Je Übung (Vorlagen-ID, sonst Name) aus allen geloggten Sätzen: Name, letzter Tag, Anzahl Einheiten, Art."""
    with engine.connect() as con:
        rows = con.exec_driver_sql(
            "SELECT ws.exercise_template_id, ws.exercise, MAX(w.started_at), COUNT(DISTINCT w.id), "
            "MAX(COALESCE(ws.weight_kg, 0)), MAX(COALESCE(ws.reps, 0)), MAX(COALESCE(ws.distance_m, 0)), "
            "MAX(COALESCE(ws.duration_s, 0)) FROM workout_sets ws JOIN workouts w ON w.id = ws.workout_id "
            "WHERE w.started_at IS NOT NULL GROUP BY ws.exercise_template_id, ws.exercise").fetchall()
    out: dict[str, dict] = {}
    for tid, name, last, n, kg, reps, dist, dur in rows:
        kind = ("weight_reps" if kg > 0 else "reps_only" if reps > 0
                else "distance_duration" if dist > 0 else "duration" if dur > 0 else "weight_reps")
        key = tid or f"name:{name}"
        last = str(last)[:10]
        cur = out.get(key)
        if cur is None or last > cur["last"]:   # jüngster Name gewinnt (DE/EN-Wechsel)
            out[key] = {"template_id": tid, "name": name, "last": last, "count": n + (cur or {}).get("count", 0),
                        "history_type": kind}
        else:
            cur["count"] += n
    return list(out.values())


def refresh_catalog(force: bool = False) -> dict:
    """Hevys Übungsvorlagen holen (alle Seiten). Ohne Key oder frisch genug: nichts tun."""
    if not settings.hevy_api_key:
        return {"mode": "no_key"}
    with Session(engine) as db:
        newest = db.exec(select(HevyExerciseCatalog.fetched_at).order_by(HevyExerciseCatalog.fetched_at.desc())).first()
    if not force and newest and _now() - newest < CATALOG_MAX_AGE:
        return {"mode": "fresh"}
    from ..ingest.hevy import BASE
    headers = {"api-key": settings.hevy_api_key, "Accept": "application/json"}
    items, page = [], 1
    with httpx.Client(timeout=30, headers=headers) as c:
        while True:
            r = c.get(f"{BASE}/exercise_templates", params={"page": page, "pageSize": 100})
            r.raise_for_status()
            d = r.json()
            items += d.get("exercise_templates", [])
            if page >= int(d.get("page_count", 1)):
                break
            page += 1
    now = _now()
    with Session(engine) as db:
        db.exec(delete(HevyExerciseCatalog))
        for t in items:
            if not t.get("id") or not t.get("title"):
                continue
            db.add(HevyExerciseCatalog(id=t["id"], title=t["title"], type=t.get("type") or "weight_reps",
                                       muscle=t.get("primary_muscle_group"), equipment=t.get("equipment"),
                                       is_custom=bool(t.get("is_custom")), fetched_at=now))
        db.commit()
    return {"mode": "fetched", "count": len(items)}


def catalog(refresh: bool = False) -> dict:
    """Alle wählbaren Übungen: Planübungen, eigene Historie, Hevy-Katalog (zusammengeführt über die Vorlagen-ID)."""
    error = None
    try:
        refresh_catalog(force=refresh)
    except (httpx.HTTPError, ValueError) as exc:
        error = f"Hevy-Katalog nicht erreichbar: {exc}"
    with Session(engine) as db:
        hevy_rows = {t.id: t for t in db.exec(select(HevyExerciseCatalog)).all()}
    from .strength import _muscle_group
    out: dict[str, dict] = {}
    for t in hevy_rows.values():
        out[t.id] = {"template_id": t.id, "name": t.title, "alt": None, "type": t.type, "aliases": [],
                     "muscle": MUSCLE_DE.get(t.muscle or "", "Sonstige"), "equipment": t.equipment,
                     "last": None, "count": 0, "plan": False}
    for h in _history():
        key = h["template_id"] or f"name:{h['name']}"
        cur = out.get(key)
        if cur:
            if cur["name"] != h["name"]:
                cur["alt"] = cur["name"]
            cur.update(name=h["name"], last=h["last"], count=h["count"])
        else:
            out[key] = {"template_id": h["template_id"], "name": h["name"], "alt": None, "type": h["history_type"], "aliases": [],
                        "muscle": _muscle_group(h["name"]), "equipment": None,
                        "last": h["last"], "count": h["count"], "plan": False}
    for ex in strength_plan._exercises().values():
        tid = ex.templates[0]
        cur = out.setdefault(tid, {"template_id": tid, "name": ex.name, "alt": None,
                                   "type": "reps_only" if ex.bodyweight else "weight_reps", "aliases": [],
                                   "muscle": _muscle_group(ex.name), "equipment": None,
                                   "last": None, "count": 0, "plan": True})
        cur["plan"] = True
        # Suche findet die Übung auch unter dem Plan-Namen und allen DE/EN-Namen („Überkopf-Trizepsstrecken (SZ)“).
        cur["aliases"] = sorted({ex.name, *ex.names} - {cur["name"]})
        if cur["name"] != ex.name:
            cur["alt"] = ex.name
    items = sorted(out.values(), key=lambda e: (e["last"] is None,  # zuletzt trainierte zuerst, dann A–Z
                                                -date.fromisoformat(e["last"]).toordinal() if e["last"] else 0,
                                                e["name"].lower()))
    return {"exercises": items, "hevy": bool(settings.hevy_api_key), "hevy_count": len(hevy_rows), "error": error}


def display_name(template_id: str | None, fallback: str) -> str:
    """Name, unter dem diese Hevy-Vorlage in der Historie steht (jüngster), sonst Hevys Titel, sonst `fallback`.
    Die Kraft-Auswertungen gruppieren nach Namen — ein neuer Name spaltete sonst die Historie."""
    if not template_id:
        return fallback
    with engine.connect() as con:
        row = con.exec_driver_sql(
            "SELECT ws.exercise FROM workout_sets ws JOIN workouts w ON w.id = ws.workout_id "
            "WHERE ws.exercise_template_id = ? ORDER BY w.started_at DESC LIMIT 1", (template_id,)).first()
    if row:
        return row[0]
    with Session(engine) as db:
        hevy_row = db.get(HevyExerciseCatalog, template_id)
    return hevy_row.title if hevy_row else fallback


def _type_of(template_id: str | None, fallback: str = "weight_reps") -> str:
    if template_id:
        with Session(engine) as db:
            row = db.get(HevyExerciseCatalog, template_id)
        if row:
            return row.type
    return fallback


# ---------- Vorher-Werte ----------

def previous(template_id: str | None, name: str | None) -> dict | None:
    """Sätze der letzten Einheit mit dieser Übung (Vorlagen-ID, sonst Name) — die Spalte „Vorher“."""
    if not template_id and not name:
        return None
    where, arg = ("ws.exercise_template_id = ?", template_id) if template_id else ("ws.exercise = ?", name)
    with engine.connect() as con:
        last = con.exec_driver_sql(
            f"SELECT w.id, w.started_at FROM workout_sets ws JOIN workouts w ON w.id = ws.workout_id "
            f"WHERE {where} AND w.started_at IS NOT NULL ORDER BY w.started_at DESC LIMIT 1", (arg,)).first()
        if not last:
            return None
        rows = con.exec_driver_sql(
            f"SELECT ws.set_type, ws.weight_kg, ws.reps, ws.rpe, ws.distance_m, ws.duration_s, ws.custom_metric "
            f"FROM workout_sets ws WHERE ws.workout_id = ? AND {where} "
            f"ORDER BY ws.set_index, ws.id", (last[0], arg)).fetchall()
    return {"date": str(last[1])[:10], "sets": [
        {"type": t or "normal", "weight_kg": w, "reps": r, "rpe": rpe, "distance_m": d, "duration_s": s,
         "custom_metric": c} for t, w, r, rpe, d, s, c in rows]}


def _main_work_weight(prev: dict | None) -> float | None:
    work = [s["weight_kg"] for s in (prev or {}).get("sets", []) if s["type"] != "warmup" and s["weight_kg"]]
    return strength_plan._main_weight(work) if work else None


# ---------- Vorlagen ----------

def _clean_template_exercise(ex: dict) -> dict:
    name = str(ex.get("name") or "").strip()
    if not name:
        raise ValueError("Jede Übung braucht einen Namen.")
    sets = int(ex.get("sets") or 3)
    lo, hi = ex.get("reps_min"), ex.get("reps_max")
    lo = int(lo) if lo not in (None, "") else None
    hi = int(hi) if hi not in (None, "") else None
    if not 1 <= sets <= 20:
        raise ValueError(f"{name}: 1–20 Sätze.")
    if lo is not None and hi is not None and not 1 <= lo <= hi <= strength_plan.REP_LIMIT:
        raise ValueError(f"{name}: Wiederholungen 1 ≤ von ≤ bis ≤ {strength_plan.REP_LIMIT}.")
    rest = int(ex.get("rest_s") if ex.get("rest_s") not in (None, "") else DEFAULT_REST)
    if not 0 <= rest <= 900:
        raise ValueError(f"{name}: Pause 0–900 s.")
    superset = ex.get("superset")
    return {"template_id": ex.get("template_id") or None, "name": name,
            "type": ex.get("type") or _type_of(ex.get("template_id")),
            "sets": sets, "reps_min": lo if lo is not None else hi, "reps_max": hi if hi is not None else lo,
            "rest_s": rest, "superset": int(superset) if superset not in (None, "") else None,
            "notes": (str(ex.get("notes") or "").strip() or None)}


def _template_out(t: StrengthTemplate) -> dict:
    return {"id": t.id, "name": t.name, "notes": t.notes, "exercises": json.loads(t.exercises_json),
            "updated_at": t.updated_at.isoformat(timespec="minutes")}


def templates() -> dict:
    """Milon-Programme (mit Vorschlägen, nur lesend) + eigene Vorlagen."""
    plan = strength_plan.next_training()
    plans = [{"key": p["key"], "name": p["title"], "sub": p["name"], "duration_min": p["duration_min"],
              "dran": p["key"] == plan["next"], "done": p["done"], "per_week": p["per_week"],
              "exercises": [{"template_id": e["template_id"], "name": e["name"],
                             "type": "reps_only" if e["bodyweight"] else "weight_reps",
                             "sets": sum(s["type"] == "normal" for s in e["sets"]),
                             "reps_min": e["rep_range"][0], "reps_max": e["rep_range"][1],
                             "rest_s": e["rest_seconds"], "superset": e["superset"], "notes": None,
                             "weight_kg": e["weight_kg"]} for e in p["exercises"]]}
             for p in plan["plans"]]
    with Session(engine) as db:
        own = db.exec(select(StrengthTemplate).order_by(StrengthTemplate.name)).all()
    return {"plans": plans, "own": [_template_out(t) for t in own]}


def save_template(data: dict, template_id: int | None = None) -> dict:
    """Anlegen (ohne ID) oder ersetzen; ValueError bei ungültigem Inhalt, KeyError bei unbekannter ID."""
    name = str(data.get("name") or "").strip()
    if not name:
        raise ValueError("Die Vorlage braucht einen Namen.")
    exercises = [_clean_template_exercise(e) for e in data.get("exercises") or []]
    if not exercises:
        raise ValueError("Die Vorlage braucht mindestens eine Übung.")
    with Session(engine) as db:
        row = db.get(StrengthTemplate, template_id) if template_id else StrengthTemplate(name=name)
        if row is None:
            raise KeyError(template_id)
        row.name, row.notes = name, (str(data.get("notes") or "").strip() or None)
        row.exercises_json = json.dumps(exercises, ensure_ascii=False)
        row.updated_at = _now()
        db.add(row)
        db.commit()
        db.refresh(row)
        return _template_out(row)


def delete_template(template_id: int) -> bool:
    with Session(engine) as db:
        row = db.get(StrengthTemplate, template_id)
        if not row:
            return False
        db.delete(row)
        db.commit()
    return True


# ---------- Laufende Einheit ----------

_uid = iter(range(1, 10**9))


def _new_uid() -> str:
    return f"{int(_now().timestamp())}-{next(_uid)}"


def session_exercise(ex: dict, planned_sets: list[dict] | None = None) -> dict:
    """Übung für die laufende Einheit: Sätze mit Zielwerten (grau vorgeschlagen) + Vorher-Werte."""
    prev = previous(ex.get("template_id"), ex.get("name"))
    if planned_sets is None:
        weight = ex.get("weight_kg") or _main_work_weight(prev)
        planned_sets = [{"type": "normal", "weight_kg": weight, "reps": ex.get("reps_max"), "rpe": None}
                        for _ in range(int(ex.get("sets") or 3))]
    return {
        "uid": _new_uid(), "template_id": ex.get("template_id"), "name": display_name(ex.get("template_id"), ex["name"]),
        "type": ex.get("type") or _type_of(ex.get("template_id")),
        "rest_s": ex.get("rest_s") if ex.get("rest_s") is not None else DEFAULT_REST,
        "superset": ex.get("superset"), "notes": ex.get("notes"),
        "reps_min": ex.get("reps_min"), "reps_max": ex.get("reps_max"),
        "previous": prev,
        "sets": [{"uid": _new_uid(), "type": s.get("type") or "normal", "done": False,
                  "weight_kg": None, "reps": None, "rpe": None, "distance_m": None, "duration_s": None,
                  "custom_metric": None, "target_weight": s.get("weight_kg"), "target_reps": s.get("reps"),
                  "target_rpe": s.get("rpe")} for s in planned_sets],
    }


def _out(row: StrengthSession) -> dict:
    return {"id": row.id, "title": row.title, "origin": row.origin, "status": row.status,
            "started_at": row.started_at.isoformat(), "ended_at": row.ended_at.isoformat() if row.ended_at else None,
            "state": json.loads(row.state_json), "workout_id": row.workout_id, "hevy_id": row.hevy_id,
            "hevy_error": row.hevy_error}


def active() -> dict | None:
    with Session(engine) as db:
        row = db.exec(select(StrengthSession).where(StrengthSession.status == "active")).first()
        return _out(row) if row else None


def start(origin: str | None = None) -> dict:
    """Neue Einheit aus „plan:<key>“, „tpl:<id>“ oder leer. RuntimeError = es läuft schon eine, KeyError = unbekannt."""
    if active():
        raise RuntimeError("Es läuft schon ein Training.")
    title, exercises = DEFAULT_TITLE, []
    if origin and origin.startswith("plan:"):
        key = origin[5:]
        plan = next((p for p in strength_plan.next_training()["plans"] if p["key"] == key), None)
        if plan is None:
            raise KeyError(origin)
        title = plan["title"]
        for e in plan["exercises"]:
            exercises.append(session_exercise(
                {"template_id": e["template_id"], "name": e["name"],
                 "type": _type_of(e["template_id"], "reps_only" if e["bodyweight"] else "weight_reps"),
                 "rest_s": e["rest_seconds"], "superset": e["superset"], "notes": e["reason"],
                 "reps_min": e["rep_range"][0], "reps_max": e["rep_range"][1]},
                planned_sets=e["sets"]))
    elif origin and origin.startswith("tpl:"):
        with Session(engine) as db:
            tpl = db.get(StrengthTemplate, int(origin[4:])) if origin[4:].isdigit() else None
        if tpl is None:
            raise KeyError(origin)
        title = tpl.name
        exercises = [session_exercise(e) for e in json.loads(tpl.exercises_json)]
    elif origin:
        raise KeyError(origin)
    row = StrengthSession(title=title, origin=origin, started_at=_now(),
                          state_json=json.dumps({"notes": "", "exercises": exercises}, ensure_ascii=False))
    with Session(engine) as db:
        db.add(row)
        db.commit()
        db.refresh(row)
        return _out(row)


def update(state: dict, title: str | None = None) -> dict | None:
    """Zwischenstand speichern (die Oberfläche schickt den ganzen Inhalt). None = kein laufendes Training."""
    with Session(engine) as db:
        row = db.exec(select(StrengthSession).where(StrengthSession.status == "active")).first()
        if not row:
            return None
        row.state_json = json.dumps(state, ensure_ascii=False)
        if title is not None and title.strip():
            row.title = title.strip()[:120]
        db.add(row)
        db.commit()
        db.refresh(row)
        return _out(row)


def discard() -> bool:
    with Session(engine) as db:
        row = db.exec(select(StrengthSession).where(StrengthSession.status == "active")).first()
        if not row:
            return False
        db.delete(row)
        db.commit()
    return True


def _num(v) -> float | None:
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return f if f == f else None


def _hevy_rpe(v) -> float | None:
    f = _num(v)
    if f is None:
        return None
    best = min(HEVY_RPE, key=lambda x: abs(x - f))
    return best if abs(best - f) <= 0.25 else None


def done_exercises(state: dict) -> list[dict]:
    """Nur abgehakte Sätze; Übungen ohne abgehakten Satz fallen weg."""
    out = []
    for ex in state.get("exercises") or []:
        sets = []
        for s in ex.get("sets") or []:
            if not s.get("done"):
                continue
            reps = _num(s.get("reps"))
            sets.append({"type": s.get("type") if s.get("type") in SET_TYPES else "normal",
                         "weight_kg": _num(s.get("weight_kg")), "reps": int(reps) if reps is not None else None,
                         "rpe": _hevy_rpe(s.get("rpe")), "distance_m": _num(s.get("distance_m")),
                         "duration_s": _num(s.get("duration_s")), "custom_metric": _num(s.get("custom_metric"))})
        if sets:
            out.append({"template_id": ex.get("template_id") or None, "name": str(ex.get("name") or "Übung"),
                        "superset": ex.get("superset"), "notes": (ex.get("notes") or None), "sets": sets})
    return out


def _utc_iso(dt: datetime) -> str:
    return dt.replace(tzinfo=ZoneInfo(settings.timezone)).astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def hevy_body(title: str, notes: str | None, started: datetime, ended: datetime, exercises: list[dict]) -> dict:
    return {"workout": {
        "title": title, "description": notes or "", "start_time": _utc_iso(started), "end_time": _utc_iso(ended),
        "is_private": False,
        "exercises": [{"exercise_template_id": e["template_id"], "superset_id": e["superset"], "notes": e["notes"],
                       "sets": [{"type": s["type"], "weight_kg": s["weight_kg"], "reps": s["reps"],
                                 "distance_meters": s["distance_m"], "duration_seconds": s["duration_s"],
                                 "custom_metric": s["custom_metric"], "rpe": s["rpe"]} for s in e["sets"]]}
                      for e in exercises]}}


def _hevy_id(payload) -> str | None:
    """Hevy antwortet je nach Version mit dem Workout, {"workout": {...}} oder {"workout": [{...}]}."""
    if isinstance(payload, dict) and "workout" in payload:
        payload = payload["workout"]
    if isinstance(payload, list):
        payload = payload[0] if payload else None
    return payload.get("id") if isinstance(payload, dict) else None


def _post_hevy(body: dict) -> str | None:
    from ..ingest.hevy import BASE
    headers = {"api-key": settings.hevy_api_key, "Accept": "application/json"}
    r = httpx.post(f"{BASE}/workouts", json=body, headers=headers, timeout=30)
    if r.status_code >= 400:
        raise RuntimeError(f"Hevy {r.status_code}: {r.text[:300]}")
    try:
        return _hevy_id(r.json())
    except ValueError:
        return None


def _write_local(db: Session, workout: Workout, exercises: list[dict]) -> None:
    db.flush()
    db.exec(delete(WorkoutSet).where(WorkoutSet.workout_id == workout.id))
    for e in exercises:
        for i, s in enumerate(e["sets"]):
            db.add(WorkoutSet(workout_id=workout.id, exercise=e["name"], exercise_template_id=e["template_id"],
                              set_index=i, set_type=s["type"], weight_kg=s["weight_kg"], reps=s["reps"],
                              rpe=s["rpe"], distance_m=s["distance_m"], duration_s=s["duration_s"],
                              custom_metric=s["custom_metric"], notes=e["notes"]))


def _send_to_hevy(row: StrengthSession, exercises: list[dict], workout: Workout, db: Session) -> None:
    """Training an Hevy senden; Erfolg macht die lokale Zeile zur Hevy-Zeile (kein Doppel beim nächsten Sync)."""
    missing = [e["name"] for e in exercises if not e["template_id"]]
    if missing:
        row.hevy_error = "Übungen ohne Hevy-Vorlage: " + ", ".join(missing)
        return
    try:
        hid = _post_hevy(hevy_body(row.title, json.loads(row.state_json).get("notes"),
                                   row.started_at, row.ended_at or row.started_at, exercises))
    except (httpx.HTTPError, RuntimeError) as exc:
        row.hevy_error = str(exc)[:300]
        return
    row.hevy_error = None
    if hid:
        row.hevy_id = hid
        workout.source, workout.external_id = "hevy", hid
    else:
        row.hevy_id = "?"   # gesendet, ID unbekannt → Hevy-Sync holt es; die lokale Zeile weicht dann
        row.hevy_error = "Hevy hat keine ID gemeldet – der nächste Hevy-Sync übernimmt das Training."


def finish(title: str | None = None, notes: str | None = None, to_hevy: bool = True,
           template_name: str | None = None) -> dict:
    """Laufendes Training speichern. LookupError = keins läuft, ValueError = kein Satz abgehakt."""
    with Session(engine) as db:
        row = db.exec(select(StrengthSession).where(StrengthSession.status == "active")).first()
        if not row:
            raise LookupError("Es läuft kein Training.")
        state = json.loads(row.state_json)
        if notes is not None:
            state["notes"] = notes
        exercises = done_exercises(state)
        if not exercises:
            raise ValueError("Noch kein Satz abgehakt.")
        if title and title.strip():
            row.title = title.strip()[:120]
        row.ended_at = max(_now(), row.started_at + timedelta(minutes=1))
        row.state_json = json.dumps(state, ensure_ascii=False)
        workout = Workout(external_id=f"{SOURCE}:{row.id}", title=row.title, started_at=row.started_at,
                          ended_at=row.ended_at, source=SOURCE)
        db.add(workout)
        _write_local(db, workout, exercises)
        if to_hevy and settings.hevy_api_key:
            _send_to_hevy(row, exercises, workout, db)
        row.status, row.workout_id = "saved", workout.id
        db.add(row)
        db.add(workout)
        db.commit()
        db.refresh(row)
        result = _out(row)
    if result["hevy_id"] == "?":
        _drop_local_after_sync(result)
    if template_name and template_name.strip():
        result["template"] = save_template({"name": template_name, "notes": None, "exercises": [
            {"template_id": e["template_id"], "name": e["name"],
             "type": next((x.get("type") for x in state["exercises"] if x.get("name") == e["name"]), None),
             "sets": max(1, sum(s["type"] != "warmup" for s in e["sets"])),
             "reps_min": min((s["reps"] for s in e["sets"] if s["reps"]), default=None),
             "reps_max": max((s["reps"] for s in e["sets"] if s["reps"]), default=None),
             "rest_s": next((x.get("rest_s") for x in state["exercises"] if x.get("name") == e["name"]), None),
             "superset": e["superset"], "notes": None} for e in exercises]})
    return result


def _drop_local_after_sync(result: dict) -> None:
    """Gesendet ohne bekannte ID: Hevy-Sync holen; erscheint das Training dort, verschwindet die lokale Kopie."""
    from ..ingest import hevy
    try:
        hevy.import_hevy()
    except Exception:   # noqa: BLE001 — Sync-Fehler lassen die lokale Kopie stehen
        return
    with Session(engine) as db:
        local = db.get(Workout, result["workout_id"])
        twin = db.exec(select(Workout).where(Workout.source == "hevy", Workout.started_at == local.started_at)).first() \
            if local else None
        if local and twin:
            db.exec(delete(WorkoutSet).where(WorkoutSet.workout_id == local.id))
            db.delete(local)
            row = db.get(StrengthSession, result["id"])
            row.workout_id, row.hevy_id, row.hevy_error = twin.id, twin.external_id, None
            db.add(row)
            db.commit()
            result.update(workout_id=twin.id, hevy_id=twin.external_id, hevy_error=None)


def send_saved(session_id: int) -> dict:
    """Ein lokal gespeichertes Training nachträglich an Hevy senden. KeyError = unbekannt, RuntimeError = geht nicht."""
    if not settings.hevy_api_key:
        raise RuntimeError("HEVY_API_KEY fehlt in server/.env")
    with Session(engine) as db:
        row = db.get(StrengthSession, session_id)
        if not row or row.status != "saved":
            raise KeyError(session_id)
        if row.hevy_id:
            raise RuntimeError("Schon in Hevy.")
        workout = db.get(Workout, row.workout_id) if row.workout_id else None
        if not workout:
            raise RuntimeError("Das Training gibt es lokal nicht mehr.")
        exercises = done_exercises(json.loads(row.state_json))
        _send_to_hevy(row, exercises, workout, db)
        db.add(row)
        db.add(workout)
        db.commit()
        db.refresh(row)
        result = _out(row)
    if result["hevy_id"] == "?":
        _drop_local_after_sync(result)
    return result


def recent(limit: int = 10) -> list[dict]:
    """Zuletzt in Milon geloggte Trainings (ohne Satzdetails)."""
    with Session(engine) as db:
        rows = db.exec(select(StrengthSession).where(StrengthSession.status == "saved")
                       .order_by(StrengthSession.started_at.desc()).limit(limit)).all()
    out = []
    for r in rows:
        ex = done_exercises(json.loads(r.state_json))
        out.append({"id": r.id, "title": r.title, "started_at": r.started_at.isoformat(),
                    "minutes": round(((r.ended_at or r.started_at) - r.started_at).total_seconds() / 60),
                    "exercises": len(ex), "sets": sum(len(e["sets"]) for e in ex),
                    "volume_kg": round(sum((s["weight_kg"] or 0) * (s["reps"] or 0) for e in ex for s in e["sets"]
                                           if s["type"] != "warmup")),
                    "hevy_id": r.hevy_id, "hevy_error": r.hevy_error})
    return out
