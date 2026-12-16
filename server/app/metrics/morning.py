"""Morgen-Aufgaben für die Übersicht: Wiegen, Check-in, Rückblick auf gestern, montags Taille + Bauch,
einmal im Monat Fortschrittsfotos. Je Aufgabe: dran? erledigt? Die Oberfläche zeigt sie als Kachelreihe."""
from __future__ import annotations

import json
from datetime import date, datetime, timedelta

from ..db import engine

PHOTO_EVERY_DAYS = 28
MEASURE_KEYS = ("waist_narrowest", "abdomen_navel")  # Taille + Bauch


def _query(sql: str, *params) -> list[tuple]:
    try:
        with engine.connect() as con:
            return list(con.exec_driver_sql(sql, params).fetchall())
    except Exception:  # fehlende Tabelle (alte DB/Tests) = nichts erfasst
        return []


def _weighed(today: date) -> dict | None:
    rows = _query("SELECT measured_at, weight_kg FROM body_measurements WHERE weight_kg IS NOT NULL "
                  "AND measured_at >= ? AND measured_at < ? ORDER BY measured_at DESC LIMIT 1",
                  today.isoformat(), (today + timedelta(days=1)).isoformat())
    if not rows:
        return None
    at = rows[0][0] if isinstance(rows[0][0], datetime) else datetime.fromisoformat(str(rows[0][0]))
    return {"kg": round(float(rows[0][1]), 1), "time": at.strftime("%H:%M")}


def _checkin(day: date) -> dict | None:
    rows = _query("SELECT energy, sick, hunger, extra_food FROM checkins WHERE day = ?", day.isoformat())
    if not rows:
        return None
    energy, sick, hunger, extra = rows[0]
    return {"energy": energy, "sick": bool(sick), "hunger": hunger, "extra_food": extra}


def measure_task(today: date, entries: list[tuple[date, dict]]) -> dict | None:
    """Ab Montag, bis Taille und Bauch in dieser Woche gemessen sind; am Messtag selbst abgehakt sichtbar."""
    monday = today - timedelta(days=today.weekday())
    done = [d for d, values in entries if d >= monday and all(values.get(k) for k in MEASURE_KEYS)]
    if done and max(done) < today:
        return None
    task = {"key": "measure", "title": "Taille & Bauch", "href": "/koerper#umfaenge", "done": bool(done),
            "detail": "Morgens nüchtern, nach normalem Ausatmen, dreimal messen.",
            "overdue": not done and today > monday}
    if done:
        values = next(v for d, v in sorted(entries, key=lambda e: e[0], reverse=True) if d == max(done))
        task["value"] = f"{values['waist_narrowest']:g} / {values['abdomen_navel']:g} cm".replace(".", ",")
    return task


def photo_task(today: date, last_photo: date | None) -> dict | None:
    """Einmal im Monat (28 Tage) Fortschrittsfotos; am Fototag abgehakt sichtbar."""
    if last_photo == today:
        return {"key": "photo", "title": "Fotos", "href": "/koerper/fotos", "done": True, "value": "erledigt",
                "detail": "Gleiches Licht, gleiche Uhrzeit, gleiche Posen.", "overdue": False}
    if last_photo is not None and (today - last_photo).days < PHOTO_EVERY_DAYS:
        return None
    return {"key": "photo", "title": "Fotos", "href": "/koerper/fotos", "done": False,
            "detail": "Gleiches Licht, gleiche Uhrzeit, gleiche Posen.",
            "overdue": last_photo is not None and (today - last_photo).days > PHOTO_EVERY_DAYS}


def tasks(today: date | None = None) -> dict:
    today = today or date.today()
    weigh = _weighed(today)
    now = _checkin(today)
    yesterday = _checkin(today - timedelta(days=1))
    out = [
        {"key": "weigh", "title": "Wiegen", "done": weigh is not None,
         "value": f"{weigh['kg']:.1f} kg".replace(".", ",") if weigh else None,
         "detail": f"um {weigh['time']}" if weigh else "Einfach auf die Waage stellen."},
        {"key": "checkin", "title": "Check-in", "done": now is not None,
         "value": ("krank" if now["sick"] else f"Energie {now['energy']}" if now["energy"] else "erledigt") if now else None},
        {"key": "yesterday", "title": "Gestern", "done": bool(yesterday and yesterday["hunger"] is not None
                                                              and yesterday["extra_food"] is not None),
         "detail": "Hunger und extra gegessen"},
    ]
    if out[2]["done"]:
        out[2]["value"] = f"Hunger {yesterday['hunger']}"
    monday = today - timedelta(days=today.weekday())
    entries = [(date.fromisoformat(str(d)[:10]), json.loads(v or "{}"))
               for d, v in _query("SELECT measured_on, values_json FROM body_circumference_entries "
                                  "WHERE measured_on >= ?", monday.isoformat())]
    photo = _query("SELECT MAX(taken_on) FROM progress_entries")
    last_photo = date.fromisoformat(str(photo[0][0])[:10]) if photo and photo[0][0] else None
    out += [t for t in (measure_task(today, entries), photo_task(today, last_photo)) if t]
    return {"date": today.isoformat(), "tasks": out, "all_done": all(t["done"] for t in out)}
