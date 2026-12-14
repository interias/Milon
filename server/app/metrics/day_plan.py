"""Tagesablauf: Vorlagen je Tagesart + Abgleich mit den Daten des Tages (User-Entscheid 2026-12-13).

Tagesart (User trainiert täglich, Uhrzeit wechselt, Gym und Lauf werden getauscht): eigene Wahl > Samstag/Sonntag
Wochenende > was tatsächlich trainiert wurde (Gym-Workout → gym, sonst Lauf/Zwift → lauf) > Gym-Tag laut Wochenplan
(`week_plan.gym_program`) > lauf. „ruhe“ nur per eigener Wahl. Die Vorlagen sind Standard aus dem Code; eigene Fassungen liegen
in `day_plan_templates` (ganzer Ablauf je Tagesart als JSON).
Abgleich (nur Uhr- und Trainingsdaten, nichts zum Abhaken; User-Entscheid: Uhrzeiten sind Vorgaben, kein Ziel):
Schlaf ≥ 7 h (7,5 h besser), Spaziergang = ein Gehen ≥ 30 min zu beliebiger Uhrzeit (Move IQ erkennt Gehen erst ab
~10 min), Training zu jeder Uhrzeit, an Ruhetagen Mittagsbewegung, 10.000 Schritte. Licht aus und Aufwachen stehen
nur im Plan.
"""
from __future__ import annotations

import json
from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from sqlmodel import Field, Session, SQLModel

from ..config import settings
from ..db import engine
from ..data_cache import cached

KINDS = ("routine", "deep", "family", "walk", "meeting", "meal", "training", "work", "winddown", "sleep")
TYPES = {"gym": "Werktag mit Gym", "lauf": "Werktag mit Lauf/Rad", "ruhe": "Werktag ohne Training", "wochenende": "Wochenende"}
SESSION_LABEL = {"gym": "Gym", "arme": "Arme", "lauf": "Lauf", "rad": "Rad"}
LIGHTS_OUT = time(20, 45)
LIGHTS_OUT_LATEST = time(21, 15)
SLEEP_MIN = 420
SLEEP_GOAL_MIN = 450
WALK_MIN = 30
TRAINING_WINDOW = (time(11, 30), time(14, 0))


def _b(start: str, end: str | None, title: str, kind: str, note: str = "") -> dict:
    return {"start": start, "end": end, "title": title, "kind": kind, "note": note}


_MORNING = [
    _b("05:00", None, "Aufstehen", "routine", "Früher wach? Liegen bleiben bis 5:00 — dunkel, kein Handy."),
    _b("05:00", "06:00", "Morgenroutine", "routine", "Wiegen, Check-in, Wasser und Kaffee."),
    _b("06:00", "07:30", "Deep Work 1", "deep", "Forschung — der ruhigste Block des Tages."),
    _b("07:30", "07:45", "Kinder fertig machen", "family"),
    _b("07:45", "08:00", "Kinder wegbringen", "family"),
    _b("08:00", "09:00", "Morgenrunde", "walk", "Große Runde 35–60 min. Termin um 9 → kleine Runde. Nur bei starkem Regen aus."),
    _b("09:00", "12:00", "Termine · erreichbar", "meeting", "Termine hier bündeln, danach abwehren."),
    _b("11:15", None, "Mahlzeit 1: 3 Eier + Proteinkaffee (oder Skyr)", "meal", "≈ 45–50 g Protein."),
]
_EVENING = [
    _b("15:15", "20:15", "Kleinste abholen · Familienzeit", "family", "Gern draußen — Schritte sammeln."),
    _b("18:00", None, "Mahlzeit 3: Obst + Magerquark", "meal", "≈ 50 g Protein; hält gegen frühes Aufwachen."),
    _b("20:15", "20:45", "Bildschirme aus · Kinder durch", "winddown"),
    _b("20:45", None, "Licht aus", "sleep", "8 h im Bett ≈ 7,5 h Schlaf bei deiner Schlafeffizienz."),
]
DEFAULTS: dict[str, list[dict]] = {
    "gym": [*_MORNING,
            _b("12:00", None, "Ausloggen & los zum Gym", "training", "Tasche gepackt. Trocken → Rad, Laufband auslassen. Nass → Auto + 20 min Laufband."),
            _b("12:15", "14:00", "Gym", "training", "20 min Laufband (nur mit Auto) + 70 min Programm."),
            _b("14:15", None, "Mahlzeit 2: Hauptmahlzeit", "meal", "≈ 60 g Protein."),
            _b("14:30", "15:00", "Arbeit · erreichbar", "work"),
            *_EVENING],
    "lauf": [*_MORNING,
             _b("12:00", "14:00", "Lauf oder Rad", "training", "Ausloggen, umziehen, los. Andere Uhrzeit zählt genauso."),
             _b("14:15", None, "Mahlzeit 2: Hauptmahlzeit", "meal", "≈ 60 g Protein."),
             _b("14:30", "15:00", "Arbeit · erreichbar", "work"),
             *_EVENING],
    "ruhe": [*_MORNING,
             _b("12:00", "12:45", "Mittagsbewegung", "walk", "Arme zu Hause (Di/Do) oder 30–45 min Spaziergang — gegen das Mittagstief. "
                "Nickerchen höchstens 20 min und vor 14 Uhr."),
             _b("13:00", None, "Mahlzeit 2: Hauptmahlzeit", "meal", "≈ 60 g Protein."),
             _b("13:15", "15:00", "Deep Work 2 · erreichbar", "deep"),
             *_EVENING],
    "wochenende": [
        _b("08:00", "09:00", "Morgenrunde", "walk", "Jeden Tag — bei Wind und Wetter."),
        _b("12:00", "14:00", "Training", "training", "Wie unter der Woche: 12–14 Uhr."),
        _b("14:15", None, "Mahlzeit 2: Hauptmahlzeit", "meal", "≈ 60 g Protein."),
        _b("18:00", None, "Mahlzeit 3: Obst + Magerquark", "meal"),
        _b("20:45", None, "Licht aus", "sleep"),
    ],
}


class DayPlanTemplate(SQLModel, table=True):
    __tablename__ = "day_plan_templates"

    key: str = Field(primary_key=True)
    blocks_json: str


class DayPlanChoice(SQLModel, table=True):
    __tablename__ = "day_plan_days"

    day: date = Field(primary_key=True)
    kind: str


def _now() -> datetime:
    return datetime.now(ZoneInfo(settings.timezone)).replace(tzinfo=None)


# --- Vorlagen ------------------------------------------------------------------------------------------------

def _hhmm(value: str) -> str:
    t = datetime.strptime(value.strip(), "%H:%M").time()
    return t.strftime("%H:%M")


def clean_blocks(blocks: list[dict]) -> list[dict]:
    out = []
    for b in blocks:
        title = str(b.get("title") or "").strip()
        if not title:
            raise ValueError("Jeder Block braucht einen Titel.")
        kind = b.get("kind") or "routine"
        if kind not in KINDS:
            raise ValueError(f"Unbekannte Art: {kind}")
        start = _hhmm(str(b.get("start") or ""))
        end = _hhmm(b["end"]) if b.get("end") else None
        if end and end <= start:
            raise ValueError(f"„{title}“: Ende muss nach dem Beginn liegen.")
        out.append({"start": start, "end": end, "title": title[:80], "kind": kind, "note": str(b.get("note") or "").strip()[:300]})
    if not out:
        raise ValueError("Mindestens ein Block.")
    return sorted(out, key=lambda b: b["start"])


def template(key: str) -> dict:
    with Session(engine) as s:
        row = s.get(DayPlanTemplate, key)
    blocks = json.loads(row.blocks_json) if row else DEFAULTS[key]
    return {"key": key, "name": TYPES[key], "custom": row is not None, "blocks": blocks}


def save_template(key: str, blocks: list[dict] | None) -> dict:
    """Eigene Fassung speichern; None = zurück auf den Standard."""
    if key not in TYPES:
        raise KeyError(key)
    with Session(engine) as s:
        row = s.get(DayPlanTemplate, key)
        if blocks is None:
            if row:
                s.delete(row)
        else:
            data = json.dumps(clean_blocks(blocks), ensure_ascii=False)
            if row:
                row.blocks_json = data
                s.add(row)
            else:
                s.add(DayPlanTemplate(key=key, blocks_json=data))
        s.commit()
    return template(key)


def choose(day: date, kind: str | None) -> None:
    """Tagesart wählen. Sie stellt die Uhrzeiten; das Training kommt aus dem Wochenplan (eine Wahrheit, B2):
    Gym gewählt → der Tag bekommt ein Kraftprogramm (das fällige, sonst OK), Lauf/Ruhe → der Kraft-Tag fällt weg."""
    if kind is not None and kind not in TYPES:
        raise KeyError(kind)
    planned = _gym_program(day)
    if kind == "gym" and planned is None:
        _set_gym(day, _due_program())
    elif kind in ("lauf", "ruhe") and planned is not None:
        _set_gym(day, None)
    with Session(engine) as s:
        row = s.get(DayPlanChoice, day)
        if kind is None:
            if row:
                s.delete(row)
        elif row is None:
            s.add(DayPlanChoice(day=day, kind=kind))
        else:
            row.kind = kind
            s.add(row)
        s.commit()


# --- Daten des Tages (einzeln, damit Tests sie ersetzen können) ----------------------------------------------

def _gym_program(day: date) -> str | None:
    from . import week_plan
    try:
        return week_plan.gym_program(day)
    except Exception:  # noqa: BLE001
        return None


def _set_gym(day: date, program: str | None) -> None:
    from . import week_plan
    week_plan.set_gym(day, program)


def _due_program() -> str:
    """Als Nächstes fälliges Gym-Programm (ok/uk), sonst OK."""
    from . import strength_plan
    try:
        nt = strength_plan.next_training()
        fam = {p["key"]: p["program"] for p in nt["plans"]}.get(nt["next"])
        return fam if fam in ("ok", "uk") else "ok"
    except Exception:  # noqa: BLE001
        return "ok"


def _sleep(day: date) -> dict | None:
    """Hauptschlaf mit Aufwachdatum `day`: Beginn, Ende, Schlafminuten."""
    with engine.connect() as con:
        row = con.exec_driver_sql(
            "SELECT started_at, ended_at, asleep_minutes FROM sleep_sessions WHERE day = ? AND main_sleep = 1 "
            "ORDER BY duration_window_minutes DESC LIMIT 1", (day.isoformat(),)).fetchone()
    if not row:
        return None
    return {"start": datetime.fromisoformat(str(row[0])), "end": datetime.fromisoformat(str(row[1])), "asleep": row[2]}


def _moveiq(day: date) -> list[tuple[str, datetime, datetime]]:
    try:
        with engine.connect() as con:
            rows = con.exec_driver_sql("SELECT activity_type, started_at, ended_at FROM garmin_moveiq WHERE day = ?",
                                       (day.isoformat(),)).fetchall()
    except Exception:  # noqa: BLE001 -- Tabelle fehlt (alte DB/Tests)
        return []
    return [(r[0], datetime.fromisoformat(str(r[1])), datetime.fromisoformat(str(r[2]))) for r in rows]


def _sessions(day: date) -> list[tuple[str, datetime]]:
    """Trainings des Tages mit Startzeit: gym (Hevy/Milon/eGym), arme (Titel mit „Arme“ = zu Hause), lauf, rad (Zwift)."""
    lo, hi = datetime.combine(day, time()), datetime.combine(day + timedelta(days=1), time())
    out: list[tuple[str, datetime]] = []
    queries = (("SELECT started_at, title FROM workouts WHERE started_at >= ? AND started_at < ?", None),
               ("SELECT started_at, '' FROM exercise_sessions WHERE exercise_type IN (33, 58) AND started_at >= ? AND started_at < ?", "lauf"),
               ("SELECT started_at, '' FROM garmin_indoor_rides WHERE started_at >= ? AND started_at < ?", "rad"))
    with engine.connect() as con:
        for sql, kind in queries:
            try:
                rows = con.exec_driver_sql(sql, (lo.isoformat(" "), hi.isoformat(" "))).fetchall()
            except Exception:  # noqa: BLE001 -- Tabelle fehlt (alte DB/Tests)
                continue
            for start, title in rows:
                k = kind or ("arme" if "arme" in (title or "").lower() else "gym")
                out.append((k, datetime.fromisoformat(str(start))))
    out += [("lauf", s) for k, s, _ in _moveiq(day) if k == "running"]
    return sorted(out, key=lambda x: x[1])


def _steps(day: date) -> int | None:
    with engine.connect() as con:
        row = con.exec_driver_sql("SELECT SUM(steps) FROM steps_daily WHERE day = ?", (day.isoformat(),)).fetchone()
    return int(row[0]) if row and row[0] is not None else None


def _weather_noon(day: date) -> dict | None:
    from .. import weather
    try:
        w = weather.today()
    except Exception:  # noqa: BLE001
        return None
    if w.get("date") != day.isoformat():
        return None
    hours = [h for h in w.get("hours", []) if h["time"][11:13] in ("12", "13")]
    if not hours:
        return None
    wet = any((h.get("rain_prob") or 0) >= 50 or (h.get("rain_mm") or 0) >= 0.3 for h in hours)
    return {"wet": wet, "temp": hours[0].get("temp"), "rain_prob": max(h.get("rain_prob") or 0 for h in hours)}


# --- Tagesart + Abgleich -------------------------------------------------------------------------------------

def day_kind(day: date) -> tuple[str, str]:
    """(Tagesart, Grund)."""
    with Session(engine) as s:
        row = s.get(DayPlanChoice, day)
    if row:
        return row.kind, "selbst gewählt"
    if day.weekday() >= 5:
        return "wochenende", "Wochenende"
    done = {k for k, _ in _sessions(day)}
    if "gym" in done:
        return "gym", "Gym-Training erkannt"
    if done & {"lauf", "rad"}:
        return "lauf", f"{'Lauf' if 'lauf' in done else 'Radfahrt'} erkannt"
    program = _gym_program(day)
    if program in ("ok", "uk"):
        return "gym", f"Gym-Tag laut Wochenplan ({'Oberkörper' if program == 'ok' else 'Unterkörper'})"
    return "lauf", "kein Gym geplant — Lauf oder Rad"


def _state(ok: bool | None, done: bool) -> str:
    return "open" if ok is None and not done else ("hit" if ok else "miss")


def checks(day: date, kind: str, now: datetime | None = None) -> list[dict]:
    now = now or _now()
    out: list[dict] = []
    night = _sleep(day)
    day_over = now.date() > day
    if night and night["asleep"] is not None:
        hours = f"{night['asleep'] / 60:.1f} h".replace(".", ",")
        better = "7,5 h geschafft" if night["asleep"] >= SLEEP_GOAL_MIN else "7,5 h wären besser"
        out.append({"key": "sleep", "label": "Schlaf ≥ 7 h", "state": "hit" if night["asleep"] >= SLEEP_MIN else "miss",
                    "detail": f"{hours} · {better}"})
    walks = [(s, e) for k, s, e in _moveiq(day) if k == "walking"]
    long_enough = sorted(w for w in walks if (w[1] - w[0]).total_seconds() >= WALK_MIN * 60)
    walk = long_enough[0] if long_enough else max(walks, key=lambda w: w[1] - w[0], default=None)  # erste Runde ≥ 30 min
    walk_min = (walk[1] - walk[0]).total_seconds() / 60 if walk else 0.0
    out.append({"key": "walk", "label": "Spaziergang ≥ 30 min",
                "detail": f"{walk_min:.0f} min ab {walk[0]:%H:%M}" if walk else "",
                "state": "hit" if walk_min >= WALK_MIN else ("miss" if day_over else "open")})
    sessions = _sessions(day)
    t_lo, t_hi = (datetime.combine(day, t) for t in TRAINING_WINDOW)
    if kind != "ruhe":
        detail = ", ".join(f"{SESSION_LABEL[k]} {t:%H:%M}" for k, t in sessions)
        out.append({"key": "training", "label": "Training", "detail": detail,
                    "state": "hit" if sessions else ("miss" if day_over else "open")})
    else:
        moved = sum(max(0.0, (min(e, t_hi) - max(s, datetime.combine(day, time(11, 45)))).total_seconds() / 60) for s, e in walks)
        trained = any(t_lo <= t <= t_hi for _, t in sessions)
        out.append({"key": "midday", "label": "Mittagsbewegung", "detail": "Training" if trained else f"{moved:.0f} min Gehen",
                    "state": "hit" if trained or moved >= 20 else ("miss" if now >= t_hi else "open")})
    steps = _steps(day)
    out.append({"key": "steps", "label": "10.000 Schritte", "detail": f"{steps:,}".replace(",", ".") if steps else "",
                "state": "hit" if (steps or 0) >= 10_000 else ("miss" if day_over else "open")})
    return out


def lights_out(day: date, now: datetime | None = None) -> dict:
    """Licht aus am Abend von `day` — gemessen am Schlafbeginn der folgenden Nacht."""
    now = now or _now()
    night = _sleep(day + timedelta(days=1))
    if night is None:  # noch nicht geschlafen/synchronisiert — oder Uhr nicht getragen: zählt nicht
        over = now >= datetime.combine(day + timedelta(days=1), time(12, 0))
        return {"label": "Licht aus bis 21:15", "state": "none" if over else "open",
                "detail": "keine Schlafdaten" if over else ""}
    ok = night["start"] <= datetime.combine(day, LIGHTS_OUT_LATEST)
    return {"label": "Licht aus bis 21:15", "state": "hit" if ok else "miss", "detail": f"eingeschlafen {night['start']:%H:%M}"}


def plan(day: date | None = None, now: datetime | None = None) -> dict:
    now = now or _now()
    day = day or now.date()
    kind, why = day_kind(day)
    tpl = template(kind)
    blocks = [dict(b) for b in tpl["blocks"]]
    if kind == "gym" and day == now.date():
        w = _weather_noon(day)
        if w:
            how = ("Nass um 12 → Auto + 20 min Laufband" if w["wet"]
                   else "Trocken um 12 → Rad, Laufband auslassen")
            for b in blocks:
                if b["title"].startswith("Ausloggen"):
                    b["note"] = f"{how} (Regenrisiko {w['rain_prob']} %). Tasche gepackt."
    # Das Training des Tages kommt aus dem Wochenplan, auch wenn die Tagesart anders gewählt ist (B2):
    # ein geplanter Gym-Tag benennt den Trainingsblock, egal welche Vorlage die Uhrzeiten stellt.
    program = _gym_program(day)
    if program:
        label = f"Gym · {'Oberkörper (Milon OK)' if program == 'ok' else 'Unterkörper (Milon UK)'}"
        for b in blocks:
            if b["kind"] == "training" and b.get("end"):
                b["title"] = label
                break
    cs = checks(day, kind, now)
    judged = [c for c in cs if c["state"] in ("hit", "miss")]
    return {"date": day.isoformat(), "kind": kind, "kind_label": TYPES[kind], "reason": why,
            "chosen": why == "selbst gewählt", "types": TYPES, "blocks": blocks, "custom": tpl["custom"],
            "program": program, "checks": cs, "score": {"hits": sum(c["state"] == "hit" for c in judged), "total": len(judged)}}


@cached
def history(days: int = 14, now: datetime | None = None) -> list[dict]:
    now = now or _now()
    out = []
    for i in range(days, 0, -1):
        d = now.date() - timedelta(days=i)
        kind, _ = day_kind(d)
        cs = checks(d, kind, now)
        judged = [c for c in cs if c["state"] in ("hit", "miss")]
        out.append({"date": d.isoformat(), "kind": kind, "hits": sum(c["state"] == "hit" for c in judged),
                    "total": len(judged), "checks": {c["key"]: c["state"] for c in cs}})
    return out
