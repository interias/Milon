"""Heldenreise: Haltbarkeit angelegter Gegenstände (0–100) und Reparatur.

Nichts davon wird gespeichert außer den Reparaturen (hero_repairs): Die Haltbarkeit entsteht bei jedem
Aufruf neu aus der Anlege-Historie (wer war an welchem Tag angelegt) und den echten Einheiten
(Läufe, Fahrten, Krafttrainings). Verschleiß zählt erst ab DURABILITY_FROM — so bleiben alle EP und
Gold von vorher, wie sie waren. Ein kaputtes Teil (0) verliert nur seine Wirkung (Affix, Set-Beitrag);
Messwerte, Grund-EP und Beute bleiben unberührt.
"""
from __future__ import annotations

import bisect
import math
from datetime import date, datetime

import pandas as pd

DURABILITY_FROM = date(2026, 12, 14)
FULL = 100.0
WEAR_ENDURANCE_BASE = 1.0      # je Lauf/Fahrt …
WEAR_ENDURANCE_PER_MIN = 1 / 30  # … plus 1 Punkt je 30 Minuten
WEAR_WORKOUT = 2.0             # je Krafttraining (auch eGym)
DAMAGED_BELOW = 25             # unter 25 % „beschädigt“ (gelb), 0 = „kaputt“ (rot, ohne Wirkung)
REPAIR_SHARE = 0.15            # volle Reparatur = 15 % des Händlerpreises (Seltenheit × Stufe)


def wear(kind: str, minutes: float | None) -> float:
    """Verschleiß einer Einheit an jedem angelegten Teil (Punkte von 100)."""
    if kind == "kraft":
        return WEAR_WORKOUT
    return WEAR_ENDURANCE_BASE + max(0.0, float(minutes or 0.0)) * WEAR_ENDURANCE_PER_MIN


def units(runs: pd.DataFrame, rides: pd.DataFrame | None, workouts: pd.DataFrame, since: date | None = None) -> list[dict]:
    """Einheiten ab since (Standard DURABILITY_FROM), chronologisch: {at, day, key (kind, ref), wear}."""
    since = since or DURABILITY_FROM
    out = []
    for kind, df, ref in (("lauf", runs, "key"), ("rad", rides, "key"), ("kraft", workouts, "id")):
        if df is None or df.empty:
            continue
        for r in df.itertuples():
            if r.day < since:
                continue
            at = pd.Timestamp(r.started_at).to_pydatetime().replace(tzinfo=None)
            out.append({"at": at, "day": r.day, "key": (kind, str(getattr(r, ref))),
                        "wear": wear(kind, getattr(r, "dur_min", None))})
    return sorted(out, key=lambda u: u["at"])


def state(label_pct: int) -> str:
    return "broken" if label_pct <= 0 else "damaged" if label_pct < DAMAGED_BELOW else "ok"


def shown(value: float) -> int:
    """Anzeige 0–100: aufgerundet, damit „0“ wirklich kaputt heißt."""
    return int(min(FULL, math.ceil(max(0.0, value) - 1e-9)))


class Timeline:
    """Haltbarkeit aller Gegenstände über die Zeit (Units und Reparaturen der Reihe nach).

    gear(day) -> {slot: Abbild mit id} = am Tag angelegt (Stand am Tagesende, wie die Ausrüstungs-Wirkung).
    repairs: [{at, item_id}] — setzt das Teil auf 100.
    """

    def __init__(self, gear, unit_list: list[dict], repairs: list[dict]):
        self.now: dict[str, float] = {}
        self.broken_before: dict[tuple, frozenset] = {}  # Einheit → vor ihr schon kaputte Teile
        self._days: list[date] = []
        self._day_broken: list[frozenset] = []
        events = [(u["at"], 1, u) for u in unit_list] + [(r["at"], 0, r) for r in repairs]
        events.sort(key=lambda e: (e[0], e[1]))
        dur = self.now
        for at, is_unit, ev in events:
            if not is_unit:
                dur[ev["item_id"]] = FULL
            else:
                ids = [it["id"] for it in gear(ev["day"]).values() if it and it.get("id")]
                self.broken_before[ev["key"]] = frozenset(i for i in ids if dur.get(i, FULL) <= 0)
                for i in ids:
                    dur[i] = max(0.0, dur.get(i, FULL) - ev["wear"])
            day = at.date()
            broken = frozenset(i for i, v in dur.items() if v <= 0)
            if self._days and self._days[-1] == day:
                self._day_broken[-1] = broken
            else:
                self._days.append(day)
                self._day_broken.append(broken)

    def broken_at_end_of(self, d: date) -> frozenset:
        i = bisect.bisect_right(self._days, d) - 1
        return self._day_broken[i] if i >= 0 else frozenset()

    def value(self, item_id: str) -> float:
        return self.now.get(item_id, FULL)


def repair_cost(item: dict, value: float, sell_price) -> int:
    """Kupfer für die Reparatur auf 100: Anteil des Fehlenden × 15 % des Händlerpreises, auf Silber gerundet."""
    missing = max(0.0, FULL - value) / FULL
    if missing <= 0:
        return 0
    full = sell_price(item) * REPAIR_SHARE
    return max(100, int(round(full * missing, -2)))
