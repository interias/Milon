"""Training in Milon loggen: Vorlagen, Start, Vorher-Werte, Speichern lokal und über Hevy (synthetisch)."""
from datetime import datetime, timedelta

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy.pool import StaticPool
from sqlmodel import Session, SQLModel, create_engine, select

from app.api.strength_log import router
from app.config import settings
from app.ingest import hevy
from app.metrics import active_kcal, egym, strength_log as sl, strength_plan
from app.models import Workout, WorkoutSet

NOW = datetime(2026, 12, 10, 18, 0)


@pytest.fixture
def db(monkeypatch):
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    SQLModel.metadata.create_all(engine)
    for module in (sl, strength_plan, hevy, active_kcal, egym):
        monkeypatch.setattr(module, "engine", engine)
    monkeypatch.setattr(sl, "_now", lambda: NOW)
    yield engine
    engine.dispose()


def _old_workout(engine, day: datetime, sets: list[tuple]):
    with Session(engine) as s:
        w = Workout(external_id=f"h{day:%m%d}", title="Alt", started_at=day, ended_at=day + timedelta(hours=1))
        s.add(w)
        s.flush()
        for i, (name, tid, kind, kg, reps) in enumerate(sets):
            s.add(WorkoutSet(workout_id=w.id, exercise=name, exercise_template_id=tid, set_index=i,
                             set_type=kind, weight_kg=kg, reps=reps))
        s.commit()


def _tick(session: dict, weights_reps: dict[int, list[tuple]]) -> dict:
    """Sätze wie in der Oberfläche ausfüllen und abhaken: Übungs-Index → [(kg, wdh, rpe)]."""
    state = session["state"]
    for i, values in weights_reps.items():
        for st, (kg, reps, rpe) in zip(state["exercises"][i]["sets"], values):
            st.update(weight_kg=kg, reps=reps, rpe=rpe, done=True)
    return sl.update(state)


TEMPLATE = {"name": "Home Push", "exercises": [
    {"template_id": "AAA", "name": "Bankdrücken (Kurzhantel)", "sets": 3, "reps_min": 8, "reps_max": 12, "rest_s": 120},
    {"template_id": None, "name": "Eigene Übung", "sets": 2, "reps_max": 15}]}


def test_template_crud_and_validation(db):
    t = sl.save_template(TEMPLATE)
    assert t["exercises"][1]["reps_min"] == 15 and t["exercises"][1]["rest_s"] == sl.DEFAULT_REST
    changed = sl.save_template({**TEMPLATE, "name": "Home Push 2"}, t["id"])
    assert changed["id"] == t["id"] and changed["name"] == "Home Push 2"
    assert [x["name"] for x in sl.templates()["own"]] == ["Home Push 2"]
    with pytest.raises(ValueError):
        sl.save_template({"name": "Leer", "exercises": []})
    with pytest.raises(ValueError):
        sl.save_template({"name": "X", "exercises": [{"name": "Y", "reps_min": 12, "reps_max": 8}]})
    with pytest.raises(KeyError):
        sl.save_template(TEMPLATE, 999)
    assert sl.delete_template(t["id"]) and not sl.templates()["own"]


def test_start_from_template_prefills_previous_weight(db):
    _old_workout(db, NOW - timedelta(days=4), [
        ("Bankdrücken (Kurzhantel)", "AAA", "warmup", 10, 12),
        ("Bankdrücken (Kurzhantel)", "AAA", "normal", 30, 10),
        ("Bankdrücken (Kurzhantel)", "AAA", "normal", 30, 9)])
    t = sl.save_template(TEMPLATE)
    session = sl.start(f"tpl:{t['id']}")
    bench = session["state"]["exercises"][0]
    assert session["title"] == "Home Push"
    assert bench["previous"]["sets"][1] == {"type": "normal", "weight_kg": 30, "reps": 10, "rpe": None,
                                            "distance_m": None, "duration_s": None, "custom_metric": None}
    assert [(s["target_weight"], s["target_reps"]) for s in bench["sets"]] == [(30, 12)] * 3
    with pytest.raises(RuntimeError):
        sl.start()


def test_start_from_milon_plan_uses_suggestions(db):
    session = sl.start("plan:uk")
    names = [e["name"] for e in session["state"]["exercises"]]
    assert session["title"] == "Milon UK" and names[0].startswith("Beinpresse")
    with pytest.raises(KeyError):
        sl.discard() and sl.start("plan:gibtsnicht")


def test_finish_locally_keeps_only_ticked_sets_and_counts_for_the_plan(db):
    session = sl.start("plan:uk")
    _tick(session, {0: [(100, 15, 8), (100, 15, 8.7)], 1: [(60, 10, None)]})
    saved = sl.finish(notes="gut", to_hevy=True)   # ohne Key → lokal
    assert saved["status"] == "saved" and saved["hevy_id"] is None
    with Session(db) as s:
        w = s.exec(select(Workout)).one()
        sets = s.exec(select(WorkoutSet).order_by(WorkoutSet.id)).all()
    assert (w.source, w.external_id, w.title) == ("milon", f"milon:{saved['id']}", "Milon UK")
    assert [(x.weight_kg, x.reps, x.rpe) for x in sets] == [(100, 15, 8.0), (100, 15, 8.5), (60, 10, None)]
    plan = strength_plan.next_training(NOW.date())
    uk = next(p for p in plan["plans"] if p["key"] == "uk")
    assert uk["done"] == 1 and uk["last_date"] == NOW.date().isoformat()
    assert sl.active() is None and sl.recent()[0]["sets"] == 3


def test_finish_without_ticked_sets_is_refused(db):
    sl.start()
    with pytest.raises(ValueError):
        sl.finish()
    assert sl.active() is not None


def test_finish_via_hevy_becomes_the_hevy_row_without_duplicate(db, monkeypatch):
    monkeypatch.setattr(settings, "hevy_api_key", "test")
    sent = []
    monkeypatch.setattr(sl, "_post_hevy", lambda body: sent.append(body) or "hevy-123")
    session = sl.start("plan:uk")
    _tick(session, {0: [(100, 15, 8)]})
    saved = sl.finish(title="Beine daheim")
    body = sent[0]["workout"]
    assert body["title"] == "Beine daheim" and body["start_time"] == "2026-12-10T17:00:00Z"
    assert body["exercises"][0]["sets"][0] == {"type": "normal", "weight_kg": 100, "reps": 15, "distance_meters": None,
                                               "duration_seconds": None, "custom_metric": None, "rpe": 8.0}
    assert saved["hevy_id"] == "hevy-123" and saved["hevy_error"] is None
    # Der nächste Hevy-Sync liefert dasselbe Training → dieselbe Zeile wird aktualisiert.
    with Session(db) as s:
        hevy._upsert_workout(s, {"id": "hevy-123", "title": "Beine daheim", "start_time": "2026-12-10T17:00:00Z",
                                 "end_time": "2026-12-10T18:00:00Z", "exercises": []})
        s.commit()
        rows = s.exec(select(Workout)).all()
    assert [(w.source, w.external_id) for w in rows] == [("hevy", "hevy-123")]


def test_exercise_without_hevy_template_stays_local_and_can_be_sent_later(db, monkeypatch):
    monkeypatch.setattr(settings, "hevy_api_key", "test")
    monkeypatch.setattr(sl, "_post_hevy", lambda body: "hevy-9")
    t = sl.save_template(TEMPLATE)
    session = sl.start(f"tpl:{t['id']}")
    _tick(session, {1: [(None, 15, None)]})
    saved = sl.finish()
    assert saved["hevy_id"] is None and "Eigene Übung" in saved["hevy_error"]
    again = sl.send_saved(saved["id"])  # immer noch ohne Vorlage → kein Versand
    assert again["hevy_id"] is None and "Eigene Übung" in again["hevy_error"]


def test_finish_can_save_a_new_template(db):
    session = sl.start()
    state = session["state"]
    state["exercises"].append(sl.session_exercise({"template_id": "BBB", "name": "Curl", "sets": 2}))
    sl.update(state)
    _tick(sl.active(), {0: [(12, 11, None), (12, 9, None)]})
    saved = sl.finish(template_name="Arme schnell")
    tpl = saved["template"]["exercises"][0]
    assert (tpl["name"], tpl["sets"], tpl["reps_min"], tpl["reps_max"]) == ("Curl", 2, 9, 11)


def test_rpe_is_snapped_to_hevy_values():
    assert [sl._hevy_rpe(v) for v in (8, 8.4, 7.2, 5, None, "x")] == [8.0, 8.5, 7.0, None, None, None]


def test_catalog_merges_history_and_plan_without_hevy_key(db):
    _old_workout(db, NOW - timedelta(days=2), [("Curl (Kurzhantel)", "CCC", "normal", 12, 10)])
    items = sl.catalog()["exercises"]
    assert items[0]["name"] == "Curl (Kurzhantel)" and items[0]["count"] == 1
    assert any(e["plan"] and e["template_id"] == "C7973E0E" for e in items)


def test_api_flow(db):
    app = FastAPI()
    app.include_router(router)
    c = TestClient(app)
    assert c.get("/training/session").json() == {"session": None, "recent": []}
    assert c.post("/training/session", json={"origin": "tpl:42"}).status_code == 404
    started = c.post("/training/session", json={}).json()
    assert c.post("/training/session", json={}).status_code == 409
    ex = c.post("/training/session/exercise", json={"template_id": "DDD", "name": "Dips", "sets": 1}).json()
    ex["sets"][0].update(reps=10, done=True)
    assert c.put("/training/session", json={"state": {"notes": "", "exercises": [ex]}}).status_code == 200
    assert c.post("/training/session/finish", json={"to_hevy": False}).json()["workout_id"]
    assert c.delete("/training/session").status_code == 404
    assert c.post("/training/templates", json={"name": "", "exercises": []}).status_code == 422
    assert started["state"]["exercises"] == []


def test_plan_exercise_is_found_by_its_plan_name_and_logged_under_the_history_name(db):
    _old_workout(db, NOW - timedelta(days=3), [("Trizepsstrecken (Langhantel)", "2F8D3067", "normal", 20, 12)])
    item = next(e for e in sl.catalog()["exercises"] if e["template_id"] == "2F8D3067")
    assert item["name"] == "Trizepsstrecken (Langhantel)" and item["alt"] == "Überkopf-Trizepsstrecken (SZ)"
    assert "Triceps Extension (Barbell)" in item["aliases"]
    ex = sl.session_exercise({"template_id": "2F8D3067", "name": "Überkopf-Trizepsstrecken (SZ)", "sets": 3})
    assert ex["name"] == "Trizepsstrecken (Langhantel)"   # gleicher Name wie in der Historie → keine Aufspaltung
    assert sl.session_exercise({"template_id": "NEU", "name": "Neu"})["name"] == "Neu"
