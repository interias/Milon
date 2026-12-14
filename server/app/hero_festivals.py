"""Heldenreise: Feste und Jahreszeiten mit festem Fenster (ohne gespeicherten Zustand).

Ein Fest gilt im Fenster eines Jahres; Weihnachten läuft über den Jahreswechsel und gehört zum Jahr
seines Dezember-Beginns. `season` = meteorologische Jahreszeit (wie `hero._season`)."""
from __future__ import annotations

from datetime import date, timedelta

FESTIVALS = {
    "ostern": {"name": "Osterzeit", "glyph": "🥚"},
    "sonnenwende": {"name": "Sonnenwende", "glyph": "☀"},
    "herbstfest": {"name": "Herbstfest", "glyph": "🎃"},
    "weihnachten": {"name": "Winterhauch", "glyph": "❄"},
}
SEASONS = {"winter": "Winter", "fruehling": "Frühling", "sommer": "Sommer", "herbst": "Herbst"}
OUTFIT_SEASONS = {**{k: v["name"] for k, v in FESTIVALS.items()}, **SEASONS}


def easter(year: int) -> date:
    """Ostersonntag nach der Gaußschen Osterformel (gregorianisch, mit Ausnahmeregeln)."""
    a, b, c = year % 19, year // 100, year % 100
    d, e = b // 4, b % 4
    f = (b + 8) // 25
    g = (b - f + 1) // 3
    h = (19 * a + b - d - g + 15) % 30
    i, k = c // 4, c % 4
    l = (32 + 2 * e + 2 * i - h - k) % 7
    m = (a + 11 * h + 22 * l) // 451
    month = (h + l - 7 * m + 114) // 31
    day = (h + l - 7 * m + 114) % 31 + 1
    return date(year, month, day)


def window(key: str, year: int) -> tuple[date, date]:
    """Erster und letzter Tag des Fests im Jahr `year`."""
    if key == "ostern":
        sunday = easter(year)
        return sunday - timedelta(days=2 + 7), sunday + timedelta(days=1 + 7)  # Karfreitag − 7 … Ostermontag + 7
    if key == "sonnenwende":
        return date(year, 6, 14), date(year, 6, 28)
    if key == "herbstfest":
        return date(year, 10, 24), date(year, 11, 2)
    if key == "weihnachten":
        return date(year, 12, 20), date(year + 1, 1, 6)
    raise KeyError(key)


def active(d: date) -> dict | None:
    """Fest, das am Tag d läuft: {key, name, glyph, year, start, end} oder None."""
    for key, meta in FESTIVALS.items():
        for year in (d.year, d.year - 1):
            start, end = window(key, year)
            if start <= d <= end:
                return {"key": key, **meta, "year": year, "start": start.isoformat(), "end": end.isoformat()}
    return None


def season(d: date) -> dict:
    """Meteorologische Jahreszeit mit Fensterschlüssel (Winter gehört zum Jahr seines Dezembers)."""
    m = d.month
    key = "winter" if m in (12, 1, 2) else "fruehling" if m in (3, 4, 5) else "sommer" if m in (6, 7, 8) else "herbst"
    year = d.year - 1 if m in (1, 2) else d.year
    return {"key": key, "name": SEASONS[key], "year": year}
