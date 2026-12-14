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
