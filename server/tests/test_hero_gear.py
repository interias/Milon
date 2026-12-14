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


def test_easter_and_festival_windows():
    from app import hero_festivals as hf
    assert hf.easter(2026) == date(2026, 4, 5) and hf.easter(2027) == date(2027, 3, 28) and hf.easter(2019) == date(2019, 4, 21)
    assert hf.window("ostern", 2026) == (date(2026, 3, 27), date(2026, 4, 13))
    assert hf.active(date(2027, 1, 3))["key"] == "weihnachten" and hf.active(date(2027, 1, 3))["year"] == 2026
    assert hf.active(date(2026, 10, 31))["key"] == "herbstfest"
    assert hf.active(date(2026, 7, 10)) is None
    assert hf.season(date(2027, 2, 1)) == {"key": "winter", "name": "Winter", "year": 2026}


def _seeded(hero_db, monkeypatch):
    monkeypatch.setattr(hero, "local_today", lambda: TODAY)
    with Session(hero_db) as session:
        session.add(hero.HeroState(key="start", value="2026-10-01"))
        for day in range(1, 15):
            add_run(session, datetime(2026, 10, day, 7), km=5 + day % 4)
        session.commit()
    return hero.overview(TODAY)["inventory"]


def test_outfits_save_wear_skip_missing_and_api(hero_db, monkeypatch):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from app.api import hero as hero_api
    items = _seeded(hero_db, monkeypatch)
    by_slot = {}
    for it in items:
        by_slot.setdefault(it["slot"], []).append(it)
    two = [v for v in by_slot.values() if len(v) >= 2]
    a, b = two[0][0], two[0][1]
    other = next(v[0] for v in by_slot.values() if v[0]["slot"] != a["slot"])
    app = FastAPI()
    app.include_router(hero_api.router)
    client = TestClient(app)
    assert client.post("/hero/outfit", json={"name": "Leer"}).status_code == 422  # nichts angelegt
    hero.equip(a["id"], TODAY)
    hero.equip(other["id"], TODAY)
    r = client.post("/hero/outfit", json={"name": "Herbst", "season": "herbst"})
    assert r.status_code == 200
    oid = r.json()["outfit"]["id"]
    assert client.post("/hero/outfit", json={"name": "X", "season": "mond"}).status_code == 422
    hero.equip(b["id"], TODAY)
    with Session(hero_db) as session:  # anderes Teil verkauft → wird beim Anziehen übersprungen
        hero.unequip(other["slot"])
        session.add(hero.HeroItemMod(item_id=other["id"], sold=True))
        session.commit()
    worn = client.post(f"/hero/outfit/{oid}/wear").json()
    assert worn == {"equipped": {a["slot"]: a["id"]}, "missing": [other["slot"]]}
    assert hero._equipment()[a["slot"]] == a["id"]
    assert client.put(f"/hero/outfit/{oid}", json={"name": "Neu"}).json()["outfit"]["season"] == "herbst"
    assert client.put(f"/hero/outfit/{oid}", json={"set_season": True}).json()["outfit"]["season"] is None
    assert client.post("/hero/outfit/999/wear").status_code == 404
    assert client.delete(f"/hero/outfit/{oid}").status_code == 200 and hero.outfits() == []


def test_outfit_suggestion_for_running_season():
    inv = [{"id": "x1", "slot": "kopf", "ilvl": 200, "set": "des Herbstwinds"},
           {"id": "x2", "slot": "brust", "ilvl": 210, "set": "des Herbstwinds"},
           {"id": "x3", "slot": "brust", "ilvl": 220, "set": "des Herbstwinds"}]
    s = hero.outfit_suggestion(date(2026, 10, 1), [], inv)
    assert s["key"] == "herbst" and s["window"] == "herbst:2026" and sorted(s["items"]) == ["x1", "x3"]
    outfit = {"id": 3, "name": "Halloween", "slots": {"kopf": "x1"}, "season": "herbstfest"}
    s = hero.outfit_suggestion(date(2026, 10, 30), [outfit], inv)
    assert s["outfit_id"] == 3 and s["window"] == "herbstfest:2026"
    worn = [{**it, "equipped": it["id"] == "x1"} for it in inv]
    assert hero.outfit_suggestion(date(2026, 10, 30), [outfit], worn)["key"] == "herbst"  # Fest-Set schon an
    assert hero.outfit_suggestion(date(2026, 7, 1), [], inv) is None


def test_festival_vintage_pieces_on_1st_3rd_5th_7th_unit():
    runs = _runs(8, date(2026, 12, 20))  # 20.–27.12. = Winterhauch 2026
    mods = hero.Mods(gear_hist=[{"day": date(2026, 12, 1), "slot": "ring", "item": {**_item(9, "ring"), "ilvl": 300}}])
    loot = hero.festival_loot(runs, None, EMPTY_WO, date(2026, 10, 1), date(2026, 12, 27), mods, [])
    assert [(it["id"], it["date"]) for it in loot] == [
        ("season:weihnachten:2026:kopf", "2026-12-20"), ("season:weihnachten:2026:schultern", "2026-12-22"),
        ("season:weihnachten:2026:brust", "2026-12-24"), ("season:weihnachten:2026:fuesse", "2026-12-26")]
    assert all(it["ilvl"] == 310 and it["rarity"] == "lila" and "Jahrgang 2026" in it["name"] for it in loot)
    assert hero.set_kind(loot[0]["set"]) == "fest"
    assert hero.festival_loot(runs, None, EMPTY_WO, date(2026, 12, 25), date(2026, 12, 27), mods, [])[0]["date"] == "2026-12-25"


def test_festival_bonus_outside_cap_gold_and_tokens():
    fest = [{"day": date(2026, 12, 20), "slot": s, "item": {**_item(i, s, "des Winterhauchs"), "festival": "weihnachten"}}
            for i, s in enumerate(["kopf", "brust"])]
    mods = hero.Mods(gear_hist=fest)
    assert mods.fest_bonus(date(2026, 12, 22)) and not mods.fest_bonus(date(2027, 1, 10))
    assert mods.gold_factor(date(2026, 12, 22)) == 1.25
    assert mods.gear_pct(date(2026, 12, 22), "lauf", U(7, 1), {}) == 0  # keine EP, kein Deckel-Anteil
    from app import hero_events
    runs = _runs(2, date(2026, 12, 21))
    ev = hero_events.season_event(date(2026, 12, 1), {"runs": runs, "fest_bonus": mods.fest_bonus}, date(2026, 12, 31))
    assert ev["tokens"] == 4
    assert hero.set_bonus_text("des Winterhauchs")[0]["pieces"] == 2
    assert "%" in hero.set_bonus_text("des Herbstwinds")[0]["text"] and " %" in hero.set_bonus_text("des Herbstwinds")[0]["text"]


def test_archive_trophy_hall_and_no_sale_of_memories(hero_db, monkeypatch):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from app.api import hero as hero_api
    _seeded(hero_db, monkeypatch)
    o = hero.overview(TODAY)
    keep = [it for it in o["inventory"] if it["archivable"]]
    plain = [it for it in o["inventory"] if not it["archivable"]]
    assert keep and plain
    app = FastAPI()
    app.include_router(hero_api.router)
    client = TestClient(app)
    epic = keep[0]
    assert epic["price"] is None and epic["dust"] is None
    assert client.post("/hero/sell", json={"item_id": epic["id"]}).status_code == 409
    assert client.post("/hero/disenchant", json={"item_id": epic["id"]}).status_code == 409
    assert client.post("/hero/archive", json={"item_id": plain[0]["id"]}).status_code == 409
    hero.equip(epic["id"], TODAY)
    assert client.post("/hero/archive", json={"item_id": epic["id"]}).status_code == 409  # angelegt
    hero.unequip(epic["slot"])
    assert client.post("/hero/archive", json={"item_id": epic["id"]}).status_code == 200
    o2 = hero.overview(TODAY)
    assert epic["id"] not in {it["id"] for it in o2["inventory"]}
    assert [it["id"] for it in o2["archive"]] == [epic["id"]] and o2["hall"]["archived"] == 1
    assert o2["hall"]["points"] == o["hall"]["points"]  # Archiviertes zählt weiter
    assert client.post("/hero/equip", json={"item_id": epic["id"]}).status_code == 404
    assert client.post("/hero/unarchive", json={"item_id": epic["id"]}).status_code == 200
    assert epic["id"] in {it["id"] for it in hero.overview(TODAY)["inventory"]}
    assert client.post("/hero/unarchive", json={"item_id": epic["id"]}).status_code == 404


def test_hall_points_once_per_reason_and_levels():
    inv = [{"id": "a", "rarity": "lila", "reason": "neue Bestzeit über 5 km", "date": "2026-10-01"},
           {"id": "b", "rarity": "orange", "reason": "neue Bestzeit über 5 km", "date": "2026-10-02"},
           {"id": "c", "rarity": "rot", "reason": "Marathon", "date": "2026-10-03", "source": "beute"},
           {"id": "d", "rarity": "rot", "reason": "Ultra", "date": "2026-10-04", "source": "gipfel"},
           {"id": "e", "rarity": "rot", "reason": "Everest", "date": "2026-10-05", "festival": "ostern"}]
    hall = hero.trophy_hall(inv, [])
    assert hall["points"] == 15 + 40 * 3 and hall["level"] == 1 and hall["gold_pct"] == 1 and hall["bag_slots"] == 1
    assert {c["key"] for c in hall["cases"]} == {"bestzeit", "sonst", "gipfel", "saison"}


def test_anniversary_glow_capped_and_log():
    it = {"date": "2023-12-14"}
    assert hero.glanz_years(it, date(2026, 12, 14)) == 3 and hero.glanz_years(it, date(2030, 1, 1)) == 3
    assert hero.glanz_years({"date": "2025-12-15"}, date(2026, 12, 14)) == 0
    assert hero._anniversary({"date": "2025-12-14"}, date(2026, 12, 14))
