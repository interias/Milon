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
    monkeypatch.setattr(ct, "_intake_this_week", lambda now: {})   # never read data/tracker.db
    monkeypatch.setattr(ct.cut, "maintenance_days", lambda: [])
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


MON, THU = date(2026, 12, 14), date(2026, 12, 17)


def test_week_budget_spreads_an_overrun_over_the_rest_of_the_week():
    w = ct.week_budget(THU, 2200, 2900, set(), {MON: 2500, date(2026, 12, 15): 2200, date(2026, 12, 16): 2200})
    assert w["budget"] == 15400 and w["over"] == 300 and w["days_left"] == 4
    assert w["target"] == pytest.approx(2125) and not w["clamped"]
    assert w["avg_logged"] == 2300


def test_week_budget_is_capped_and_missing_days_count_neutral():
    w = ct.week_budget(THU, 2200, 2900, set(), {MON: 4000})   # Tue/Wed without entries count as 2200
    assert w["logged_days"] == 1 and w["over"] == 1800
    assert w["target"] == 1900 and w["clamped"]                 # 1.750 would be a crash day: capped at -300
    first = ct.week_budget(MON, 2200, 2900, set(), {})
    assert first["target"] == 2200 and first["days_left"] == 7


def test_week_budget_counts_maintenance_days_with_maintenance():
    w = ct.week_budget(MON, 2200, 2900, {date(2026, 12, 20)}, {})
    assert w["budget"] == 6 * 2200 + 2900 and w["days_left"] == 6 and w["target"] == pytest.approx(2200)


def test_today_uses_week_target_and_suggests_from_the_scale(fake, monkeypatch):
    monkeypatch.setattr(settings, "calorie_target_kcal", 2200.0)
    monkeypatch.setattr(ct, "_intake_this_week", lambda now: {})
    monkeypatch.setattr(ct.cut, "maintenance_days", lambda: [])
    r = ct.today(MON)
    assert r["target"] == 2200 and r["week"]["budget"] == 15400 and r["suggestion"] is None
    monkeypatch.setattr(ct, "_intake_this_week", lambda now: {MON: 2800})
    r = ct.today(date(2026, 12, 15))
    assert r["target"] == 2100 and r["base_target"] == 2200        # 600 over, spread over 6 days
    monkeypatch.setattr(ct.weight_phase, "status", lambda now: {"phase": fake["phase"], "certain": True,
                                                                "kcal_per_day": -150, "label": "eher zu langsam"})
    assert ct.today(MON)["suggestion"] == {"kcal_per_day": -150, "target": 2050, "label": "eher zu langsam"}


def test_week_budget_starts_at_the_phase_start():
    sun = date(2026, 12, 20)
    w = ct.week_budget(sun, 2200, 2900, set(), {MON: 3000, THU: 2900}, since=sun)
    assert w["start"] == "2026-12-20" and w["budget"] == 2200 and w["over"] == 0 and w["target"] == 2200
    mid = ct.week_budget(date(2026, 12, 18), 2200, 2900, set(), {THU: 2500}, since=THU)
    assert mid["budget"] == 4 * 2200 and mid["over"] == 300 and mid["target"] == pytest.approx(2100)


def test_intake_for_deficit_matches_model_balance():
    i = ct.intake_for_deficit(500, 2000, 450)
    assert 2000 + 450 + 0.1 * i - i == pytest.approx(500)


def test_deficit_target_follows_movement_and_beats_fixed_target(fake, monkeypatch):
    monkeypatch.setattr(settings, "calorie_target_kcal", 2200.0)
    monkeypatch.setattr(settings, "calorie_deficit_kcal", 500.0)
    monkeypatch.setattr(ct.expenditure, "model", lambda: [])
    r = ct.today(date(2026, 12, 14))
    assert r["mode"] == "deficit" and not r["fixed"]
    assert r["target"] == round(ct.intake_for_deficit(500, 2000, 450) / 10) * 10
    assert r["deficit"] == 500 and r["deficit_goal"] == 500
    assert r["target_min"] == round(ct.intake_for_deficit(600, 2000, 450) / 10) * 10
    assert r["target_max"] == round(ct.intake_for_deficit(400, 2000, 450) / 10) * 10
    fake["active_today"] = 1000
    more = ct.today(date(2026, 12, 14))
    assert more["target"] - r["target"] == pytest.approx(550 / 0.9, abs=10) and more["deficit"] == 500


def test_deficit_week_uses_real_expenditure_of_past_days(fake, monkeypatch):
    monkeypatch.setattr(settings, "calorie_deficit_kcal", 500.0)
    # Montag 14.12. ist heute → keine Vortage; am Mittwoch zählen Mo/Di mit ihrem echten Verbrauch.
    rows = [{"date": "2026-12-14", "base": 2000, "active_day": 900}, {"date": "2026-12-15", "base": 2000, "active_day": 900}]
    monkeypatch.setattr(ct.expenditure, "model", lambda: rows)
    monkeypatch.setattr(ct, "_intake_this_week", lambda now: {date(2026, 12, 14): ct.intake_for_deficit(500, 2000, 900),
                                                             date(2026, 12, 15): ct.intake_for_deficit(500, 2000, 900)})
    monkeypatch.setattr(ct.weight_phase, "status", lambda now: {"phase": fake["phase"], "rate": None})
    r = ct.today(date(2026, 12, 16))
    assert r["week"]["over"] == 0  # Mo/Di genau am Defizit, obwohl mehr gegessen als an einem ruhigen Tag
    assert r["target"] == round(ct.intake_for_deficit(500, 2000, 450) / 10) * 10
