"""Heldenreise · Klassen 2.0 (docs/hero-classes-concept.md).

Zwei Achsen aus den Trainings-EP der letzten 90 Tage:
- x = Ausdauer-EP ÷ Trainings-EP (Kraft ↔ Hybrid ↔ Ausdauer),
- y = Intensität: x·min(1, e/0,40) + (1−x)·min(1, k/1,0) mit e = harte Ausdauer-Minuten (Z3–4)
  ÷ alle Ausdauer-Minuten und k = Arbeitssätze mit RPE ≥ 9,5 ÷ alle Arbeitssätze.

Die natürliche Neigung („Affinität“) wird sonntags ausgewertet. Grenzen haben ein Band
(±3 Pkt. auf x, ±0,05 auf y), eine neue Klasse muss zwei Auswertungen in Folge halten.
Der Zustand wird nie gespeichert: `replay` spielt die Wochen ab dem ersten Tag neu ab.
"""
from __future__ import annotations

from datetime import date, timedelta

import pandas as pd

WINDOW_DAYS = 90
KRIEGER_SHARE = 0.35      # x bis hier = Kraft-Spalte
JAEGER_SHARE = 0.65       # x ab hier = Ausdauer-Spalte
X_BAND = 0.03             # Hysterese: Jäger ab 0,68, raus unter 0,62; Krieger ab 0,32, raus über 0,38
J_IN, J_OUT = round(JAEGER_SHARE + X_BAND, 6), round(JAEGER_SHARE - X_BAND, 6)
K_IN, K_OUT = round(KRIEGER_SHARE - X_BAND, 6), round(KRIEGER_SHARE + X_BAND, 6)
INTENSITY = 0.45          # y ab hier = intensiv
Y_BAND = 0.05
E_REF = 0.40              # e/0,40: 20 % harte Minuten → 0,5
K_REF = 1.0               # k/1,0: 50 % Sätze am Versagen → 0,5
HARD_RPE = 9.5
HOLD_WEEKS = 2            # neue Klasse muss so viele Auswertungen in Folge halten
MIN_SESSIONS = 6          # weniger Einheiten in 90 T → Mönch
MONK_EXIT_SESSIONS = 8    # raus aus Mönch erst ab 8 Einheiten …
MONK_EXIT_RATIO = 1.1     # … und Training ≥ 1,1 × Alltag
SHAMAN_IN = 0.20          # Schamane wählbar, wenn Lauf, Rad und Kraft je ≥ 20 % der Trainings-EP …
SHAMAN_OUT = 0.15         # … und bleibt wählbar bis unter 15 %

# Offizielle WoW-Klassenfarben.
CLASSES = {
    "krieger": {"label": "Krieger", "color": "#c69b6d", "cell": ("kraft", "grundlage"),
                "desc": "Kraft dominiert dein Training, kontrolliert mit Reserve."},
    "todesritter": {"label": "Todesritter", "color": "#c41e3a", "cell": ("kraft", "intensiv"),
                    "desc": "Kraft dominiert, viele Sätze bis ans Versagen."},
    "druide": {"label": "Druide", "color": "#ff7c0a", "cell": ("hybrid", "grundlage"),
               "desc": "Kraft und Ausdauer halten sich die Waage, überwiegend ruhig."},
    "paladin": {"label": "Paladin", "color": "#f48cba", "cell": ("hybrid", "intensiv"),
                "desc": "Kraft und Ausdauer halten sich die Waage, mit viel Härte."},
    "jaeger": {"label": "Jäger", "color": "#aad372", "cell": ("ausdauer", "grundlage"),
               "desc": "Ausdauer dominiert, überwiegend locker in Zone 1–2."},
    "schurke": {"label": "Schurke", "color": "#fff468", "cell": ("ausdauer", "intensiv"),
                "desc": "Ausdauer dominiert, viel Tempo in Zone 3–4."},
    "moench": {"label": "Mönch", "color": "#00ff98", "cell": None,
               "desc": "Alltagsbewegung trägt dich – wenig gezieltes Training."},
    "schamane": {"label": "Schamane", "color": "#0070dd", "cell": None,
                 "desc": "Laufen, Rad und Kraft in einem – wählbar, wenn alle drei mittragen."},
}
GRID = {v["cell"]: k for k, v in CLASSES.items() if v["cell"]}
COLS = ["kraft", "hybrid", "ausdauer"]
ROWS = ["grundlage", "intensiv"]


# --- Tageswerte ------------------------------------------------------------------------------
def day_stats(daily: dict[date, dict], runs: pd.DataFrame, rides: pd.DataFrame | None = None,
              workouts: pd.DataFrame | None = None) -> dict[date, dict]:
    """Je Tag EP je Quelle (aus dem EP-Buch), Ausdauer-Minuten (hart = Zone ≥ 2, also Z3–4 bzw.
    Coggan ≥ 3), Einheiten und Arbeitssätze (hart = RPE ≥ 9,5; ohne RPE = locker)."""
    out = {d: {"laufen": float(v.get("laufen", 0.0)), "rad": float(v.get("rad", 0.0)), "kraft": float(v.get("kraft", 0.0)),
               "alltag": float(v.get("alltag", 0.0)), "sessions": 0, "end_min": 0.0, "hard_min": 0.0,
               "sets": 0.0, "hard_sets": 0.0, "kraft_sessions": 1 if v.get("kraft", 0.0) > 0 else 0}
           for d, v in daily.items()}

    def blank():
        return {"laufen": 0.0, "rad": 0.0, "kraft": 0.0, "alltag": 0.0, "sessions": 0, "end_min": 0.0,
                "hard_min": 0.0, "sets": 0.0, "hard_sets": 0.0, "kraft_sessions": 0}

    for df in (runs, rides):
        if df is None or df.empty:
            continue
        for r in df.itertuples():
            s = out.setdefault(r.day, blank())
            minutes = float(r.dur_min) if pd.notna(r.dur_min) else 0.0
            s["sessions"] += 1
            s["end_min"] += minutes
            if r.zone is not None and pd.notna(r.zone) and r.zone >= 2:
                s["hard_min"] += minutes
    if workouts is not None and not workouts.empty:
        for w in workouts.itertuples():
            s = out.setdefault(w.day, blank())
            s["sets"] += float(w.sets or 0)
            s["hard_sets"] += float(getattr(w, "hard_sets", 0) or 0)
    for s in out.values():  # Krafttage als Einheiten wie bisher (je Tag mit Kraft-EP eine)
        s["sessions"] += s["kraft_sessions"]
    return out


def window(stats: dict[date, dict], d: date) -> dict:
    """Summen über das 90-Tage-Fenster bis einschließlich d."""
    start = d - timedelta(days=WINDOW_DAYS - 1)
    w = {"from": start, "to": d, "laufen": 0.0, "rad": 0.0, "kraft": 0.0, "alltag": 0.0, "sessions": 0,
         "end_min": 0.0, "hard_min": 0.0, "sets": 0.0, "hard_sets": 0.0}
    for day, s in stats.items():
        if start <= day <= d:
            for k in ("laufen", "rad", "kraft", "alltag", "sessions", "end_min", "hard_min", "sets", "hard_sets"):
                w[k] += s[k]
    return w


def axes(w: dict) -> dict:
    """x, y und ihre Bausteine für ein Fenster (x/y None ohne Trainings-EP)."""
    endurance = w["laufen"] + w["rad"]
    training = endurance + w["kraft"]
    x = endurance / training if training > 0 else None
    e = w["hard_min"] / w["end_min"] if w["end_min"] > 0 else 0.0
    k = w["hard_sets"] / w["sets"] if w["sets"] > 0 else 0.0
    y = x * min(1.0, e / E_REF) + (1 - x) * min(1.0, k / K_REF) if x is not None else None
    parts = {s: (w[s] / training if training > 0 else 0.0) for s in ("laufen", "rad", "kraft")}
    return {"x": x, "y": y, "e": e, "k": k, "training": training, "endurance": endurance, "parts": parts}


def _col(x: float, prev: str | None) -> str:
    x = round(x, 6)  # 0,32 aus 320 ÷ 1.000 darf nicht an einer Rundung scheitern
    if prev == "ausdauer":
        return "ausdauer" if x >= J_OUT else "kraft" if x <= K_IN else "hybrid"
    if prev == "kraft":
        return "kraft" if x <= K_OUT else "ausdauer" if x >= J_IN else "hybrid"
    if prev == "hybrid":
        return "ausdauer" if x >= J_IN else "kraft" if x <= K_IN else "hybrid"
    return "ausdauer" if x >= JAEGER_SHARE else "kraft" if x <= KRIEGER_SHARE else "hybrid"


def _row(y: float, prev: str | None) -> str:
    y = round(y, 6)
    if prev == "intensiv":
        return "intensiv" if y >= round(INTENSITY - Y_BAND, 6) else "grundlage"
    if prev == "grundlage":
        return "intensiv" if y >= round(INTENSITY + Y_BAND, 6) else "grundlage"
    return "intensiv" if y >= INTENSITY else "grundlage"


def raw_class(w: dict) -> str:
    """Klasse ohne Band und ohne Haltepflicht (zum Vergleich: „roh“)."""
    return candidate(w, None)


def candidate(w: dict, prev: str | None) -> str:
    """Klasse für dieses Fenster, ausgehend von der bisher bestätigten Klasse `prev` (Hysterese)."""
    a = axes(w)
    training, alltag, sessions = a["training"], w["alltag"], w["sessions"]
    if prev == "moench":
        if training <= 0 or sessions < MONK_EXIT_SESSIONS or training < MONK_EXIT_RATIO * alltag:
            return "moench"
        prev = None  # raus aus dem Mönch: Zelle ohne Band
    elif training <= 0 or sessions < MIN_SESSIONS or alltag > training:
        return "moench"
    cell = CLASSES[prev]["cell"] if prev in CLASSES else None
    return GRID[(_col(a["x"], cell[0] if cell else None), _row(a["y"], cell[1] if cell else None))]


def shaman_ok(parts: dict, prev: bool) -> bool:
    need = SHAMAN_OUT if prev else SHAMAN_IN
    return all(parts[s] >= need for s in ("laufen", "rad", "kraft"))


def _sundays(first: date, today: date) -> list[date]:
    d = first + timedelta(days=(6 - first.weekday()))
    out = []
    while d <= today:
        out.append(d)
        d += timedelta(days=7)
    return out


def replay(stats: dict[date, dict], today: date) -> list[dict]:
    """Wöchentlicher Replay ab dem ersten Tag: je Sonntag Rohwerte, Kandidat und bestätigte Klasse.
    Ohne abgeschlossenen Sonntag gilt eine Auswertung am heutigen Tag als Start."""
    if not stats:
        return []
    first = min(stats)
    points = _sundays(first, today) or [today]
    out, confirmed, pending, held, shaman = [], None, None, 0, False
    for d in points:
        w = window(stats, d)
        a = axes(w)
        cand = candidate(w, confirmed)
        if confirmed is None:
            confirmed = cand
        elif cand == confirmed:
            pending, held = None, 0
        elif cand == pending:
            held += 1
            if held >= HOLD_WEEKS:
                confirmed, pending, held = cand, None, 0
        else:
            pending, held = cand, 1
            if held >= HOLD_WEEKS:
                confirmed, pending, held = cand, None, 0
        shaman = shaman_ok(a["parts"], shaman)
        out.append({"date": d, "x": a["x"], "y": a["y"], "e": a["e"], "k": a["k"], "raw": raw_class(w),
                    "candidate": cand, "class": confirmed, "pending": pending, "shaman_ok": shaman})
    return out


def affinity(rep: list[dict]) -> dict | None:
    """Letzte Auswertung (Stand der natürlichen Neigung)."""
    return rep[-1] if rep else None
