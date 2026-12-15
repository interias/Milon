"""Tagesziel Kalorien + Protein aus Verbrauchsmodell und Gewichtsphase.

Ziel-Zufuhr I aus der Bilanz des Verbrauchsmodells: Gewichtsänderung = (0,9·I − Grundverbrauch − Bewegung) / 7.700.
Für ein Tempo r (% Körpergewicht/Woche, negativ = Abnahme) gilt also
    I = (Grundverbrauch + Bewegung + r/100 · Gewicht · 7.700 / 7) / 0,9.
Erhalt = dieselbe Rechnung mit r = 0. Bewegung = bisher heute, mindestens das 14-Tage-Mittel — das Ziel
wächst also an Tagen mit viel Training. Dynamisch wird es über das Modell selbst: nimmt das Gewicht
langsamer ab als die Bilanz erwartet, senkt der Kalman-Filter den Grundverbrauch und damit das Ziel.
Ziel-Tempo = Mitte des Korridors der aktuellen Phase (Cut Standard: 0,75 %/Woche).
Ein festes Ziel (`CALORIE_TARGET_KCAL` > 0) ersetzt die Rechnung; das Tempo wird dann daraus zurückgerechnet.
Wochenkasse (User-Entscheid 2026-12-13): 7 × Tagesziel je Woche Mo–So; das Ziel von heute = Rest der Kasse ÷ offene
Tage, höchstens ±`WEEK_FLEX` um das Tagesziel. Zählt ist der Wochenschnitt, ein einzelner Tag darüber ist kein Problem.
Defizit-Ziel (`CALORIE_DEFICIT_KCAL` > 0, User-Entscheid 2026-12-15): Zufuhr = Verbrauch − Defizit, also
I = (Grundverbrauch + Bewegung − Defizit) / 0,9 (Verdauung von I zählt zum Verbrauch). Spielraum ±`DEFICIT_BAND`.
Mehr Bewegung hebt das Ziel; die Wochenkasse rechnet vergangene Tage mit ihrem echten Verbrauch. Hat Vorrang vor
dem festen Ziel; ein Erhaltungstag geht weiter vor."""
from __future__ import annotations

from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

import pandas as pd

from ..config import settings
from . import body, composition, cut, expenditure, nutrition, weight_phase

DEFICIT_BAND = 100  # kcal: Spielraum um das Defizit-Ziel
WEEK_FLEX = 300   # kcal: so weit darf das Tagesziel wegen der Wochenkasse vom Grundziel abweichen
MEALS = (("breakfast", "Frühstück"), ("lunch", "Mittag"), ("dinner", "Abend"), ("snack", "Snack"))


def intake_for(rate_pct: float, base: float, active: float, weight: float) -> float:
    """Zufuhr (kcal), bei der das Modell das Tempo `rate_pct` (%/Woche) erwartet."""
    change = rate_pct / 100 * weight * expenditure.RHO / 7
    return (base + active + change) / (1 - expenditure.TEF)


def intake_for_deficit(deficit: float, base: float, active: float) -> float:
    """Zufuhr (kcal), bei der Verbrauch (inkl. Verdauung dieser Zufuhr) − Zufuhr = `deficit`."""
    return (base + active - deficit) / (1 - expenditure.TEF)


def rate_for(intake: float, base: float, active: float, weight: float) -> float:
    """Umkehrung von `intake_for`: Tempo (%/Woche), das das Modell bei `intake` kcal erwartet."""
    return (intake * (1 - expenditure.TEF) - base - active) / (weight * expenditure.RHO / 7) * 100


def week_budget(now: date, base: float, maintenance: float, maint_days: set[date],
                intake: dict[date, float], since: date | None = None,
                past_base: dict[date, float] | None = None) -> dict:
    """Wochenkasse Mo–So: Budget = Tagesziel je Tag (Erhaltungstag = Erhalt). Vergangene Tage ohne Einträge zählen
    neutral mit ihrem Budget. Ziel heute = Rest ÷ offene normale Tage (heute eingeschlossen), gekappt auf ±WEEK_FLEX.
    `since` = Phasenstart: Tage davor gehören nicht zur Kasse (sonst rechnete der erste Cut-Tag die Woche davor mit).
    `past_base` = Tagesziel vergangener Tage aus ihrem echten Verbrauch (Defizit-Ziel)."""
    monday = now - timedelta(days=now.weekday())
    start = max(monday, since) if since and since <= now else monday
    days = [start + timedelta(days=i) for i in range((monday + timedelta(days=6) - start).days + 1)]
    per_day = {d: maintenance if d in maint_days else (past_base or {}).get(d, base) if d < now else base
               for d in days}
    past = [d for d in days if d < now]
    logged = [d for d in past if d in intake]
    eaten_past = sum(intake.get(d, per_day[d]) for d in past)
    budget = sum(per_day.values())
    left = [d for d in days if d >= now and d not in maint_days]
    rest = budget - eaten_past - sum(per_day[d] for d in days if d > now and d in maint_days)
    raw = rest / len(left) if left else base
    target = min(max(raw, base - WEEK_FLEX), base + WEEK_FLEX)
    return {"start": start.isoformat(), "end": days[-1].isoformat(), "budget": _r10(budget), "base": _r10(base),
            "eaten_past": _r10(eaten_past), "logged_days": len(logged),
            "avg_logged": _r10(sum(intake[d] for d in logged) / len(logged)) if logged else None,
            "over": _r10(eaten_past - sum(per_day[d] for d in past)), "rest": _r10(rest), "days_left": len(left),
            "raw_target": _r10(raw), "target": target, "clamped": abs(raw - target) >= 5, "flex": WEEK_FLEX}


def _past_deficit_targets(now: date, deficit: float) -> dict[date, float]:
    """Zufuhr, die an den vergangenen Tagen dieser Woche das Defizit-Ziel getroffen hätte (echter Verbrauch je Tag)."""
    monday = now - timedelta(days=now.weekday())
    out = {}
    for row in expenditure.model():
        d = date.fromisoformat(row["date"])
        if monday <= d < now:
            out[d] = intake_for_deficit(deficit, row["base"], row["active_day"])
    return out


def _intake_this_week(now: date) -> dict[date, float]:
    start = pd.Timestamp(now - timedelta(days=now.weekday()))
    df = nutrition._entries(8)
    df = df[(df["day"] >= start) & (df["day"] < pd.Timestamp(now))]
    return {d.date(): float(v) for d, v in df.groupby("day")["kcal"].sum().items()}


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
    goal_deficit = settings.calorie_deficit_kcal
    by_deficit = lambda d: intake_for_deficit(d, parts["base"], active)  # noqa: E731
    mode = ("maintenance" if maintenance_day else "deficit" if goal_deficit > 0
            else "fixed" if settings.calorie_target_kcal > 0 else "phase")
    fixed = mode == "fixed"
    if fixed:
        goal_rate = rate_for(settings.calorie_target_kcal, parts["base"], active, weight)
    elif mode == "deficit":
        goal_rate = rate_for(by_deficit(goal_deficit), parts["base"], active, weight)
    target = (settings.calorie_target_kcal if fixed else by_deficit(goal_deficit) if mode == "deficit"
              else calc(0.0 if maintenance_day else goal_rate))
    floor = parts.get("resting")
    floored = bool(floor and target < floor)
    if floored:
        target = floor
    maintenance = calc(0.0)
    # Grundziel der Woche: festes Ziel bzw. Phasen-Mitte — auch an einem Erhaltungstag (dessen Budget = Erhalt).
    base_target = target
    if maintenance_day:
        base_target = (by_deficit(goal_deficit) if goal_deficit > 0 else settings.calorie_target_kcal
                       if settings.calorie_target_kcal > 0 else calc((lo + hi) / 2))
        base_target = max(base_target, floor or 0)
    week = None
    try:
        maint_days = {d for d in cut.maintenance_days() if d >= now - timedelta(days=6)} if phase and phase["kind"] == "cut" else set()
    except Exception:  # noqa: BLE001 -- fehlende Tabelle (alte DB)
        maint_days = set()
    try:
        week = week_budget(now, base_target, maintenance, maint_days, _intake_this_week(now),
                           since=date.fromisoformat(phase["start"]) if phase else None,
                           past_base=_past_deficit_targets(now, goal_deficit) if goal_deficit > 0 else None)
    except Exception:  # noqa: BLE001 -- ohne Tagebuch bleibt es beim Tagesziel
        week = None
    if week and not maintenance_day:
        target = week["target"]
        if floor and target < floor:
            target, floored = floor, True
    # Waage gegen Ziel: nur bei sicherem Urteil außerhalb des Korridors ein Vorschlag fürs feste Ziel (keine Automatik).
    suggestion = None
    if fixed and st.get("certain") and st.get("kcal_per_day"):
        suggestion = {"kcal_per_day": st["kcal_per_day"], "target": _r10(settings.calorie_target_kcal + st["kcal_per_day"]),
                      "label": st.get("label")}
    elif goal_deficit > 0 and st.get("certain") and st.get("kcal_per_day"):
        suggestion = {"kcal_per_day": st["kcal_per_day"], "deficit": _r10(max(0, goal_deficit - st["kcal_per_day"])),
                      "label": st.get("label")}
    food = nutrition.today()
    eaten = food.get("kcal") or 0
    protein_goal = nutrition.protein_target()
    protein = food.get("protein") or 0
    band = (sorted((calc(hi), maintenance + cut.MAINTENANCE_SLACK)) if maintenance_day
            else sorted((by_deficit(goal_deficit + DEFICIT_BAND), by_deficit(goal_deficit - DEFICIT_BAND)))
            if mode == "deficit" else sorted((calc(lo), calc(hi))))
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
        # Defizit am Ziel wie im Modell: Verbrauch (inkl. Verdauung der Zufuhr) − Zufuhr.
        "deficit": _r10(parts["base"] + active - (1 - expenditure.TEF) * target),
        "mode": mode,
        "deficit_goal": goal_deficit or None,
        "deficit_band": DEFICIT_BAND,
        "floored": floored,
        "fixed": fixed,
        "base_target": _r10(base_target),
        "week": week and {**week, "target": _r10(week["target"])},
        "suggestion": suggestion,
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
