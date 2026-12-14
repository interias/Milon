from datetime import date, datetime, timedelta

import pandas as pd
from fastapi.testclient import TestClient
from sqlmodel import Session

from app import hero, hero_durability as dur
from test_hero import TODAY, add_run, hero_db, runs_frame  # noqa: F401

EMPTY_WO = pd.DataFrame(columns=["id", "started_at", "sets", "day"])
ITEM = {"id": "drop:1", "name": "Haube des Morgengrauens", "set": "des Morgengrauens", "slot": "kopf", "rarity": "blau",
        "reason": "x", "source": "beute", "date": "2026-10-01"}


def _runs(n: int, first: date, minutes: float = 60.0):
    return runs_frame([{"external_id": f"r{i}", "started_at": datetime.combine(first + timedelta(days=i), datetime.min.time()).replace(hour=7),
                        "distance_km": 10.0, "dur_min": minutes, "zone": 1} for i in range(n)])


def test_wear_per_unit_and_minute():
    assert dur.wear("kraft", None) == 2.0
    assert dur.wear("lauf", 60) == 3.0
    assert dur.wear("rad", 0) == 1.0


def test_only_worn_items_wear_and_repair_resets():
    first = date(2026, 12, 14)
    runs = _runs(40, first)
    mods = hero.Mods(gear_hist=[{"day": first + timedelta(days=5), "slot": "kopf", "item": ITEM}])
    units = dur.units(runs, None, EMPTY_WO)
    tl = dur.Timeline(mods.gear, units, [])
    # angelegt ab Lauf 6 → 35 Läufe × 3 Punkte = 105 → kaputt; vorher getragene Läufe verschleißen nicht
    assert tl.value("drop:1") == 0
    assert tl.value("drop:2") == 100
    broken_runs = [k for k, ids in tl.broken_before.items() if "drop:1" in ids]
    assert len(broken_runs) == 35 - 34  # 34 Läufe à 3 = 102 → ab dem 35. getragenen Lauf kaputt
    assert tl.broken_at_end_of(first + timedelta(days=39)) == {"drop:1"}
    assert tl.broken_at_end_of(first) == frozenset()
    repaired = dur.Timeline(mods.gear, units, [{"at": datetime(2027, 1, 13, 12), "item_id": "drop:1"}])
    assert repaired.value("drop:1") > 0


def test_units_before_start_never_wear():
    runs = _runs(10, date(2026, 11, 1))
    assert dur.units(runs, None, EMPTY_WO) == []


def test_broken_item_has_no_effect_but_base_xp_stays(monkeypatch):
    monkeypatch.setattr(hero, "gear_effects", lambda items, d, kind, unit, ctx: [("a", 0.05)] * len(items))
    first = date(2026, 12, 14)
    runs = _runs(36, first)
    mods = hero.Mods(gear_hist=[{"day": first, "slot": "kopf", "item": ITEM}])
    base = hero.ledger(runs, EMPTY_WO, {}, {}, set(), [], first + timedelta(days=35), hero.Mods(gear_hist=mods.gear_hist))
    mods.durability = dur.Timeline(mods.gear, dur.units(runs, None, EMPTY_WO), [])
    book = hero.ledger(runs, EMPTY_WO, {}, {}, set(), [], first + timedelta(days=35), mods)
    gear_xp = [e["xp"] - b["xp"] for e, b in zip(book["entries"], base["entries"])]
    assert all(g == 0 for g in gear_xp[:34])        # bis Lauf 34 wirkt das Teil wie bisher
    assert all(g < 0 for g in gear_xp[34:])          # 35. und 36. Lauf: kaputt → kein Bonus
    assert book["totals"]["laufen"] == base["totals"]["laufen"]  # Grund-EP unverändert


def test_repair_cost_scales_with_damage_and_rarity():
    sell = lambda it: 80000  # noqa: E731 — 8 Gold Händlerpreis
    assert dur.repair_cost(ITEM, 100, sell) == 0
    assert dur.repair_cost(ITEM, 0, sell) == 12000      # 15 % von 8 Gold
    assert dur.repair_cost(ITEM, 58, sell) == 5000
    assert dur.repair_cost(ITEM, 99.9, sell) == 100      # mindestens 1 Silber
    assert dur.state(0) == "broken" and dur.state(24) == "damaged" and dur.state(25) == "ok"


def test_overview_repair_and_gold(hero_db, monkeypatch):
    from app.main import app
    monkeypatch.setattr(hero, "local_today", lambda: TODAY)
    monkeypatch.setattr(dur, "DURABILITY_FROM", date(2026, 10, 2))
    with Session(hero_db) as session:
        session.add(hero.HeroState(key="start", value="2026-10-01"))
        for day in range(1, 15):
            add_run(session, datetime(2026, 10, day, 7), km=5 + day % 4)
        session.commit()
    item = hero.overview(TODAY)["inventory"][-1]
    with Session(hero_db) as session:  # seit dem 2. angelegt
        session.add(hero.HeroEquipHistory(day=date(2026, 10, 2), slot=item["slot"], item_id=item["id"], item_json=hero._snapshot(item)))
        session.add(hero.HeroEquip(slot=item["slot"], item_id=item["id"], equipped_at=datetime(2026, 10, 2)))
        session.commit()
    view = hero.overview(TODAY)
    worn = view["equipment"][item["slot"]]
    assert worn["durability"] < 100 and worn["repair_cost"] > 0
    assert view["repair_all_cost"] == worn["repair_cost"]
    gold = view["gold"]["balance"]
    client = TestClient(app)
    monkeypatch.setattr(dur, "REPAIR_SHARE", 10_000.0)
    assert client.post("/hero/repair", json={"item_id": item["id"]}).status_code == 409  # zu wenig Gold
    monkeypatch.setattr(dur, "REPAIR_SHARE", 0.15)
    assert client.post("/hero/repair", json={"item_id": "nope"}).status_code == 404
    r = client.post("/hero/repair-all")
    assert r.status_code == 200 and r.json()["cost"] == worn["repair_cost"]
    after = hero.overview(TODAY)
    assert after["equipment"][item["slot"]]["durability"] == 100
    assert after["gold"]["balance"] == gold - worn["repair_cost"]
    assert client.post("/hero/repair-all").status_code == 409  # nichts mehr kaputt
