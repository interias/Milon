"""Heldenreise: Der Speckdrache — Raid-Boss für die Dauer eines Cuts, ohne gespeicherten Zustand.

Lebensleiste = Fett vom Cut-Start bis zum Ziel (12 % Körperfett): Gewicht am Start (Modell-Trend am Vortag) minus
Gewicht bei 12 % (fettfreie Masse aus der letzten Taillenmessung bleibt). Schaden = Defizit seit Start
(Verbrauch des Tages − Zufuhr, abgeschlossene Tage) ÷ 7.700 kcal/kg — vorläufig, wie Live-Punkte der Weltkarte.
Phasen bei den Meilensteinen 16/15/14 % und das Finale bei 12 %: eine Phase fällt erst, wenn eine Taillenmessung
ab Cut-Start mit der MITTE ihrer Spanne darunter liegt (bestätigt). Erst dann gibt es EP und Beute.
"""
from __future__ import annotations

from datetime import date, timedelta

FAT_KCAL = 7700.0
GOAL_PCT = 12
# pct → (Name, EP, Beute-Seltenheit)
PHASES = [
    (16, "Der Bauchwall", 300, "lila"),
    (15, "Die oberen Schuppen", 400, "lila"),
    (14, "Panzer der Flanken", 500, "orange"),
    (12, "Der Speckdrache fällt", 1000, "rot"),
]


def _cut_phase(today: date) -> dict | None:
    from .metrics import weight_phase
    cuts = [p for p in weight_phase.phases() if p["kind"] == "cut" and p["start"] <= today.isoformat()]
    return cuts[-1] if cuts else None


def _model_rows() -> list[dict]:
    from .metrics import expenditure
    return expenditure.model()


def _composition() -> dict:
    from .metrics import composition
    return composition.estimate()


def dragon(today: date) -> dict | None:
    phase = _cut_phase(today)
    if not phase:
        return None
    start = date.fromisoformat(phase["start"])
    end = date.fromisoformat(phase["end"]) if phase.get("end") else today
    rows = {date.fromisoformat(r["date"]): r for r in _model_rows()}
    before = rows.get(start - timedelta(days=1)) or rows.get(start)
    comp = _composition()
    cur = comp.get("current") or {}
    if not before or not comp.get("available") or cur.get("ffm_mid") is None:
        return {"active": True, "available": False, "start": start.isoformat(),
                "reason": "Braucht Gewicht, Essen und eine Taillenmessung mit Gewicht."}
    ffm = cur["ffm_mid"]
    weight_start = before["weight_trend"]
    weight_goal = ffm / (1 - GOAL_PCT / 100)
    hp = max(0.1, weight_start - weight_goal)
    deficit = sum(r["expenditure_day"] - r["intake"] for d, r in rows.items()
                  if start <= d < min(today, end + timedelta(days=1)) and r.get("intake") is not None)
    damage = max(0.0, deficit / FAT_KCAL)
    series = [s for s in comp.get("series", []) if s["date"] >= start.isoformat()]
    earlier = [s for s in comp.get("series", []) if s["date"] < start.isoformat()]
    start_bf = earlier[-1]["bf_mid"] if earlier else None  # Phasen, die schon vor dem Cut unterschritten waren, entfallen
    phases = []
    for pct, name, xp, loot in PHASES:
        if start_bf is not None and pct >= start_bf and pct != GOAL_PCT:
            continue
        w = ffm / (1 - pct / 100)
        hit = next((s for s in series if s["bf_mid"] <= pct), None)
        phases.append({"pct": pct, "name": name, "xp": xp, "loot": loot, "final": pct == GOAL_PCT,
                       "at_hp": round(max(0.0, min(1.0, (w - weight_goal) / hp)), 3),
                       "defeated": hit is not None, "defeated_on": hit["date"] if hit else None})
    # Eine bestätigte Phase reißt den Drachen mindestens bis zu ihrer Linie herunter (Taille schlägt Bilanz).
    remaining = min([max(0.0, 1 - damage / hp)] + [p["at_hp"] for p in phases if p["defeated"]])
    return {"active": True, "available": True, "start": start.isoformat(), "end": phase.get("end"),
            "hp_kg": round(hp, 2), "damage_kg": round(damage, 2), "remaining": round(remaining, 3),
            "deficit_kcal": round(deficit), "weight_start": round(weight_start, 1), "weight_goal": round(weight_goal, 1),
            "last_waist": cur.get("date"), "bf_mid": cur.get("bf_mid"), "phases": phases,
            "slain": phases[-1]["defeated"]}


def events(d: dict | None) -> list[dict]:
    """Bestätigte Phasen als Ledger-Ereignisse (Tag der bestätigenden Taillenmessung)."""
    if not d or not d.get("available"):
        return []
    return [{"id": f"{d['start']}:{p['pct']}", "name": p["name"], "pct": p["pct"], "date": p["defeated_on"],
             "xp": p["xp"], "loot": p["loot"]} for p in d["phases"] if p["defeated"]]
