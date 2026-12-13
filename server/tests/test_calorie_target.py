from datetime import date

import pytest

from app.config import settings
from app.metrics import calorie_target as ct


def test_intake_for_matches_model_balance():
    # 0,9·I − B − A = Tempo · Gewicht · 7.700 / 7
    i = ct.intake_for(-0.75, 2000, 500, 80)
    assert 0.9 * i - 2000 - 500 == pytest.approx(-0.0075 * 80 * 7700 / 7)
    assert ct.intake_for(0, 2000, 500, 80) == pytest.approx(2500 / 0.9)


@pytest.fixture
def fake(monkeypatch):
    state = {"active_today": 100, "phase": {"start": "2026-12-13", "rate_min_pct": -1.0, "rate_max_pct": -0.5,
                                            "name": "Cut Standard", "kind": "cut"}}
    monkeypatch.setattr(ct.body, "adaptive_tdee", lambda: {
        "tdee": 2700, "tdee_sd": 80, "today": "2026-12-14", "weight_trend": 74.0,
        "active_kcal_today": state["active_today"], "active_avg": 450,
        "parts": {"base": 2000, "resting": 1800}})
    monkeypatch.setattr(ct.weight_phase, "status", lambda now: {"phase": state["phase"], "rate": None,
                                                                "label": "x", "verdict": "wenig_daten"})
    monkeypatch.setattr(ct.nutrition, "today", lambda: {"date": "2026-12-14", "kcal": 600, "protein": 50})
    monkeypatch.setattr(ct.nutrition, "protein_target", lambda: 160)
    monkeypatch.setattr(ct, "_meals_today", lambda: [])
    monkeypatch.setattr(ct, "_goal_weight", lambda: None)
    return state


def test_target_uses_phase_midpoint_and_typical_activity(fake):
    r = ct.today(date(2026, 12, 14))
    assert r["phase"]["day"] == 2
    assert r["active"] == 450 and not r["active_is_today"]
    assert r["target"] == round(ct.intake_for(-0.75, 2000, 450, 74) / 10) * 10
    assert r["maintenance"] == round(2450 / 0.9 / 10) * 10
    assert r["target_min"] < r["target"] < r["target_max"]
    assert r["remaining"] == r["target"] - 600
    assert r["protein"] | {"meals": []} == {"target": 160, "eaten": 50, "remaining": 110, "fixed": False, "meals": []}


def test_active_day_raises_target(fake):
    low = ct.today(date(2026, 12, 14))["target"]
    fake["active_today"] = 1000
    high = ct.today(date(2026, 12, 14))
    assert high["active_is_today"] and high["target"] - low == pytest.approx(550 / 0.9, abs=10)


def test_no_phase_means_maintenance(fake):
    fake["phase"] = None
    r = ct.today(date(2026, 12, 14))
    assert r["phase"] is None and r["target"] == r["maintenance"] and r["deficit"] == 0


def test_target_never_below_resting(fake, monkeypatch):
    fake["phase"] |= {"rate_min_pct": -3.0, "rate_max_pct": -3.0}
    r = ct.today(date(2026, 12, 14))
    assert r["floored"] and r["target"] == 1800


def test_fixed_protein_setting(monkeypatch):
    monkeypatch.setattr(settings, "protein_target_g", 160.0)
    assert ct.nutrition.protein_target() == 160


def test_fixed_calorie_target_overrides_and_reports_implied_rate(fake, monkeypatch):
    monkeypatch.setattr(settings, "calorie_target_kcal", 2200.0)
    r = ct.today(date(2026, 12, 14))
    assert r["fixed"] and r["target"] == 2200 and r["remaining"] == 1600
    assert ct.intake_for(r["goal_rate_pct"], 2000, 450, 74) == pytest.approx(2200, abs=1)
    assert r["target_min"] <= 2200 <= r["target_max"]


def test_fixed_calorie_target_yields_to_maintenance_day(fake, monkeypatch):
    monkeypatch.setattr(settings, "calorie_target_kcal", 2200.0)
    monkeypatch.setattr(ct.cut, "is_maintenance", lambda d: True)
    r = ct.today(date(2026, 12, 14))
    assert not r["fixed"] and r["target"] == r["maintenance"]


def test_expected_expenditure_and_balance(fake):
    r = ct.today(date(2026, 12, 14))
    x = r["expenditure"]
    assert x["base"] == 2000 and x["active"] == 450
    assert x["tef"] == round(0.1 * r["target"])                      # 600 eaten < target: digest the target
    assert x["expected"] == round((2450 + 0.1 * r["target"]) / 10) * 10
    assert x["balance"] == round((600 - (2450 + 0.1 * r["target"])) / 10) * 10 and x["fat_g"] < 0
