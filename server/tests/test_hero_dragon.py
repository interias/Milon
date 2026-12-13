from datetime import date, timedelta

from app import hero_dragon
from app.metrics import weight_phase

START = date(2026, 12, 1)


def _setup(monkeypatch, series, intake=1900):
    weight_phase.set_phase(START, "cut_standard")
    rows = [{"date": (START + timedelta(days=i - 1)).isoformat(), "weight_trend": 76.0, "intake": intake,
             "expenditure_day": 2670} for i in range(40)]
    monkeypatch.setattr(hero_dragon, "_model_rows", lambda: rows)
    monkeypatch.setattr(hero_dragon, "_composition", lambda: {
        "available": True, "current": {"date": series[-1]["date"], "ffm_mid": 61.6, "bf_mid": series[-1]["bf_mid"]},
        "series": series})


def test_no_cut_no_dragon():
    assert hero_dragon.dragon(date(2026, 12, 10)) is None


def test_hp_from_fat_to_twelve_percent_and_damage_from_deficit(monkeypatch):
    _setup(monkeypatch, [{"date": "2026-11-20", "bf_mid": 17.5}])
    d = hero_dragon.dragon(date(2026, 12, 11))
    # Ziel 61,6 / 0,88 = 70 kg → 6 kg Lebensleiste; 10 Tage à 770 kcal = 1 kg Schaden
    assert d["weight_goal"] == 70.0 and d["hp_kg"] == 6.0
    assert d["damage_kg"] == 1.0 and d["remaining"] == round(1 - 1 / 6, 3)
    assert [p["pct"] for p in d["phases"]] == [16, 15, 14, 12]
    assert not any(p["defeated"] for p in d["phases"]) and hero_dragon.events(d) == []


def test_phase_falls_only_with_a_waist_measurement_after_the_start(monkeypatch):
    series = [{"date": "2026-11-20", "bf_mid": 17.5}, {"date": "2026-12-14", "bf_mid": 15.8},
              {"date": "2026-12-21", "bf_mid": 14.9}]
    _setup(monkeypatch, series)
    d = hero_dragon.dragon(date(2026, 12, 22))
    fallen = {p["pct"]: p["defeated_on"] for p in d["phases"] if p["defeated"]}
    assert fallen == {16: "2026-12-14", 15: "2026-12-21"}
    ev = hero_dragon.events(d)
    assert [e["loot"] for e in ev] == ["lila", "lila"] and ev[0]["date"] == "2026-12-14"
    at15 = next(p["at_hp"] for p in d["phases"] if p["pct"] == 15)
    assert d["remaining"] == at15  # Bestätigung reißt die Leiste bis zur Phasenlinie


def test_phases_already_passed_before_the_cut_are_skipped(monkeypatch):
    _setup(monkeypatch, [{"date": "2026-11-20", "bf_mid": 15.5}])
    d = hero_dragon.dragon(date(2026, 12, 11))
    assert [p["pct"] for p in d["phases"]] == [15, 14, 12]
