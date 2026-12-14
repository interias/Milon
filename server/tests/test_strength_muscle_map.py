"""Muskelgruppe einer Übung kommt aus Hevys Vorlage (primary_muscle_group), nicht aus dem Namen."""
from datetime import datetime

from sqlmodel import Session, SQLModel, create_engine

from app.metrics import strength as st
from app.metrics.strength_log import HevyExerciseCatalog
from app.models import Workout, WorkoutSet


def _db(tmp_path, monkeypatch, rows):
    engine = create_engine(f"sqlite:///{tmp_path / 'm.db'}")
    SQLModel.metadata.create_all(engine)
    with Session(engine) as s:
        w = Workout(external_id="w1", started_at=datetime(2026, 12, 1, 10))
        s.add(w); s.commit(); s.refresh(w)
        for name, tid, muscle in rows:
            if muscle and not s.get(HevyExerciseCatalog, tid):
                s.add(HevyExerciseCatalog(id=tid, title=name + " EN", muscle=muscle))
            s.add(WorkoutSet(workout_id=w.id, exercise=name, exercise_template_id=tid, set_type="normal",
                             weight_kg=20, reps=10))
        s.commit()
    monkeypatch.setattr(st, "engine", engine)
    st._NAME_GROUPS.clear()


def test_group_follows_hevy_template_for_both_names(tmp_path, monkeypatch):
    _db(tmp_path, monkeypatch, [
        ("Überkopf-Trizepsstrecken (Kabelzug)", "t1", "triceps"),   # „zug“ hätte Rücken ergeben
        ("Stirndrücken (Langhantel)", "t2", "triceps"),
        ("Skullcrusher (Barbell)", "t2", "triceps"),
        ("Reverse Fliegende (Maschine)", "t3", "shoulders"),
        ("Shrug (Dumbbell)", "t4", "traps"),
        ("Rumänisches Kreuzheben (Langhantel)", "t5", "hamstrings"),
        ("Seated Row (Machine)", "t6", "upper_back"),
        ("Eigene Maschine", "t7", None),                             # nicht im Katalog → Stichwörter
    ])
    assert st._muscle_group("Überkopf-Trizepsstrecken (Kabelzug)") == "Trizeps"
    assert st._muscle_group("Skullcrusher (Barbell)") == "Trizeps"
    assert st._muscle_group("Reverse Fliegende (Maschine)") == "Schultern"
    assert st._muscle_group("Shrug (Dumbbell)") == "Schultern"
    assert st._muscle_group("Rumänisches Kreuzheben (Langhantel)") == "Beine"
    assert st._muscle_group("Seated Row (Machine)") == "Rücken"
    assert st._muscle_group("Shrug (Dumbbell) EN") == "Schultern"   # Katalogtitel ohne eigene Sätze
    assert st._muscle_group("Eigene Maschine") == "Sonstige"
    assert st._muscle_group("Butterfly (Pec Deck)") == "Brust"     # unbekannt → Stichwörter


def test_unmapped_hevy_muscle_falls_back_to_keywords(tmp_path, monkeypatch):
    _db(tmp_path, monkeypatch, [("Bankdrücken (Langhantel)", "t1", "full_body")])
    assert st._muscle_group("Bankdrücken (Langhantel)") == "Brust"


def test_missing_catalog_table_does_not_break(tmp_path, monkeypatch):
    engine = create_engine(f"sqlite:///{tmp_path / 'empty.db'}")
    monkeypatch.setattr(st, "engine", engine)
    st._NAME_GROUPS.clear()
    assert st._muscle_group("Seitheben (Maschine)") == "Schultern"
