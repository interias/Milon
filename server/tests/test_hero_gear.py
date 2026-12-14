from datetime import date, datetime, timedelta

import pandas as pd
from sqlmodel import Session, select

from app import hero
from test_hero import TODAY, add_run, hero_db, runs_frame  # noqa: F401

EMPTY_WO = pd.DataFrame(columns=["id", "started_at", "sets", "day"])


def _runs(n: int, first: date):
    return runs_frame([{"external_id": f"r{i}", "started_at": datetime.combine(first + timedelta(days=i), datetime.min.time()).replace(hour=7),
                        "distance_km": 5.0, "dur_min": 30.0, "zone": 1} for i in range(n)])


def _item(i, slot="kopf", set_="des Morgengrauens"):
    return {"id": f"drop:{i}", "name": f"Haube {set_}", "set": set_, "slot": slot, "rarity": "blau",
            "reason": "x", "source": "beute", "date": "2026-10-01"}


def test_gear_counts_only_from_equip_day_and_is_capped(monkeypatch):
    monkeypatch.setattr(hero, "gear_effects", lambda items, d, kind, unit, ctx: [("a", 0.08)] * len(items))
    runs = _runs(6, date(2026, 10, 5))  # Mo–Sa, 6 Läufe
    hist = [{"day": date(2026, 10, 7), "slot": "kopf", "item": _item(1)},
            {"day": date(2026, 10, 7), "slot": "brust", "item": _item(2, "brust")}]
    book = hero.ledger(runs, EMPTY_WO, {}, {}, set(), [], date(2026, 10, 10), hero.Mods(gear_hist=hist))
    xp = [round(e["xp"], 1) for e in book["entries"]]
    # vor dem Anlegetag ohne Bonus; danach 2 × 8 % = 16 % → Deckel 10 %; 5./6. Lauf halbe EP, Bonus darauf
    assert xp == [72, 72, 79.2, 79.2, 39.6, 39.6]
    assert round(book["totals"]["ausruestung"], 1) == 7.2 * 2 + 3.6 * 2


def test_reequipping_never_changes_past_xp(monkeypatch):
    monkeypatch.setattr(hero, "gear_effects", lambda items, d, kind, unit, ctx: [("a", 0.05)] if items else [])
    runs = _runs(4, date(2026, 10, 5))
    hist = [{"day": date(2026, 10, 5), "slot": "kopf", "item": _item(1)}]
    before = hero.ledger(runs, EMPTY_WO, {}, {}, set(), [], date(2026, 10, 8), hero.Mods(gear_hist=hist))
    later = hist + [{"day": date(2026, 10, 7), "slot": "kopf", "item": None}]  # am 7. abgelegt
    after = hero.ledger(runs, EMPTY_WO, {}, {}, set(), [], date(2026, 10, 8), hero.Mods(gear_hist=later))
    assert [e["xp"] for e in after["entries"][:2]] == [e["xp"] for e in before["entries"][:2]]
    assert after["entries"][2]["xp"] < before["entries"][2]["xp"]


def test_equip_writes_dated_history_last_state_of_day_wins(hero_db, monkeypatch):
    monkeypatch.setattr(hero, "local_today", lambda: TODAY)
    with Session(hero_db) as session:
        session.add(hero.HeroState(key="start", value="2026-10-01"))
        for day in range(1, 15):
            add_run(session, datetime(2026, 10, day, 7), km=5 + day % 4)
        session.commit()
    items = hero.overview(TODAY)["inventory"]
    a = items[-1]
    b = next((it for it in items if it["slot"] == a["slot"] and it["id"] != a["id"]), None)
    hero.equip(a["id"], TODAY)
    if b:
        hero.equip(b["id"], TODAY)
    hero.unequip(a["slot"]) if not b else None
    with Session(hero_db) as session:
        rows = session.exec(select(hero.HeroEquipHistory)).all()
    assert len(rows) == 1 and rows[0].day == TODAY
    assert rows[0].item_id == (b["id"] if b else None)
    hist = hero._gear_history()
    mods = hero.Mods(gear_hist=hist)
    assert mods.gear(TODAY - timedelta(days=1)) == {}


def test_old_equipment_seeds_history_from_today(hero_db, monkeypatch):
    monkeypatch.setattr(hero, "local_today", lambda: TODAY)
    with Session(hero_db) as session:
        session.add(hero.HeroState(key="start", value="2026-10-01"))
        for day in range(1, 15):
            add_run(session, datetime(2026, 10, day, 7), km=5 + day % 4)
        session.commit()
    item = hero.overview(TODAY)["inventory"][0]
    with Session(hero_db) as session:  # Altbestand: angelegt, aber ohne Historie
        session.add(hero.HeroEquip(slot=item["slot"], item_id=item["id"], equipped_at=datetime(2026, 10, 2)))
        session.commit()
    hero.overview(TODAY)
    hist = hero._gear_history()
    assert [(h["day"], h["slot"], h["item"]["id"]) for h in hist] == [(TODAY, item["slot"], item["id"])]
