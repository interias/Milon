import json

import pandas as pd

from app.metrics import body, composition


def _setup(monkeypatch, waists, weight=73.5, height=178.0):
    monkeypatch.setattr(composition, "_waists", lambda: pd.Series(waists, dtype=float))
    dates = pd.date_range("2026-01-01", "2026-10-31")
    monkeypatch.setattr(body, "_weight_daily", lambda: pd.Series(weight, index=dates))
    monkeypatch.setattr(composition.settings, "body_height_cm", height)


def test_band_is_rfm_minus_photo_offset_with_lean_mass(monkeypatch):
    _setup(monkeypatch, {pd.Timestamp("2026-03-15"): 84.0, pd.Timestamp("2026-10-14"): 81.0})
    out = composition.estimate()
    json.dumps(out, allow_nan=False)
    c = out["current"]
    assert c["bf_high"] == round(64 - 20 * 178 / 81, 1) == 20.0
    assert c["bf_low"] == 15.0 and c["bf_mid"] == 17.5
    assert c["whtr"] == 0.455 and out["whtr_delta"] == round(81 / 178 - 84 / 178, 3)
    high = 64 - 20 * 178 / 81
    assert c["ffm_low"] == round(73.5 * (1 - high / 100), 1) and c["ffm_high"] == round(73.5 * (1 - (high - 5) / 100), 1)
    assert composition.current_ffm() == c["ffm_mid"]


def test_without_height_or_waist_nothing_is_invented(monkeypatch):
    _setup(monkeypatch, {pd.Timestamp("2026-10-14"): 81.0}, height=None)
    assert composition.estimate()["available"] is False
    _setup(monkeypatch, {})
    assert composition.estimate()["available"] is False
    assert composition.current_ffm() is None


def test_measurement_without_nearby_weighings_has_no_masses(monkeypatch):
    _setup(monkeypatch, {pd.Timestamp("2025-01-15"): 90.0})
    c = composition.estimate()["current"]
    assert c["weight"] is None and "ffm_low" not in c and c["bf_low"] is not None


def test_milestones_compare_against_the_whole_range():
    current = {"bf_low": 13.0, "bf_high": 18.0, "ffm_low": 60.0, "ffm_high": 63.0}
    by_pct = {m["pct"]: m for m in composition.milestones(current)}
    assert by_pct[20]["status"] == "reached"   # ganze Spanne darunter
    assert by_pct[18]["status"] == "reached"   # Obergrenze genau auf der Linie
    assert by_pct[15]["status"] == "inside"
    assert by_pct[12]["status"] == "open"
    assert by_pct[12]["weight_low"] == round(60 / 0.88, 1)
    assert by_pct[12]["weight_high"] == round(63 / 0.88, 1)
    assert {m["grade"] for m in by_pct.values()} <= {"studie", "konsens", "erfahrung"}


def test_milestones_without_masses_have_no_weight():
    rows = composition.milestones({"bf_low": 15.0, "bf_high": 20.0})
    assert all(m["weight_low"] is None for m in rows)
