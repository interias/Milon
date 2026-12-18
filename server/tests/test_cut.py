from datetime import date, timedelta

import pandas as pd

from app.metrics import cut, weight_phase

START = date(2026, 12, 1)
TODAY = date(2026, 12, 10)


def _rows(intake=1900):
    return [{"date": (START + timedelta(days=i - 3)).isoformat(), "weight_trend": 80 - 0.08 * i, "base": 2200,
             "active_day": 300, "active_avg": 300, "intake": intake, "expenditure_day": 2700}
            for i in range(14)]


def _patch(monkeypatch, *, rows=None, protein=None, steps=None, sick=(), strength=None):
    weight_phase.set_phase(START, "cut_standard")
    monkeypatch.setattr(cut, "_model_rows", lambda: rows if rows is not None else _rows())
    monkeypatch.setattr(cut, "_protein_by_day", lambda start: protein or {})
    monkeypatch.setattr(cut, "_steps_by_day", lambda: steps or {})
    monkeypatch.setattr(cut, "_sick_days", lambda start: set(sick))
    monkeypatch.setattr(cut, "_strength_series", lambda: strength or [])
    monkeypatch.setattr(cut, "_checkins", lambda: [])
    monkeypatch.setattr(cut, "_sleep_states", lambda days: {})
    monkeypatch.setattr(cut, "_weights", lambda: pd.Series(dtype=float))
    from app.metrics import composition, nutrition
    monkeypatch.setattr(nutrition, "protein_target", lambda: 160)
    monkeypatch.setattr(composition, "estimate", lambda: {"available": True, "current": {"date": "2026-11-30", "bf_low": 15.0, "bf_high": 20.0},
                        "milestones": [{"pct": 12, "title": "Sixpack", "grade": "erfahrung", "status": "open",
                                        "weight_low": 70.0, "weight_high": 72.0}]})


def test_no_cut_phase_means_no_cockpit():
    assert cut.cockpit(TODAY) == {"active": False}


def test_deficit_butter_and_countdown(monkeypatch):
    _patch(monkeypatch)
    c = cut.cockpit(TODAY)
    assert c["day"] == 10 and c["days_total"] == 90
    # 9 abgeschlossene Tage à 800 kcal Defizit, heute zählt noch nicht
    assert c["deficit_kcal"] == 9 * 800
    assert c["butter"] == round(7200 / 1850, 1)
    assert c["fat_kg"] == round(7200 / 7700, 2)


def test_chains_pause_on_sick_and_maintenance_days(monkeypatch):
    days = [START + timedelta(days=i) for i in range(10)]
    protein = {d: 170 for d in days}
    protein[START + timedelta(days=4)] = 90       # Bruch am 5. Tag
    steps = {d: 12_000 for d in days[:-1]}         # heute noch offen
    _patch(monkeypatch, protein=protein, steps=steps, sick={START + timedelta(days=7)})
    cut.set_maintenance(START + timedelta(days=8), True)
    c = cut.cockpit(TODAY)
    p = c["chains"]["protein"]
    # Tage 6–10 Treffer, Tag 8 krank (Pause) → 4 Treffer am Stück inklusive heute
    assert p["streak"] == 4 and p["today"] == "hit"
    s = c["chains"]["steps"]
    assert s["today"] == "open" and s["streak"] == 8   # 9 Tage bis gestern, einer davon krank
    k = c["chains"]["kcal"]
    assert k["today"] == "open"
    assert any(h["state"] == "pause" for h in k["history"])


def test_kcal_chain_uses_corridor_of_the_day(monkeypatch):
    _patch(monkeypatch, rows=_rows(intake=2600))   # weit über dem Cut-Korridor
    k = cut.cockpit(TODAY)["chains"]["kcal"]
    assert k["streak"] == 0 and k["hits"] == 0 and k["days"] == 9


def test_prognosis_from_planned_rate_until_measured(monkeypatch):
    _patch(monkeypatch)
    c = cut.cockpit(TODAY)
    assert c["rate_source"] == "geplant"
    (m,) = c["prognosis"]
    assert m["pct"] == 12 and m["from"] <= m["mid"] <= m["to"]


def test_strength_guard_warns_from_minus_two_and_a_half_percent():
    series = [{"week": "2026-11-24", "smoothed": 120.0}, {"week": "2026-12-08", "smoothed": 116.9}]
    g = cut.strength_guard(START, series)
    assert g["delta_pct"] == -2.6 and g["warn"] is True
    series[-1]["smoothed"] = 118.0
    assert cut.strength_guard(START, series)["warn"] is False
    assert cut.strength_guard(START, [{"week": "2026-12-08", "smoothed": 118.0}])["available"] is False


def test_maintenance_day_sets_target_to_maintenance(monkeypatch):
    from app.metrics import body, calorie_target, nutrition
    weight_phase.set_phase(START, "cut_standard")
    monkeypatch.setattr(body, "adaptive_tdee", lambda: {"tdee": 2700, "today": TODAY.isoformat(), "weight_trend": 80.0,
                        "parts": {"base": 2200, "resting": 1700}, "active_kcal_today": 0, "active_avg": 300, "tdee_sd": 80})
    monkeypatch.setattr(nutrition, "today", lambda: {"kcal": 0, "protein": 0})
    monkeypatch.setattr(nutrition, "protein_target", lambda: 160)
    monkeypatch.setattr(calorie_target, "_meals_today", lambda: [])
    monkeypatch.setattr(calorie_target, "_goal_weight", lambda: None)
    normal = calorie_target.today(TODAY)
    cut.set_maintenance(TODAY, True)
    planned = calorie_target.today(TODAY)
    assert planned["maintenance_day"] is True and normal["maintenance_day"] is False
    assert planned["target"] == planned["maintenance"] > normal["target"]


def test_weigh_comment_calls_a_jump_water(monkeypatch):
    from app.metrics import body
    days = pd.date_range("2026-12-01", "2026-12-10")
    weights = pd.Series([80.0] * 9 + [81.0], index=days)
    monkeypatch.setattr(body, "_weight_daily", lambda: weights)
    lines = cut.weigh_comment(TODAY)["lines"]
    assert "Wasser, kein Fett" in lines[0] and "+1,0 kg" in lines[0]


def test_weigh_comment_calms_a_plateau_in_a_cut(monkeypatch):
    from app.metrics import body
    weight_phase.set_phase(date(2026, 11, 1), "cut_standard")
    days = pd.date_range("2026-11-01", "2026-12-10")
    monkeypatch.setattr(body, "_weight_daily", lambda: pd.Series(80.0, index=days))
    monkeypatch.setattr(cut, "_model_rows", lambda: [{"date": d.date().isoformat(), "intake": 1900, "expenditure_day": 2600}
                                                     for d in days])
    lines = cut.weigh_comment(TODAY)["lines"]
    assert any("steht seit 10 Tagen" in line for line in lines)


def test_hunger_check_suggests_measures():
    entries = [{"day": (TODAY - timedelta(days=i)).isoformat(), "hunger": 5, "extra_food": 1} for i in range(1, 5)]
    h = cut.hunger_check(entries, TODAY)
    assert h["hunger_avg"] == 5.0 and h["extra_days"] == 4 and len(h["tips"]) == 2
    calm = [{"day": (TODAY - timedelta(days=i)).isoformat(), "hunger": 1, "extra_food": 0} for i in range(1, 4)]
    assert cut.hunger_check(calm, TODAY)["tips"] == ["Hunger gut im Griff — weiter so."]


def test_kcal_chain_with_deficit_goal_counts_500_plus_minus_100(monkeypatch):
    from app.config import settings
    monkeypatch.setattr(settings, "calorie_deficit_kcal", 500.0)
    _patch(monkeypatch, rows=_rows(intake=2150))   # Grund 2200 + Bewegung 300 + Verdauung → Defizit ≈ 565
    assert cut.cockpit(TODAY)["chains"]["kcal"]["hits"] == 9
    _patch(monkeypatch, rows=_rows(intake=2600))   # Defizit ≈ 160: daneben, auch mit ±5 %
    assert cut.cockpit(TODAY)["chains"]["kcal"]["hits"] == 0
    _patch(monkeypatch, rows=_rows(intake=2010))   # Defizit ≈ 690: über 600, die ±5 % fangen es auf
    assert cut.cockpit(TODAY)["chains"]["kcal"]["hits"] == 9


def test_days_before_the_deficit_switch_use_the_old_corridor(monkeypatch):
    from app.config import settings
    monkeypatch.setattr(settings, "calorie_deficit_kcal", 500.0)
    monkeypatch.setattr(settings, "calorie_deficit_since", TODAY - timedelta(days=2))
    _patch(monkeypatch, rows=_rows(intake=1750))   # Defizit 950: im alten Cut-Korridor, für das Defizit-Ziel zu viel
    hist = {h["date"]: h["state"] for h in cut.cockpit(TODAY)["chains"]["kcal"]["history"]}
    assert hist[(TODAY - timedelta(days=3)).isoformat()] == "hit"
    assert hist[(TODAY - timedelta(days=1)).isoformat()] == "miss"


def _scale(start_kg, per_day, days, skip=()):
    idx = [pd.Timestamp(START + timedelta(days=i)) for i in range(-7, days) if i not in skip]
    return pd.Series([start_kg + per_day * (pd.Timestamp(d) - pd.Timestamp(START)).days for d in idx], index=idx)


def test_weighed_compares_week_means_with_deficit_of_the_same_span():
    today = START + timedelta(days=20)                     # Cut-Woche 3 läuft (Tag 15–21)
    rows = {START + timedelta(days=i): {"intake": 1900, "expenditure_day": 2670} for i in range(-7, 21)}
    w = cut.weighed(START, today, rows, _scale(80.0, -0.1, 21))   # 100 g/Tag = 770 kcal/Tag
    assert w["available"] and w["week"] == 3 and w["cur_running"]
    assert [b["n"] for b in w["blocks"]] == [7, 7, 7, 7]
    # Blockmitten Tag −4 und Tag 17 → Defizit der Tage −3…17 (21 × 770), Waage 80,4 → 78,3 = −2,1 kg
    assert w["span_days"] == 21 and w["kg"] == 2.1
    assert w["ratio"] == 1.0 and w["butter"] == round(2.1 * 7700 / 1850, 1)
    assert w["note"] == "Rechnung und Waage passen zusammen."
    assert w["blocks"][1]["delta"] == -0.7


def test_weighed_needs_four_weigh_ins_and_flags_water_and_underreporting():
    rows = {START + timedelta(days=i): {"intake": 1900, "expenditure_day": 2700} for i in range(-7, 28)}
    few = cut.weighed(START, START + timedelta(days=2), rows, _scale(80.0, -0.1, 3))
    assert not few["available"] and "3 von 4 Wiegungen" in few["reason"]
    early = cut.weighed(START, START + timedelta(days=8), rows, _scale(80.0, -0.2, 9))
    assert early["water_phase"] and "Speicher" in early["note"]
    assert early["ratio"] is None and early["compare_from"] == (START + timedelta(days=14)).isoformat()
    slow = cut.weighed(START, START + timedelta(days=27), rows, _scale(80.0, -0.04, 28))
    assert slow["ratio"] < cut.LOW_RATIO and "mehr im Essen" in slow["note"]
