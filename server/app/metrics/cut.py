"""Cut-Cockpit: Countdown, Prognose, Butter, Serien, Erhaltungstage, Kraftwächter, Wiege-Kommentar.

Grundlage ist die aktuelle Gewichtsphase (Art „cut“). Alles wird live aus vorhandenen Daten berechnet; gespeichert
werden nur die geplanten Erhaltungstage (`cut_maintenance_days`).
- Defizit/Butter: Σ (Verbrauch des Tages − Zufuhr) aus dem Verbrauchsmodell, nur abgeschlossene Tage mit Einträgen.
  1 kg Fett ≈ 7.700 kcal, ein 250-g-Paket Butter ≈ 1.850 kcal (740 kcal/100 g).
- Prognose: Gewicht beim Meilenstein (fettfreie Masse aus der letzten Taillenmessung bleibt) ÷ Tempo. Tempo = das
  gemessene der letzten 4 Wochen, solange es noch keins gibt das geplante (Mitte des Phasen-Korridors).
- Serien: Protein ≥ Ziel, Schritte ≥ 10.000, Kalorien im Korridor des Tages. Krankheitstage pausieren alle drei,
  Erhaltungstage die Kalorien-Serie (geplante Pause, kein Bruch). Heute zählt erst, wenn erfüllt.
- Gewogen: Mittel der Wiegungen je 7-Tage-Block ab Cut-Start (Block 0 = die 7 Tage davor, je Block ≥ 4 Wiegungen)
  gegen das Defizit derselben Spanne (Blockmitte zu Blockmitte). Zeigt, ob Rechnung und Waage zusammenpassen.
- Kraftwächter: Gesamtstärke (geglättete Wochenkurve) jetzt gegen die letzte Woche vor Cut-Beginn; ab −2,5 % Warnung.
"""
from __future__ import annotations

from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

import pandas as pd
from sqlmodel import Field, Session, SQLModel, select

from ..config import settings
from ..db import engine
from . import weight_phase

CUT_DAYS = 90
BUTTER_KCAL = 1850.0
FAT_KCAL = 7700.0
STRENGTH_WARN_PCT = -2.5
STEP_GOAL = 10_000
MAINTENANCE_SLACK = 200   # kcal: Erhaltungstag darf bis Erhalt + 200 gehen
KCAL_TOLERANCE = 0.05     # Kalorien-Serie: ±5 % um den Korridor zählen noch (User-Entscheid, Wochenschnitt zählt mehr)
WEIGH_MIN_DAYS = 4        # Wiegungen je 7-Tage-Block, damit sein Mittel zählt
WATER_WEEKS = 2           # Cut-Wochen, in denen Speicher-Wasser die Waage vorauslaufen lässt
LOW_RATIO = 0.7           # ab Woche 3: Waage dauerhaft darunter → Essen vermutlich unterschätzt
PROGNOSIS_MIN_PCT = 10    # Prognose nur bis 10 % (darunter sind Faustregeln + Forbes zu unsicher)


class MaintenanceDay(SQLModel, table=True):
    __tablename__ = "cut_maintenance_days"

    day: date = Field(primary_key=True)
    note: str | None = None


def _de(x: float, digits: int = 0, sign: bool = False) -> str:
    if sign and round(x, digits) == 0:
        return "±" + f"{0:.{digits}f}".replace(".", ",")
    text = f"{x:{'+' if sign else ''},.{digits}f}"
    return text.replace(",", "X").replace(".", ",").replace("X", ".")


def _today() -> date:
    return datetime.now(ZoneInfo(settings.timezone)).date()


# --- Datenquellen (einzeln, damit Tests sie ersetzen können) -------------------------------------------------

def _model_rows() -> list[dict]:
    from . import expenditure
    return expenditure.model()


def _weights() -> pd.Series:
    from . import body
    return body._weight_daily().dropna()


def _protein_by_day(start: date) -> dict[date, float]:
    from . import nutrition
    df = nutrition._entries(max(1, (_today() - start).days + 2))
    if df.empty:
        return {}
    return {d.date(): float(v) for d, v in df.groupby("day")["protein_g"].sum().items()}


def _steps_by_day() -> dict[date, int]:
    from . import health
    df = health._steps()
    return {} if df.empty else {d.date(): int(v) for d, v in df.groupby("day")["steps"].sum().items()}


def _sick_days(start: date) -> set[date]:
    from .. import checkins
    return {date.fromisoformat(e["day"]) for e in checkins.list_entries((_today() - start).days + 1) if e.get("sick")}


def _checkins() -> list[dict]:
    from .. import checkins
    return checkins.list_entries(8)


def _sleep_states(days: list[date]) -> dict[date, str]:
    """Schlaf ≥ 7 h in der Nacht, die am Tag endet (User-Entscheid: Dauer zählt, nicht die Uhrzeit)."""
    from . import day_plan
    out = {}
    for d in days:
        night = day_plan._sleep(d)
        if night is None or night["asleep"] is None:
            out[d] = "pause"   # noch nicht synchronisiert oder Uhr nicht getragen: weder Treffer noch Bruch
        else:
            out[d] = "hit" if night["asleep"] >= day_plan.SLEEP_MIN else "miss"
    return out


def _strength_series() -> list[dict]:
    from . import strength
    return strength.strength_index("6m").get("series") or []


# --- Erhaltungstage ------------------------------------------------------------------------------------------

def maintenance_days() -> list[date]:
    with Session(engine) as s:
        return [r.day for r in s.exec(select(MaintenanceDay).order_by(MaintenanceDay.day))]


def is_maintenance(day: date) -> bool:
    try:
        with Session(engine) as s:
            return s.get(MaintenanceDay, day) is not None
    except Exception:  # noqa: BLE001 -- fehlende Tabelle (alte DB) darf das Kalorienziel nie sperren
        return False


def set_maintenance(day: date, on: bool, note: str | None = None) -> list[date]:
    with Session(engine) as s:
        row = s.get(MaintenanceDay, day)
        if on and row is None:
            s.add(MaintenanceDay(day=day, note=note))
        elif not on and row is not None:
            s.delete(row)
        s.commit()
    return maintenance_days()


# --- Bausteine -----------------------------------------------------------------------------------------------

def cut_phase(today: date | None = None) -> dict | None:
    today = today or _today()
    current = next((p for p in reversed(weight_phase.phases()) if p["start"] <= today.isoformat()), None)
    return current if current and current["kind"] == "cut" else None


def _corridor(row: dict, lo: float, hi: float, maintenance_day: bool) -> tuple[float, float, float]:
    """Kalorien-Korridor eines Tages (kcal) + Erhalt, mit der Bewegung dieses Tages (mindestens Ø 14 T)."""
    from .calorie_target import intake_for
    active = max(row.get("active_day") or 0, row.get("active_avg") or 0)
    calc = lambda r: intake_for(r, row["base"], active, row["weight_trend"])  # noqa: E731
    maintenance = calc(0.0)
    if maintenance_day:
        return calc(hi), maintenance + MAINTENANCE_SLACK, maintenance
    return calc(lo), calc(hi), maintenance


def deficit_rule(day: date) -> bool:
    """Gilt an `day` das Defizit-Ziel? Tage vor dem Stichtag zählen nach der damals gültigen Regel."""
    since = settings.calorie_deficit_since
    return settings.calorie_deficit_kcal > 0 and (since is None or day >= since)


def _deficit_corridor(row: dict, deficit: float) -> tuple[float, float]:
    """Zufuhr-Korridor eines Tages für Defizit ± DEFICIT_BAND, mit dem echten Verbrauch dieses Tages."""
    from .calorie_target import DEFICIT_BAND, intake_for_deficit
    return (intake_for_deficit(deficit + DEFICIT_BAND, row["base"], row["active_day"]),
            intake_for_deficit(deficit - DEFICIT_BAND, row["base"], row["active_day"]))


def _chain(days: list[date], state: dict[date, str], today: date) -> dict:
    """state je Tag: hit / miss / pause (fehlt = miss, heute fehlt = offen). Serie = Treffer am Stück bis gestern,
    Pausen überspringen; heute zählt dazu, sobald erfüllt."""
    def at(d: date) -> str:
        s = state.get(d)
        if d == today:
            return s if s in ("hit", "pause") else "open"
        return s or "miss"
    streak = 0
    for d in reversed([d for d in days if d < today]):
        if at(d) == "pause":
            continue
        if at(d) != "hit":
            break
        streak += 1
    if at(today) == "hit":
        streak += 1
    best = run = 0
    for d in days:
        if at(d) in ("pause", "open"):
            continue
        run = run + 1 if at(d) == "hit" else 0
        best = max(best, run)
    counted = [d for d in days if at(d) in ("hit", "miss")]
    return {"streak": streak, "today": at(today), "best": best,
            "hits": sum(at(d) == "hit" for d in counted), "days": len(counted),
            "history": [{"date": d.isoformat(), "state": at(d)} for d in days[-28:]]}


def hunger_check(entries: list[dict], today: date) -> dict:
    """Rückblick der letzten 7 Tage (Hunger 1–5, Extra-Essen 0–2) → Maßnahmen-Vorschlag."""
    week = [e for e in entries if today - timedelta(days=7) <= date.fromisoformat(e["day"]) < today]
    hunger = [e["hunger"] for e in week if e.get("hunger") is not None]
    extra = [e["extra_food"] for e in week if e.get("extra_food") is not None]
    avg = round(sum(hunger) / len(hunger), 1) if hunger else None
    extra_days = sum(x > 0 for x in extra)
    tips: list[str] = []
    if avg is not None and avg >= 4 and len(hunger) >= 3:
        tips.append("Viel Hunger diese Woche: mehr Volumen (Gemüse, Suppe, Beeren, Magerquark), Protein früh am Tag, "
                    "genug Schlaf. Hält es an, plane 1–2 Erhaltungstage oder eine Woche Diätpause.")
    if extra_days >= 3:
        tips.append(f"An {extra_days} von 7 Tagen mehr gegessen als geplant: das Ziel ist evtl. zu streng. "
                    "Lieber Cut schonend (0,5 %/Woche) als ständig drüber — oder Erhaltungstage fest einplanen.")
    if not tips and len(hunger) >= 3 and avg is not None and avg <= 2:
        tips.append("Hunger gut im Griff — weiter so.")
    return {"hunger_avg": avg, "answered": len(hunger), "extra_days": extra_days, "tips": tips}


def strength_guard(start: date, series: list[dict] | None = None) -> dict:
    series = _strength_series() if series is None else series
    pts = [(date.fromisoformat(p["week"]), p["smoothed"]) for p in series if p.get("smoothed") is not None]
    before = [v for d, v in pts if d <= start]
    if not before or not pts:
        return {"available": False, "reason": "Noch kein Gesamtstärke-Index vor Cut-Beginn."}
    base, (last_day, now) = before[-1], pts[-1]
    delta = (now / base - 1) * 100
    since = [v for d, v in pts if d > start]
    warn = delta <= STRENGTH_WARN_PCT
    if not since:
        text = "Noch keine Trainingswoche seit Cut-Beginn — Vergleich folgt."
    elif warn:
        text = (f"Gesamtstärke {_de(delta, 1, True)} % seit Cut-Beginn. Möglicher Muskelverlust: Tempo, Schlaf und Protein "
                "prüfen, Gewichte im Training halten.")
    elif delta < 0:
        text = f"Gesamtstärke {_de(delta, 1, True)} % seit Cut-Beginn — noch im Rahmen (Warnung ab {_de(STRENGTH_WARN_PCT, 1)} %)."
    else:
        text = f"Gesamtstärke {_de(delta, 1, True)} % seit Cut-Beginn — Kraft gehalten."
    return {"available": True, "base": round(base, 1), "now": round(now, 1), "delta_pct": round(delta, 1),
            "week": last_day.isoformat(), "weeks_since": len(since), "warn": warn and bool(since),
            "threshold_pct": STRENGTH_WARN_PCT, "text": text}


def prognosis(weight_now: float, kg_per_day: float, milestones: list[dict], today: date) -> list[dict]:
    out = []
    if kg_per_day >= 0:
        return out
    for m in milestones:
        if m["status"] != "open" or m["pct"] < PROGNOSIS_MIN_PCT or m.get("weight_low") is None:
            continue
        def when(w: float) -> str:
            return (today + timedelta(days=max(0, round((weight_now - w) / -kg_per_day)))).isoformat()
        out.append({"pct": m["pct"], "title": m["title"], "grade": m["grade"],
                    "weight_low": m["weight_low"], "weight_high": m["weight_high"],
                    "from": when(m["weight_high"]), "to": when(m["weight_low"]),
                    "mid": when((m["weight_low"] + m["weight_high"]) / 2)})
    return out


# --- Cockpit -------------------------------------------------------------------------------------------------

def weighed(start: date, today: date, rows: dict[date, dict], weights: pd.Series | None = None) -> dict:
    """Gewogene Abnahme: Mittel je 7-Tage-Block (Block 0 = die Woche vor dem Cut) gegen das Defizit derselben Spanne."""
    s = _weights() if weights is None else weights
    s.index = pd.to_datetime(s.index)
    blocks = []
    for i in range((today - start).days // 7 + 2):
        lo = start + timedelta(days=7 * (i - 1))
        hi = lo + timedelta(days=6)
        part = s[(s.index >= pd.Timestamp(lo)) & (s.index <= pd.Timestamp(min(hi, today)))]
        blocks.append({"week": i, "from": lo.isoformat(), "to": hi.isoformat(), "n": int(len(part)),
                       "mean": round(float(part.mean()), 2) if len(part) else None,
                       "valid": len(part) >= WEIGH_MIN_DAYS, "running": hi >= today})
    prev = None
    for b in blocks:
        b["delta"] = round(b["mean"] - prev, 2) if b["valid"] and prev is not None else None
        if b["valid"]:
            prev = b["mean"]
    base, cur = blocks[0], next((b for b in reversed(blocks[1:]) if b["valid"]), None)
    out = {"blocks": blocks, "available": bool(base["valid"] and cur), "min_days": WEIGH_MIN_DAYS}
    if not out["available"]:
        out["reason"] = ("Für die Woche vor dem Cut fehlen Wiegungen." if not base["valid"]
                         else f"Cut-Woche 1: {blocks[1]['n']} von {WEIGH_MIN_DAYS} Wiegungen — danach zählt sie.")
        return out
    # Mittelpunkte der Blöcke; Defizit genau dazwischen (laufender Block: Mitte der bisherigen Tage)
    mid_base = date.fromisoformat(base["from"]) + timedelta(days=3)
    cur_end = min(date.fromisoformat(cur["to"]), today)
    mid_cur = date.fromisoformat(cur["from"]) + timedelta(days=(cur_end - date.fromisoformat(cur["from"])).days // 2)
    span = [d for d in rows if mid_base < d <= mid_cur and d < today and rows[d].get("intake") is not None]
    deficit = sum(rows[d]["expenditure_day"] - rows[d]["intake"] for d in span)
    kg = round(base["mean"] - cur["mean"], 2)
    week = cur["week"]
    # In der Wasserphase wäre der Anteil irreführend (z. B. 608 %): kaum Defizit in der Spanne, viel Speicher-Wasser
    ratio = round(kg * FAT_KCAL / deficit, 2) if week > WATER_WEEKS and deficit > 300 else None
    if week <= WATER_WEEKS:
        note = "In den ersten 2 Wochen leeren sich die Speicher: Die Waage zeigt vor allem Wasser, noch kein reines Fett."
    elif ratio is not None and ratio < LOW_RATIO:
        note = "Die Waage bleibt hinter der Rechnung zurück — vermutlich steckt mehr im Essen als erfasst."
    elif ratio is not None and ratio > 1 / LOW_RATIO:
        note = "Die Waage ist schneller als die Rechnung — Wasser oder ein unterschätzter Verbrauch."
    else:
        note = "Rechnung und Waage passen zusammen."
    out.update({"kg": kg, "butter": round(kg * FAT_KCAL / BUTTER_KCAL, 1), "week": week,
                "base_mean": base["mean"], "cur_mean": cur["mean"], "cur_running": cur["running"],
                "span_deficit_kcal": round(deficit), "span_days": len(span), "ratio": ratio,
                "water_phase": week <= WATER_WEEKS, "note": note,
                "compare_from": (start + timedelta(days=7 * WATER_WEEKS)).isoformat()})
    return out


def cockpit(today: date | None = None) -> dict:
    from . import composition, nutrition
    today = today or _today()
    phase = cut_phase(today)
    if not phase:
        return {"active": False}
    start = date.fromisoformat(phase["start"])
    lo, hi = phase["rate_min_pct"], phase["rate_max_pct"]
    rows = {date.fromisoformat(r["date"]): r for r in _model_rows()}
    days = [start + timedelta(days=i) for i in range((today - start).days + 1)]
    maint = set(maintenance_days())
    sick = _sick_days(start)
    protein = _protein_by_day(start)
    steps = _steps_by_day()
    protein_goal = nutrition.protein_target() or 0

    deficit = 0.0
    deficit_days = 0
    kcal_state: dict[date, str] = {}
    for d in days:
        row = rows.get(d)
        if d in sick:
            kcal_state[d] = "pause"
        elif d in maint:
            kcal_state[d] = "pause"
        elif row and row.get("intake") is not None:
            if deficit_rule(d):
                low, high = _deficit_corridor(row, settings.calorie_deficit_kcal)
            else:
                low, high, _ = _corridor(row, lo, hi, False)
            ok = low * (1 - KCAL_TOLERANCE) <= row["intake"] <= high * (1 + KCAL_TOLERANCE)
            kcal_state[d] = "hit" if ok else "miss"
        if d < today and row and row.get("intake") is not None:
            deficit += row["expenditure_day"] - row["intake"]
            deficit_days += 1
    prot_state = {d: "pause" if d in sick else ("hit" if protein.get(d, 0) >= protein_goal > 0 else "miss") for d in days}
    step_state = {d: "pause" if d in sick else ("hit" if steps.get(d, 0) >= STEP_GOAL else "miss") for d in days}
    sleep_state = {d: "pause" for d in sick}
    sleep_state.update({d: st for d, st in _sleep_states(days).items() if d not in sick})
    if sleep_state.get(today) == "pause":
        sleep_state.pop(today, None)  # die Nacht kommt erst mit dem Garmin-Sync
    if kcal_state.get(today) != "pause":
        kcal_state.pop(today, None)  # Kalorien heute stehen erst am Abend fest

    before = rows.get(start - timedelta(days=1)) or rows.get(start)
    latest = rows[max(rows)] if rows else None
    weight_start = before["weight_trend"] if before else None
    weight_now = latest["weight_trend"] if latest else None
    st = weight_phase.status(today)
    rate = st.get("rate")
    if rate and st.get("n", 0) >= weight_phase.MIN_DAYS:
        kg_day, rate_source = rate["kg_per_week"] / 7, "gemessen"
    else:
        kg_day, rate_source = (lo + hi) / 2 / 100 * (weight_now or 0) / 7, "geplant"
    comp = composition.estimate()
    upcoming = [d.isoformat() for d in sorted(maint) if d >= today]
    return {
        "active": True, "phase": phase, "start": start.isoformat(), "day": (today - start).days + 1,
        "days_total": CUT_DAYS, "end": (start + timedelta(days=CUT_DAYS - 1)).isoformat(),
        "weight_start": weight_start, "weight_now": weight_now,
        "weight_lost": round(weight_start - weight_now, 2) if weight_start and weight_now else None,
        "deficit_kcal": round(deficit), "deficit_days": deficit_days,
        "fat_kg": round(deficit / FAT_KCAL, 2), "butter": round(deficit / BUTTER_KCAL, 1),
        "weighed": weighed(start, today, rows),
        "rate_kg_per_week": round(kg_day * 7, 2), "rate_source": rate_source,
        "prognosis": prognosis(weight_now, kg_day, comp.get("milestones") or [], today) if weight_now else [],
        "composition": comp.get("current") and {k: comp["current"].get(k) for k in ("date", "bf_low", "bf_high")},
        "chains": {"protein": {"label": "Protein", "goal": f"≥ {round(protein_goal)} g", **_chain(days, prot_state, today)},
                   "steps": {"label": "Schritte", "goal": "≥ 10.000", **_chain(days, step_state, today)},
                   "kcal": {"label": "Kalorien", "goal": "im Korridor ±5 %", **_chain(days, kcal_state, today)},
                   "sleep": {"label": "Schlaf", "goal": "≥ 7 h", **_chain(days, sleep_state, today)}},
        "maintenance_days": upcoming, "maintenance_today": today in maint,
        "strength": strength_guard(start),
        "hunger": hunger_check(_checkins(), today),
    }


# --- Wiege-Kommentar -----------------------------------------------------------------------------------------

def weigh_comment(today: date | None = None) -> dict:
    """Kurzer Kommentar zur heutigen Wiegung: Einordnung gegen das 7-Tage-Mittel, Plateau-Beruhiger, Tiefstwert."""
    from . import body
    today = today or _today()
    s = body._weight_daily().dropna()
    t = pd.Timestamp(today)
    if t not in s.index:
        return {"date": today.isoformat(), "lines": []}
    w = float(s.loc[t])
    prev = s[(s.index < t) & (s.index >= t - pd.Timedelta(days=7))]
    lines: list[str] = []
    if len(prev) >= 3:
        diff = w - float(prev.mean())
        if diff >= 0.4:
            kcal = diff * FAT_KCAL
            lines.append(f"{_de(diff, 1, True)} kg über deinem 7-Tage-Mittel. Das ist Wasser, kein Fett: dafür hättest du "
                         f"gestern rund {_de(kcal)} kcal zu viel essen müssen. Salz, Kohlenhydrate, Training oder "
                         "Verdauung — in 2–3 Tagen ist es meist weg.")
        elif diff <= -0.4:
            lines.append(f"{_de(diff, 1)} kg unter deinem 7-Tage-Mittel. Schön — ein Tag ist trotzdem Rauschen, der Trend zählt.")
        else:
            lines.append(f"{_de(diff, 1, True)} kg zum 7-Tage-Mittel — im normalen Tagesrauschen.")
    history = s[s.index < t]
    if len(history) >= 14 and w < float(history.tail(90).min()):
        lines.append("Neuer Tiefstwert der letzten 90 Tage. 🎉")
    phase = cut_phase(today)
    if phase:
        avg7 = s.rolling("7D").mean()
        ago = avg7[avg7.index <= t - pd.Timedelta(days=10)]
        if not ago.empty and (today - date.fromisoformat(phase["start"])).days >= 10:
            change = float(avg7.loc[t]) - float(ago.iloc[-1])
            if change > -0.15:
                rows = [r for r in _model_rows() if t - pd.Timedelta(days=10) <= pd.Timestamp(r["date"]) < t
                        and r.get("intake") is not None]
                deficit = sum(r["expenditure_day"] - r["intake"] for r in rows)
                if deficit > 0:
                    lines.append(f"Die Waage steht seit 10 Tagen, aber dein Defizit in der Zeit ≈ {_de(deficit)} kcal "
                                 f"= {_de(deficit / FAT_KCAL, 1)} kg Fett. Das ist unterwegs: Wasser überdeckt Fettverlust "
                                 "oft 1–2 Wochen, dann fällt die Waage auf einmal. Die Taille am Montag ist ehrlicher.")
    return {"date": today.isoformat(), "weight": round(w, 2), "lines": lines[:3]}
