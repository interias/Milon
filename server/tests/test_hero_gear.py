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


class U:  # Einheit (Lauf/Fahrt/Kraft)
    def __init__(self, hour, zone=None):
        self.started_at = pd.Timestamp(2026, 10, 7, hour)
        self.zone = zone


def _worn(*sets):
    return {f"s{i}": _item(i, f"s{i}", s) for i, s in enumerate(sets)}


D = date(2026, 10, 7)  # Herbst


def test_time_affix_only_in_its_window_and_night_never():
    worn = _worn("des Morgengrauens")
    assert [p for _, p in hero.gear_effects(worn, D, "lauf", U(7), {})] == [0.03]
    assert hero.gear_effects(worn, D, "kraft", U(9), {}) == []
    assert hero.gear_effects(_worn("der Nacht"), D, "lauf", U(23), {}) == []
    assert hero.gear_effects(_worn("der Nacht", "der Nacht"), D, "lauf", U(23), {}) == []


def test_zone_affix_ride_and_run_alike_glut_only_first_hard():
    assert [p for _, p in hero.gear_effects(_worn("der Grundlage"), D, "lauf", U(10, 1), {})] == [0.05]
    assert [p for _, p in hero.gear_effects(_worn("der Ausdauer"), D, "rad", U(10, 1), {})] == [0.05]
    assert hero.gear_effects(_worn("der Ausdauer"), D, "kraft", U(10), {}) == []
    glut = _worn("der Glut")
    assert [p for _, p in hero.gear_effects(glut, D, "lauf", U(10, 3), {"hard_index": 1})] == [0.05]
    assert hero.gear_effects(glut, D, "lauf", U(10, 3), {"hard_index": 2}) == []


def test_set_bonuses_two_and_four_pieces():
    easy2 = hero.gear_effects(_worn("des ruhigen Atems", "des ruhigen Atems"), D, "lauf", U(10, 0), {})
    assert sorted(p for _, p in easy2) == [0.05, 0.05, 0.08]  # 2 × Affix + 2er-Bonus
    easy4 = hero.gear_effects(_worn(*["des ruhigen Atems"] * 4), D, "lauf", U(10, 0), {"focus": True})
    assert round(sum(p for _, p in easy4), 2) == 0.38  # über dem Deckel …
    mods = hero.Mods(gear_hist=[{"day": D, "slot": s, "item": it} for s, it in _worn(*["des ruhigen Atems"] * 4).items()])
    assert mods.gear_pct(D, "lauf", U(10, 0), {"focus": True}) == hero.GEAR_CAP  # … und gedeckelt
    hard = _worn("der Glut", "der Glut")
    assert sum(p for _, p in hero.gear_effects(hard, D, "lauf", U(10, 2), {"hard_index": 3})) == 0  # 3. harte Einheit
    assert [p for _, p in hero.gear_effects(_worn("des Windläufers", "des Windläufers"), D, "kraft", U(10), {})] == [0.03]
    autumn = _worn("des Herbstwinds", "des Herbstwinds")
    assert [p for _, p in hero.gear_effects(autumn, D, "kraft", U(10), {})] == [0.05]
    assert hero.gear_effects(autumn, date(2026, 12, 7), "kraft", U(10), {}) == []


def test_four_piece_daily_bonus_and_season_gold():
    def mods(*sets):
        return hero.Mods(gear_hist=[{"day": D, "slot": s, "item": it} for s, it in _worn(*sets).items()])
    assert mods(*["des Vormittags"] * 4).daily_bonus(D) == 25
    assert mods(*["des Vormittags"] * 3).daily_bonus(D) == 0
    assert mods(*["der Nacht"] * 4).daily_bonus(D) == 0
    frost = mods(*["des Frostpfads"] * 4)
    assert frost.gold_factor(date(2027, 1, 5)) == 1.5 and frost.gold_factor(D) == 1.0
    assert mods(*["des Herbstwinds"] * 4).gold_factor(D) == 1.25


def test_tooltip_texts():
    assert "6 und 8 Uhr" in hero.affix_text({"set": "des Morgengrauens"})
    assert "keine Wirkung" in hero.affix_text({"set": "der Nacht"})
    assert "Zone 1" in hero.affix_text({"set": "der leichten Kurbel"})
    assert hero.affix_text({"set": "des Windläufers"}) is None
    assert [b["pieces"] for b in hero.set_bonus_text("des Frostpfads")] == [2, 4]
    assert hero.set_bonus_text(None) == []
