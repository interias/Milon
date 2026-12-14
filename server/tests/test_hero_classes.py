"""Klassen 2.0: zwei Achsen, Hysterese, Haltepflicht (docs/hero-classes-concept.md)."""
from datetime import date, timedelta

from app import hero_classes as hc

SUNDAY = date(2026, 12, 13)


def stats_from(weeks: list[dict], end: date = SUNDAY) -> dict[date, dict]:
    """Je Woche (älteste zuerst, letzte endet am `end`) gleichmäßig verteilte Werte über 7 Tage."""
    out = {}
    first = end - timedelta(days=7 * len(weeks) - 1)
    for i, w in enumerate(weeks):
        for j in range(7):
            d = first + timedelta(days=7 * i + j)
            out[d] = {"laufen": w.get("laufen", 0) / 7, "rad": w.get("rad", 0) / 7, "kraft": w.get("kraft", 0) / 7,
                      "alltag": w.get("alltag", 0) / 7, "sessions": w.get("sessions", 10) / 7,
                      "end_min": w.get("end_min", 0) / 7, "hard_min": w.get("hard_min", 0) / 7,
                      "sets": w.get("sets", 0) / 7, "hard_sets": w.get("hard_sets", 0) / 7, "kraft_sessions": 0}
    return out


def week(x: float, total=700.0, **kw) -> dict:
    end = total * x
    return {"laufen": end, "kraft": total - end, "end_min": 150, "sets": 40, **kw}


def test_axes_reproduce_the_concept_numbers():
    # Lauf 3.394, Rad 1.777, Kraft 2.868 EP; 2,6 % harte Minuten; 64 % Sätze RPE ≥ 9,5
    w = {"laufen": 3394, "rad": 1777, "kraft": 2868, "alltag": 2500, "sessions": 60,
         "end_min": 2262, "hard_min": 2262 * 0.026, "sets": 600, "hard_sets": 384}
    a = hc.axes(w)
    assert round(a["x"], 3) == 0.643
    assert abs(a["y"] - 0.28) < 0.01
    assert hc.raw_class(w) == "druide"            # roh: Hybrid · Grundlage
    assert hc.candidate(w, "jaeger") == "jaeger"  # im Band bleibt der Jäger
    assert hc.candidate(w, "paladin") == "druide"
    assert hc.shaman_ok(a["parts"], False)       # 42 / 22 / 36 %


def test_reference_values_give_half_intensity():
    w = {"laufen": 500, "rad": 0, "kraft": 500, "alltag": 0, "sessions": 10,
         "end_min": 100, "hard_min": 20, "sets": 100, "hard_sets": 50}
    assert abs(hc.axes(w)["y"] - 0.5) < 1e-9


def test_hysteresis_keeps_the_hunter_in_the_band_but_not_below():
    base = {"laufen": 0, "rad": 0, "kraft": 0, "alltag": 0, "sessions": 20, "end_min": 100, "hard_min": 0,
            "sets": 50, "hard_sets": 0}
    def w(x):
        return {**base, "laufen": 1000 * x, "kraft": 1000 * (1 - x)}
    assert hc.candidate(w(0.67), None) == "jaeger"      # ohne Vorgeschichte: Grenze 0,65
    assert hc.candidate(w(0.67), "druide") == "druide"  # Einstieg in Jäger erst ab 0,68
    assert hc.candidate(w(0.68), "druide") == "jaeger"
    assert hc.candidate(w(0.62), "jaeger") == "jaeger"  # raus erst unter 0,62
    assert hc.candidate(w(0.619), "jaeger") == "druide"
    assert hc.candidate(w(0.38), "krieger") == "krieger"
    assert hc.candidate(w(0.381), "krieger") == "druide"
    assert hc.candidate(w(0.33), "druide") == "druide"
    assert hc.candidate(w(0.32), "druide") == "krieger"


def test_intensity_band_around_045():
    def w(k):  # reine Kraft (x = 0) → y = k
        return {"laufen": 0, "rad": 0, "kraft": 1000, "alltag": 0, "sessions": 20, "end_min": 0, "hard_min": 0,
                "sets": 100, "hard_sets": 100 * k}
    assert hc.candidate(w(0.46), None) == "todesritter"
    assert hc.candidate(w(0.46), "krieger") == "krieger"      # Einstieg erst ab 0,50
    assert hc.candidate(w(0.50), "krieger") == "todesritter"
    assert hc.candidate(w(0.40), "todesritter") == "todesritter"
    assert hc.candidate(w(0.399), "todesritter") == "krieger"


def test_slip_from_666_to_643_keeps_the_hunter():
    # Die Woche, in der der Anteil von 66,6 auf 64,3 % fällt, kippt nicht mehr in eine andere Klasse.
    weeks = [week(0.70)] * 13 + [week(0.55)] * 4
    rep = hc.replay(stats_from(weeks), SUNDAY)
    assert rep[-1]["x"] < 0.68 and rep[-1]["x"] > 0.62
    assert rep[-1]["class"] == "jaeger"


def test_new_cell_must_hold_two_weeks():
    weeks = [week(0.70)] * 13 + [week(0.0)] * 3
    stats = stats_from(weeks)
    rep = hc.replay(stats, SUNDAY)
    by = {p["date"]: p for p in rep}
    changed = [p for p in rep if p["class"] != "jaeger"]
    first_cand = next(p for p in rep if p["candidate"] != "jaeger")
    assert by[first_cand["date"]]["class"] == "jaeger" and first_cand["pending"] == first_cand["candidate"]
    assert changed and changed[0]["date"] == first_cand["date"] + timedelta(days=7)


def test_monk_entry_and_sticky_exit():
    few = {"laufen": 100, "kraft": 0, "sessions": 0.5, "end_min": 30, "sets": 0}
    rep = hc.replay(stats_from([few] * 6), SUNDAY)
    assert rep[-1]["class"] == "moench"
    w = {"laufen": 1000, "rad": 0, "kraft": 0, "alltag": 0, "sessions": 7, "end_min": 300, "hard_min": 0, "sets": 0, "hard_sets": 0}
    assert hc.candidate(w, None) == "jaeger"       # 7 Einheiten reichen zum Bleiben draußen …
    assert hc.candidate(w, "moench") == "moench"   # … aber nicht zum Verlassen (mind. 8)
    w8 = {**w, "sessions": 8, "alltag": 950}
    assert hc.candidate(w8, "moench") == "moench"  # Training < 1,1 × Alltag
    assert hc.candidate({**w8, "alltag": 900}, "moench") == "jaeger"


def test_shaman_band():
    parts = {"laufen": 0.42, "rad": 0.19, "kraft": 0.39}
    assert not hc.shaman_ok(parts, False)
    assert hc.shaman_ok(parts, True)
    assert not hc.shaman_ok({**parts, "rad": 0.149}, True)


def test_day_stats_counts_hard_minutes_and_sets():
    import pandas as pd
    runs = pd.DataFrame([{"day": SUNDAY, "dur_min": 40.0, "zone": 1}, {"day": SUNDAY, "dur_min": 20.0, "zone": 3},
                         {"day": SUNDAY, "dur_min": 10.0, "zone": None}])
    wo = pd.DataFrame([{"day": SUNDAY, "sets": 20, "hard_sets": 12}])
    s = hc.day_stats({SUNDAY: {"laufen": 100.0, "kraft": 120.0, "alltag": 0.0}}, runs, None, wo)[SUNDAY]
    assert (s["end_min"], s["hard_min"], s["sets"], s["hard_sets"], s["sessions"]) == (70.0, 20.0, 20.0, 12.0, 4)


# --- Paket 3: Wahl, Bonus, Umskillen --------------------------------------------------------
from types import SimpleNamespace as NS  # noqa: E402

import pandas as pd  # noqa: E402
import pytest  # noqa: E402

from app import hero  # noqa: E402

BOTH = {"lauf": True, "kraft": True}


def test_bonus_only_on_matching_sessions():
    easy, hard = NS(zone=1), NS(zone=3)
    lift = NS(sets=20, hard_sets=5)
    assert hc.bonus_pct("jaeger", "lauf", easy, {}) == 0.10 and hc.bonus_pct("jaeger", "rad", hard, {}) == 0
    assert hc.bonus_pct("schurke", "rad", hard, {}) == 0.10 and hc.bonus_pct("schurke", "lauf", NS(zone=None), {}) == 0
    assert hc.bonus_pct("krieger", "kraft", lift, {}) == pytest.approx(0.075)   # 15 von 20 Sätzen RPE ≤ 9
    assert hc.bonus_pct("todesritter", "kraft", lift, {}) == pytest.approx(0.025)
    assert hc.bonus_pct("druide", "lauf", easy, {"lauf": True}) == 0              # nur in Doppelwochen
    assert hc.bonus_pct("druide", "lauf", easy, BOTH) == 0.06
    assert hc.bonus_pct("paladin", "lauf", hard, BOTH) == 0.06 and hc.bonus_pct("paladin", "lauf", easy, BOTH) == 0
    assert hc.bonus_pct("schamane", "kraft", lift, BOTH) == 0
    assert hc.bonus_pct("schamane", "kraft", lift, {**BOTH, "rad": True}) == 0.06
    assert hc.bonus_pct("moench", "alltag", None, {}) == 0.10 and hc.bonus_pct(None, "lauf", easy, {}) == 0


def test_role_cap_keeps_class_plus_focus_at_15():
    assert hc.role_pct(0.10, 0.10) == pytest.approx(0.05)
    assert hc.role_pct(0.06, 0.0) == 0.06
    assert hc.role_pct(0.10, 0.20) == 0


def test_respec_first_free_reue_cooldown_and_prices():
    d0 = date(2026, 12, 14)
    h = hc.change([], "jaeger", d0, "jaeger", False, 0)
    assert h == [{"from": "2026-12-14", "value": "jaeger", "gold": 0, "anchor": "2026-12-14"}]
    h = hc.change(h, "druide", d0 + timedelta(days=6), "jaeger", False, 0)    # Reue: gratis
    assert h[-1]["gold"] == 0 and h[-1]["anchor"] == "2026-12-14"
    with pytest.raises(hc.ChoiceBlocked):                                       # nach Reue: Abklingzeit ab letztem Wechsel
        hc.change(h, "jaeger", d0 + timedelta(days=10), "jaeger", False, 10**9)
    q = hc.quote(h, d0 + timedelta(days=6 + 28))
    assert not q["blocked"] and q["gold"] == 10
    with pytest.raises(hc.ChoiceBlocked):
        hc.change(h, "jaeger", d0 + timedelta(days=34), "jaeger", False, 9 * hc.COPPER_PER_GOLD)
    h = hc.change(h, "jaeger", d0 + timedelta(days=34), "jaeger", False, 10 * hc.COPPER_PER_GOLD)
    assert h[-1]["gold"] == 10 * hc.COPPER_PER_GOLD and hc.spent_copper(h) == 10 * hc.COPPER_PER_GOLD
    assert hc.quote(h, d0 + timedelta(days=34 + 28))["gold"] == 20
    assert hc.quote(h, d0 + timedelta(days=34 + 90))["gold"] == 10           # 90 T ohne Wechsel: eine Stufe tiefer
    h2 = hc.change(h, None, d0 + timedelta(days=34 + 28), "jaeger", False, 0)  # Natur folgen: gratis, setzt Abklingzeit
    assert h2[-1]["gold"] == 0 and hc.active(h2, d0 + timedelta(days=70)) is None


def test_special_classes_need_their_condition():
    d0 = date(2026, 12, 14)
    with pytest.raises(hc.ChoiceBlocked):
        hc.change([], "schamane", d0, "jaeger", False, 0)
    assert hc.change([], "schamane", d0, "jaeger", True, 0)[-1]["value"] == "schamane"
    with pytest.raises(hc.ChoiceBlocked):
        hc.change([], "moench", d0, "jaeger", False, 0)
    with pytest.raises(KeyError):
        hc.change([], "magier", d0, "jaeger", False, 0)


def _runs(days):
    df = pd.DataFrame([{"external_id": f"r{i}", "started_at": pd.Timestamp(d) + pd.Timedelta(hours=7),
                        "distance_km": 6.0, "dur_min": 40.0, "zone": 1} for i, d in enumerate(days)])
    df["day"] = df["started_at"].dt.date
    df["key"] = df["external_id"]
    return df


def test_chosen_class_pays_only_from_its_date():
    days = [date(2026, 12, 1) + timedelta(days=2 * i) for i in range(7)]
    runs = _runs(days)
    empty = pd.DataFrame(columns=["id", "started_at", "sets", "day"])
    end = date(2026, 12, 14)
    plain = hero.ledger(runs, empty, {}, {}, set(), [], end)
    mods = hero.Mods(class_hist=[{"from": "2026-12-09", "value": "jaeger", "gold": 0, "anchor": "2026-12-09"}])
    chosen = hero.ledger(runs, empty, {}, {}, set(), [], end, mods)
    before = lambda b: sum(e["xp"] + e["bonus"] for e in b["entries"] if e["date"] < date(2026, 12, 9))  # noqa: E731
    assert before(plain) == before(chosen)                       # Vergangenheit bleibt
    assert chosen["totals"]["klasse"] == pytest.approx(0.10 * sum(  # 3 Läufe ab 09.12. (09., 11., 13.)
        e["xp"] for e in plain["entries"] if e["date"] >= date(2026, 12, 9)))
    # Fokus (Ausdauer, +10 %) + Klasse (+10 %) → zusammen höchstens +15 %
    both = hero.ledger(runs, empty, {}, {}, set(), [], end, hero.Mods(
        spec_hist=[{"from": "2026-12-01", "value": "ausdauer"}], class_hist=mods.class_hist))
    assert both["totals"]["klasse"] == pytest.approx(0.05 * sum(
        e["xp"] for e in plain["entries"] if e["date"] >= date(2026, 12, 9)))


# --- Paket 4: Klassenaufträge ---------------------------------------------------------------
from app import hero_quests  # noqa: E402

WEEK = date(2026, 12, 21)


def _data(runs=(), rides=(), workouts=(), steps=None):
    def frame(rows, cols):
        df = pd.DataFrame(list(rows), columns=cols)
        return df
    r = frame(runs, ["day", "dur_min", "zone", "distance_km"])
    r["started_at"] = pd.to_datetime(r["day"]) if len(r) else pd.Series(dtype="datetime64[ns]")
    return {"runs": r, "indoor": frame(rides, ["day", "dur_min", "zone"]),
            "workouts": frame(workouts, ["day", "sets", "hard_sets", "mid_sets"]), "steps": steps or {},
            "sick": set(), "protein": {}, "protein_target": None, "sleep": {}}


def test_class_quest_only_from_introduction_and_seeded_per_class():
    assert hero_quests.class_quest(WEEK - timedelta(days=7), "jaeger") is None
    assert hero_quests.class_quest(WEEK, None) is None
    q = hero_quests.class_quest(WEEK, "jaeger")
    assert q in hero_quests.CLASS_POT["jaeger"] and q == hero_quests.class_quest(WEEK, "jaeger")
    assert all(hero_quests.CLASS_POT[c] for c in ("jaeger", "schurke", "krieger", "todesritter", "druide", "paladin", "schamane", "moench"))


def test_class_quest_progress_and_completion():
    d = _data(runs=[(WEEK, 45.0, 1, 7.0), (WEEK + timedelta(days=2), 20.0, 3, 4.0)],
              rides=[(WEEK + timedelta(days=1), 60.0, 0)],
              workouts=[(WEEK + timedelta(days=3), 20, 12, 6)])
    end = WEEK + timedelta(days=6)
    assert hero_quests.class_progress("jaeger_locker", WEEK, end, d) == 2
    assert hero_quests.class_progress("jaeger_grund", WEEK, end, d) == 105
    assert hero_quests.class_progress("schurke_tempo", WEEK, end, d) == 20
    assert hero_quests.class_progress("todesritter_versagen", WEEK, end, d) == 12
    assert hero_quests.class_progress("krieger_saetze", WEEK, end, d) == 6
    assert hero_quests.class_progress("schamane_mix", WEEK, end, d) == 3
    assert hero_quests.class_progress("druide_mix", WEEK, WEEK + timedelta(days=2), d) == 1  # noch kein Kraft
    wk = hero_quests.week_quests(WEEK, None, None, d, end, "schamane")
    cq = [q for q in wk["quests"] if q["category"] == "klasse"]
    assert len(wk["quests"]) == 4 and cq[0]["id"] == "schamane_mix" and cq[0]["done_on"] == "2026-12-24"
    assert len(hero_quests.week_quests(WEEK, None, None, d, end, None)["quests"]) == 3


# --- Paket 5: Specs je Familie --------------------------------------------------------------
def test_spec_labels_are_neutral_and_grouped_by_family():
    class_names = {v["label"] for v in hc.CLASSES.values()}
    assert not any(n in sp["label"] for sp in hero.SPECS.values() for n in class_names)
    assert hero.spec_families("jaeger") == {"ausdauer"} and hero.spec_families("todesritter") == {"kraft"}
    assert hero.spec_families("druide") == {"ausdauer", "kraft"} and hero.spec_families("schamane") == {"ausdauer", "kraft"}


def test_strength_specs_follow_lower_body_share():
    assert hero.workout_focus(NS(sets=20, lower_sets=2)) == "ober"
    assert hero.workout_focus(NS(sets=20, lower_sets=12)) == "unter"
    assert hero.workout_focus(NS(sets=20, lower_sets=8)) == "ganz"
    assert hero.workout_focus(NS(sets=20, lower_sets=0, source="egym")) is None
    assert hero.matches_spec("unter", NS(sets=10, lower_sets=8, zone=None), 1, "kraft")
    assert not hero.matches_spec("ausdauer", NS(sets=10, lower_sets=8, zone=1), 1, "kraft")
    assert hero.matches_spec("rad", NS(zone=3), 1, "rad") and not hero.matches_spec("rad", NS(zone=3), 1, "lauf")


def test_strength_focus_pays_from_its_date():
    wo = pd.DataFrame([{"id": i, "started_at": pd.Timestamp("2026-12-07") + pd.Timedelta(days=2 * i, hours=18),
                        "sets": 20, "hard_sets": 0, "lower_sets": 2} for i in range(4)])
    wo["day"] = wo["started_at"].dt.date
    empty = pd.DataFrame(columns=["external_id", "started_at", "day", "distance_km", "dur_min", "ef", "zone", "key"])
    mods = hero.Mods(spec_hist=[{"from": "2026-12-11", "value": "ober"}])
    book = hero.ledger(empty, wo, {}, {}, set(), [], date(2026, 12, 14), mods)
    assert book["totals"]["fokus"] == pytest.approx(0.10 * (120 + 60))   # 11.12. voll, 13.12. = 4. Training der Woche (halb)


# --- Paket 6: Meisterschaft ----------------------------------------------------------------
def test_mastery_counts_matching_xp_per_class_and_survives_a_switch():
    runs = _runs([date(2026, 12, 1) + timedelta(days=2 * i) for i in range(7)])
    empty = pd.DataFrame(columns=["id", "started_at", "sets", "day"])
    hist = [{"from": "2026-12-01", "value": "jaeger", "gold": 0, "anchor": "2026-12-01"},
            {"from": "2026-12-09", "value": "schurke", "gold": 0, "anchor": "2026-12-01"}]
    book = hero.ledger(runs, empty, {}, {}, set(), [], date(2026, 12, 14), hero.Mods(class_hist=hist))
    base = {e["date"]: e["xp"] / 1.10 for e in book["entries"] if e["date"] < date(2026, 12, 9)}
    assert book["mastery"]["jaeger"] == pytest.approx(sum(base.values()))   # alle Läufe Zone 1 → voll
    assert book["mastery"].get("schurke", 0) == 0                          # Zone-1-Läufe passen nicht zum Schurken
    v = hc.mastery_view({"jaeger": 9500.0}, "jaeger")
    cur = v["current"]
    assert (cur["rank"], cur["next"]) == (3, 14000) and not v["frame"]
    assert [r["earned"] for r in cur["rewards"]] == [True, False, False]
    assert hc.mastery_rank(65000)["rank"] == 10 and hc.mastery_rank(0)["rank"] == 0


def test_mastery_title_unlocks_at_rank_three():
    from app import hero_social
    t = {x["key"]: x for x in hero_social.titles({"mastery_jaeger": 3}, None)}
    assert t["meister_jaeger"]["earned"] and t["meister_jaeger"]["name"] == "Meisterjäger"
    assert not t["meister_druide"]["earned"]


# --- Paket 7: Hinweis bei Abweichung, Coach ----------------------------------------------------
def test_gorm_hints_after_three_weeks_of_low_fit_but_never_earlier():
    today = date(2026, 12, 30)  # Mittwoch; volle Wochen bis So 27.12.
    runs = _runs([date(2026, 11, 30) + timedelta(days=2 * i) for i in range(14)])   # alles Zone 1
    data = {"runs": runs, "indoor": pd.DataFrame(columns=["day", "dur_min", "zone"]),
            "workouts": pd.DataFrame(columns=["id", "started_at", "sets", "day"]),
            "class_hist": [{"from": "2026-12-01", "value": "schurke", "gold": 0, "anchor": "2026-12-01"}]}
    c = hero.class_divergence(data, "jaeger", today)
    assert c and c["share"] == 0 and c["affinity_label"] == "Jäger"
    quote = hero.hero_events.trainer_quote({"class_label": "Schurke", "class_divergence": c}, today)
    assert "Klassenauftrag" in quote and "Jäger" in quote and "Malus" in quote
    data["class_hist"] = [{"from": "2026-12-10", "value": "schurke", "gold": 0, "anchor": "2026-12-10"}]
    assert hero.class_divergence(data, "jaeger", today) is None        # erst 2 volle Wochen gewählt
    data["class_hist"] = [{"from": "2026-12-01", "value": "jaeger", "gold": 0, "anchor": "2026-12-01"}]
    assert hero.class_divergence(data, "jaeger", today) is None        # passt
