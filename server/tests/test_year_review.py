"""Jahresrückblick: Kapitel nur mit Daten, faire Vorjahresvergleiche, private Karten (synthetische Daten)."""
import json
from datetime import date, datetime, timedelta

import pandas as pd
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.metrics import running, strength, year_review

TODAY = date(2026, 12, 1)
EMPTY = pd.DataFrame()


def _at(day: date, hour: int = 8) -> datetime:
    return datetime(day.year, day.month, day.day, hour)


def _every(start: date, end: date, step: int) -> list[date]:
    return [start + timedelta(days=i) for i in range(0, (end - start).days + 1, step)]


def _runs(days, km=10.0, minutes=60.0):
    return pd.DataFrame({"started_at": [_at(d) for d in days], "distance_km": km, "dur_min": minutes, "day": days})


def _gym(days, weights=None):
    workouts = pd.DataFrame({"id": range(len(days)), "started_at": [_at(d, 15) for d in days], "source": "hevy", "min": 60.0, "day": days})
    weights = weights or [50.0 + i * 0.5 for i in range(len(days))]
    sets = pd.DataFrame({"started_at": [_at(d, 15) for d in days], "exercise": "Rudern", "exercise_template_id": "T1",
                         "weight_kg": weights, "reps": 10, "day": days})
    sets["t"] = sets["weight_kg"] * sets["reps"] / 1000
    return workouts, sets


@pytest.fixture
def data(monkeypatch):
    base = {k: EMPTY for k in ("runs", "workouts", "sets", "indoor", "outdoor", "pad", "steps", "nights", "efforts",
                               "treks", "weight", "food", "photos")}
    base["sick"] = set()
    monkeypatch.setattr(year_review, "_load", lambda: base)
    monkeypatch.setattr(year_review, "_today", lambda: TODAY)
    monkeypatch.setattr(year_review, "_hero", lambda: [])
    monkeypatch.setattr(year_review, "_hero_start", lambda: "")
    monkeypatch.setattr(year_review, "_waist_span", lambda start, end: [])
    monkeypatch.setattr(strength, "personal_records", lambda *a: [])
    monkeypatch.setattr(strength, "strength_index", lambda *a: {})
    monkeypatch.setattr(running, "pace_at_hr", lambda *a: {})
    return base


def _titles(result):
    return [c["title"] for c in result["cards"]]


def test_empty_database(data):
    assert year_review.review() == {"year": None, "years": []}


def test_chapters_without_data_are_left_out(data):
    data["workouts"], data["sets"] = _gym(_every(date(2025, 6, 13), date(2025, 12, 30), 2))
    r = year_review.review(2025)
    assert r["partial"] and not r["ongoing"]
    assert r["cards"][0]["title"] == "Das Jahr, in dem alles anfing" and "13. Juni" in r["cards"][0]["foot"]
    assert "Gelaufen" not in _titles(r) and "Schlaf" not in _titles(r) and "run" not in r["sections"]
    assert r["type"] == "Die Eisenkraft"
    assert r["sections"]["private"] == []
    json.dumps(r, allow_nan=False)


def test_running_year_outlook_and_best_time(data):
    days = _every(date(2026, 3, 2), date(2026, 11, 30), 7)
    data["runs"] = _runs(days)
    data["efforts"] = pd.DataFrame({"distance_m": 10000, "seconds": [3798.0, 3308.0], "started_at": [_at(days[0]), _at(days[-1])], "day": [days[0], days[-1]]})
    r = year_review.review(2026)
    by_title = {c["title"]: c for c in r["cards"]}
    assert by_title["Gelaufen"]["number"] == str(len(days) * 10)
    assert by_title["Die Bestzeit des Jahres"]["number"] == "55:08"
    assert "8:10 Minuten schneller" in by_title["Die Bestzeit des Jahres"]["text"]
    assert by_title["Noch 30 Tage"]["unit"] == "Kilometer bis zur 500"  # 400 sind schon voll
    assert ["30. Nov", "10 km unter einer Stunde: 55:08"] in r["sections"]["timeline"]


def test_hike_is_an_award_but_no_run(data):
    data["runs"] = _runs(_every(date(2026, 3, 2), date(2026, 5, 30), 7))
    hike = date(2026, 9, 12)
    data["treks"] = pd.DataFrame({"started_at": [_at(hike)], "ended_at": [_at(hike) + timedelta(minutes=397)], "distance_km": [27.67], "day": [hike]})
    # ein doppelt gespeicherter Lauf mit dreifacher Strecke ist zu schnell für eine Wanderung
    dup = date(2026, 4, 9)
    data["treks"] = pd.concat([data["treks"], pd.DataFrame({"started_at": [_at(dup)], "ended_at": [_at(dup) + timedelta(minutes=72)], "distance_km": [31.26], "day": [dup]})])
    r = year_review.review(2026)
    assert r["sections"]["awards"][0]["value"] == "27,7 km"
    assert dict(r["sections"]["run"]["facts"])["Längster Lauf"] == "10,0 km"


def test_gains_ignore_a_change_in_counting():
    days = _every(date(2026, 1, 1), date(2026, 3, 1), 2)
    _, steady = _gym(days, [50.0] * 15 + [60.0] * 15)
    _, sledge = _gym(days, [100.0] * 15 + [153.0] * 15)
    assert year_review._gains(steady)[0]["to"] == 60
    assert year_review._gains(sledge) == []


def test_compare_uses_only_the_shared_window(data):
    days = _every(date(2025, 7, 26), TODAY, 1)
    data["steps"] = pd.DataFrame({"day": days, "steps": [10_000 if d.year == 2025 else (30_000 if d < date(2026, 7, 26) else 12_000) for d in days]})
    data["workouts"], data["sets"] = _gym(_every(date(2025, 7, 26), TODAY, 3))
    rows = {r[0]: r[1:] for r in year_review.review(2026)["sections"]["compare"]}
    assert rows["Schritte pro Tag (ab 26. Juli)"] == ["10.000", "12.000"]  # 30.000 im Frühjahr bleiben draußen


def test_sick_days_pause_streak_and_gap():
    start = date(2026, 1, 1)
    cells = {start + timedelta(days=i): {"run": 30.0} for i in (0, 1, 4, 5)}
    sick = {date(2026, 1, 3), date(2026, 1, 4)}
    s = year_review._streak(cells, start, date(2026, 1, 6), sick, year_review._trained)
    assert s["best"] == 4 and s["gap"] == 0


def test_weight_and_food_cards_are_private(data):
    data["workouts"], data["sets"] = _gym(_every(date(2026, 1, 5), TODAY, 2))
    days = _every(date(2026, 1, 5), TODAY, 1)
    data["weight"] = pd.DataFrame({"measured_at": [_at(d) for d in days], "weight_kg": 80.0, "day": days})
    data["food"] = pd.DataFrame({"eaten_at": [_at(d) for d in days], "description": "1 Portion Cappuccino", "kcal": 50.0,
                                 "protein_g": 3.0, "source": "fddb", "day": days})
    r = year_review.review(2026)
    private = {c["title"]: c["private"] for c in r["cards"] if c["private"]}
    assert private == {"Körper": "weight", "Auf dem Teller": "food"}
    assert not any("Gewicht" in label or "Kaffee" in label for _, label in r["poster"])  # Plakat nur auf Wunsch


def test_january_opens_the_finished_year(data, monkeypatch):
    data["workouts"], data["sets"] = _gym(_every(date(2026, 1, 5), date(2027, 1, 3), 2))
    monkeypatch.setattr(year_review, "_today", lambda: date(2027, 1, 3))
    assert year_review.review()["year"] == 2026
    assert year_review.review(2027)["ongoing"]


def test_api(data):
    data["workouts"], data["sets"] = _gym(_every(date(2026, 1, 5), TODAY, 2))
    client = TestClient(app)
    assert client.get("/metrics/year-review").json()["year"] == 2026
    assert client.get("/metrics/year-review?year=2019").status_code == 404
    assert client.get("/metrics/year-review?year=12").status_code == 422
