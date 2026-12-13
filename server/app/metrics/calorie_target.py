"""Tagesziel Kalorien + Protein aus Verbrauchsmodell und Gewichtsphase.

Ziel-Zufuhr I aus der Bilanz des Verbrauchsmodells: Gewichtsänderung = (0,9·I − Grundverbrauch − Bewegung) / 7.700.
Für ein Tempo r (% Körpergewicht/Woche, negativ = Abnahme) gilt also
    I = (Grundverbrauch + Bewegung + r/100 · Gewicht · 7.700 / 7) / 0,9.
Erhalt = dieselbe Rechnung mit r = 0. Bewegung = bisher heute, mindestens das 14-Tage-Mittel — das Ziel
wächst also an Tagen mit viel Training. Dynamisch wird es über das Modell selbst: nimmt das Gewicht
langsamer ab als die Bilanz erwartet, senkt der Kalman-Filter den Grundverbrauch und damit das Ziel.
Ziel-Tempo = Mitte des Korridors der aktuellen Phase (Cut Standard: 0,75 %/Woche).
Ein festes Ziel (`CALORIE_TARGET_KCAL` > 0) ersetzt die Rechnung; das Tempo wird dann daraus zurückgerechnet."""
from __future__ import annotations

from datetime import date, datetime
from zoneinfo import ZoneInfo

import pandas as pd

from ..config import settings
from . import body, composition, cut, expenditure, nutrition, weight_phase

MEALS = (("breakfast", "Frühstück"), ("lunch", "Mittag"), ("dinner", "Abend"), ("snack", "Snack"))


def intake_for(rate_pct: float, base: float, active: float, weight: float) -> float:
    """Zufuhr (kcal), bei der das Modell das Tempo `rate_pct` (%/Woche) erwartet."""
    change = rate_pct / 100 * weight * expenditure.RHO / 7
    return (base + active + change) / (1 - expenditure.TEF)


def rate_for(intake: float, base: float, active: float, weight: float) -> float:
    """Umkehrung von `intake_for`: Tempo (%/Woche), das das Modell bei `intake` kcal erwartet."""
    return (intake * (1 - expenditure.TEF) - base - active) / (weight * expenditure.RHO / 7) * 100


def _r10(x: float) -> int:
    return int(round(x / 10) * 10)


def _meals_today() -> list[dict]:
    df = nutrition._entries(2)
    day = nutrition.today()["date"]
    df = df[df["day"] == pd.Timestamp(day)]
    out = []
    for key, label in MEALS:
        part = df[df["meal"] == key]
        if key == "snack" and part.empty:
            continue
        out.append({"meal": key, "label": label, "kcal": round(float(part["kcal"].sum())),
                    "protein": round(float(part["protein_g"].sum())), "entries": int(len(part))})
    return out


def _goal_weight(target_pct: float = 12.0) -> dict | None:
    """Gewicht bei `target_pct` Körperfett, wenn die fettfreie Masse (Spanne aus der Taille) bleibt."""
    est = composition.estimate()
    cur = est.get("current") or {}
    if not est.get("available") or cur.get("ffm_low") is None:
        return None
    return {"bf_pct": target_pct, "bf_low": cur["bf_low"], "bf_high": cur["bf_high"], "measured": cur["date"],
            "weight_low": round(cur["ffm_low"] / (1 - target_pct / 100), 1),
            "weight_high": round(cur["ffm_high"] / (1 - target_pct / 100), 1)}


def today(now: date | None = None) -> dict:
    t = body.adaptive_tdee()
    if t.get("tdee") is None:
        return {"available": False, "reason": t.get("reason") or "Noch kein Verbrauchsmodell."}
    now = now or datetime.now(ZoneInfo(settings.timezone)).date()
    st = weight_phase.status(now)
    phase = st.get("phase")
    lo, hi = (phase["rate_min_pct"], phase["rate_max_pct"]) if phase else (0.0, 0.0)
    goal_rate = (lo + hi) / 2
    # Geplanter Erhaltungstag im Cut: Ziel = Erhalt, Korridor vom sanften Cut-Ende bis Erhalt + Puffer.
    maintenance_day = bool(phase and phase["kind"] == "cut" and cut.is_maintenance(now))
    parts, weight = t["parts"], t["weight_trend"]
    is_today = t["today"] == now.isoformat()
    active_now = t["active_kcal_today"] if is_today else 0
    active = max(active_now or 0, t["active_avg"])
    calc = lambda r: intake_for(r, parts["base"], active, weight)  # noqa: E731
    fixed = settings.calorie_target_kcal > 0 and not maintenance_day
    if fixed:
        goal_rate = rate_for(settings.calorie_target_kcal, parts["base"], active, weight)
    target = settings.calorie_target_kcal if fixed else calc(0.0 if maintenance_day else goal_rate)
    floor = parts.get("resting")
    floored = bool(floor and target < floor)
    if floored:
        target = floor
    maintenance = calc(0.0)
    food = nutrition.today()
    eaten = food.get("kcal") or 0
    protein_goal = nutrition.protein_target()
    protein = food.get("protein") or 0
    band = (sorted((calc(hi), maintenance + cut.MAINTENANCE_SLACK)) if maintenance_day
            else sorted((calc(lo), calc(hi))))
    band = [min(band[0], target), max(band[1], target)]
    # Voraussichtlicher Verbrauch heute: Grundverbrauch + Bewegung (wie oben) + Verdauung des Gegessenen,
    # mindestens des Ziels (es wird ja meist noch gegessen). Bilanz = gegessen − Verbrauch, also „wenn nichts mehr dazukommt“.
    tef = expenditure.TEF * max(eaten, target)
    expected = parts["base"] + active + tef
    return {
        "available": True,
        "date": now.isoformat(),
        "phase": phase and {**phase, "day": (now - date.fromisoformat(phase["start"])).days + 1},
        "maintenance_day": maintenance_day,
        "goal_rate_pct": round(0.0 if maintenance_day else goal_rate, 3),
        "goal_kg_per_week": round((0.0 if maintenance_day else goal_rate) / 100 * weight, 2),
        "weight": weight,
        "maintenance": _r10(maintenance),
        "target": _r10(target),
        "target_min": _r10(band[0]),
        "target_max": _r10(band[1]),
        "deficit": _r10(maintenance - target),
        "floored": floored,
        "fixed": fixed,
        "resting": floor,
        "active": round(active),
        "active_today": round(active_now or 0),
        "active_avg": round(t["active_avg"]),
        "active_is_today": (active_now or 0) >= t["active_avg"],
        "uncertainty": t.get("tdee_sd"),
        "eaten": round(eaten),
        "remaining": _r10(target - eaten),
        "remaining_maintenance": _r10(maintenance - eaten),
        "expenditure": {"expected": _r10(expected), "base": round(parts["base"]), "active": round(active),
                        "tef": round(tef), "balance": _r10(eaten - expected),
                        "fat_g": round((eaten - expected) / expenditure.RHO * 1000)},
        "last_entry": food.get("last_entry"),
        "protein": {"target": protein_goal, "eaten": round(protein),
                    "remaining": max(0, round((protein_goal or 0) - protein)),
                    "fixed": settings.protein_target_g > 0, "meals": _meals_today()},
        "rate": st.get("rate"), "rate_label": st.get("label"), "rate_verdict": st.get("verdict"),
        "rate_certain": st.get("certain"),
        "goal_weight": _goal_weight(),
    }
