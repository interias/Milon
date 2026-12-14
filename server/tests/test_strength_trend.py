"""Kraft-Trend mit Spanne: bekannte synthetische Verläufe müssen erkannt werden — und Rauschen nicht."""
from datetime import date, timedelta

import numpy as np
import pandas as pd
import pytest

from app.metrics import strength_trend as T

TODAY = date(2026, 12, 14)
EX = {"Bankdrücken": "Brust", "Rudern sitzend": "Rücken", "Seitheben": "Schultern", "Beinpresse": "Beine"}


def _install(monkeypatch, rows, weights=None):
    df = pd.DataFrame(rows, columns=["exercise", "tid", "weight_kg", "reps", "rpe", "started_at"])
    df["started_at"] = pd.to_datetime(df["started_at"])
    monkeypatch.setattr(T, "_read", lambda: df)
    monkeypatch.setattr(T.strength, "_muscle_group", lambda n: EX.get(n.split(" (")[0], "Sonstige"))
    from app.metrics import cycling
    w = weights if weights is not None else pd.Series(dtype=float)
    monkeypatch.setattr(cycling, "_weights", lambda: w)
    monkeypatch.setattr(T, "_cut_active", lambda today: False)


def _fn(period="3m"):
    return getattr(T.strength_trend, "__wrapped__", T.strength_trend)(period, TODAY)


def _days(n, every=3):
    return [TODAY - timedelta(days=every * i) for i in range(n)][::-1]


def test_steady_gain_is_detected_with_interval(monkeypatch):
    rows = []
    for name in EX:
        for i, d in enumerate(_days(40)):
            rows.append((name, name, 50 * 1.001 ** (3 * i), 10, None, f"{d} 10:00"))
    _install(monkeypatch, rows)
    h = _fn("3m")["headline"]
    assert h["verdict"] == "besser" and h["significant"]
    assert h["pct"] == pytest.approx((1.001 ** 91 - 1) * 100, abs=0.5)   # ~ +9,5 % in 91 Tagen


def test_noise_without_trend_stays_unclear(monkeypatch):
    rng = np.random.default_rng(3)
    rows = [(n, n, 50 * float(np.exp(rng.normal(0, 0.04))), 10, None, f"{d} 10:00") for n in EX for d in _days(30)]
    _install(monkeypatch, rows)
    h = _fn("3m")["headline"]
    assert h["verdict"] == "unklar" and h["label"] == "gleich geblieben" and h["ci"] > 0


def test_switch_to_higher_reps_is_not_a_loss(monkeypatch):
    """Planwechsel 8 → 15 Wdh. mit leichterem Gewicht: Epley sähe einen Verlust; verglichen wird nur ±3 Wdh."""
    rows = []
    for name in EX:
        for i, d in enumerate(_days(40)):
            reps, w = (8, 60.0) if i < 20 else (15, 40.0)
            rows.append((name, name, w, reps, None, f"{d} 10:00"))
    _install(monkeypatch, rows)
    h = _fn("6m")["headline"]
    assert h["verdict"] == "unklar" and abs(h["pct"]) < 1


def test_relative_strength_rises_when_weight_drops_at_equal_load(monkeypatch):
    rows = [(n, n, 50.0 + (i % 2) * 0.5, 10, None, f"{d} 10:00") for n in EX for i, d in enumerate(_days(40))]
    days = pd.date_range(TODAY - timedelta(days=130), TODAY)
    weights = pd.Series(np.linspace(80, 76, len(days)), index=days)
    _install(monkeypatch, rows, weights)
    r = _fn("3m")
    assert r["headline"]["verdict"] == "unklar"
    assert r["relative"]["verdict"] == "besser" and r["relative"]["pct"] > 2
    assert r["relative"]["weight_now"] == pytest.approx(76.0, abs=0.1)


def test_groups_and_kilo_comparison_only_with_similar_reps(monkeypatch):
    rows = []
    for i, d in enumerate(_days(45)):
        rows.append(("Rudern sitzend", "r", 50 + 0.2 * i, 10, None, f"{d} 10:00"))
        rows.append(("Bankdrücken", "b", 60, 8 if i < 30 else 14, None, f"{d} 10:00"))
    _install(monkeypatch, rows)
    r = _fn("3m")
    g = {x["group"]: x for x in r["groups"]}
    assert g["Rücken"]["verdict"] == "besser"
    ex = {e["exercise"]: e for e in r["exercises"]}
    assert ex["Rudern sitzend"]["then"]["reps"] == 10 and ex["Rudern sitzend"]["pct"] > 0
    assert ex["Bankdrücken"]["then"] is None                              # damals 8, heute 14 → kein Vergleich
    assert r["near_best"]["count"] >= 1


def test_same_template_under_two_names_is_one_exercise(monkeypatch):
    rows = []
    for i, d in enumerate(_days(40)):
        name = "Seitheben (Maschine)" if i < 20 else "Seitheben (Machine)"
        rows.append((name, "s1", 20 + 0.1 * i, 12, None, f"{d} 10:00"))
    _install(monkeypatch, rows)
    s = T.sessions()
    assert s["key"].nunique() == 1 and set(s["name"]) == {"Seitheben (Machine)"}


def test_exercise_trend_uses_last_rep_band(monkeypatch):
    rows = [("Seitheben", "s", 30 + (0.3 * i if i >= 25 else 0), 8 if i < 25 else 12, None, f"{d} 10:00")
            for i, d in enumerate(_days(40, every=2))]
    _install(monkeypatch, rows)
    tr = T.exercise_trend("Seitheben", today=TODAY)
    assert tr["reps_from"] == 9 and tr["verdict"] == "besser"


def test_empty_database():
    import pandas as pd  # noqa
    assert T.sessions(pd.DataFrame(columns=["exercise", "tid", "weight_kg", "reps", "rpe", "started_at"])).empty


def test_snapshot_line_names_interval_and_cut_goal():
    from app.coach.snapshot import _kraft_trend_line
    kt = {"headline": {"pct": 1.6, "ci": 5.4, "label": "gleich geblieben"},
          "relative": {"pct": None}, "cut": True,
          "groups": [{"group": "Rücken", "pct": 7.9, "ci": 3.9, "label": "stärker geworden"}]}
    line = _kraft_trend_line(kt)
    assert "+1.6 % ± 5.4 % → gleich geblieben" in line and "Ziel = Kraft je kg halten" in line
    assert "je kg Körpergewicht zu wenig Daten" in line and "Rücken +7.9 %" in line
    assert _kraft_trend_line({}) == "KRAFT-TREND: –"
