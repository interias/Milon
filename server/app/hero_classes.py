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


# --- Wahl, Bonus, Umskillen (Paket 3) --------------------------------------------------------
BONUS = 0.10              # reine Klassen auf passende Einheiten
HYBRID_BONUS = 0.06       # Druide, Paladin, Schamane
ROLE_CAP = 0.15           # Klasse + Fokus zusammen je Einheit (Ausrüstung hat ihren eigenen Deckel)
RESONANCE = 0.15          # Wahl = Neigung: Chance auf +1 Qualität für Slot 1 der Wochentruhe
REUE_DAYS = 7             # so lange ist eine Wahl gratis zurücknehmbar
COOLDOWN_DAYS = 28        # danach Abklingzeit ab dem letzten Wechsel …
PRICES_G = [10, 20, 50]   # … und Gold je bezahltem Wechsel
PRICE_DECAY_DAYS = 90     # je 90 Tage ohne Wechsel eine Preisstufe tiefer
COPPER_PER_GOLD = 10_000
SELECTABLE = ["krieger", "todesritter", "druide", "paladin", "jaeger", "schurke", "schamane", "moench"]

BONUS_TEXT = {
    "krieger": "+10 % EP auf Kraftsätze mit RPE ≤ 9",
    "todesritter": "+10 % EP auf Kraftsätze mit RPE ≥ 9,5",
    "druide": "+6 % EP auf Läufe/Fahrten in Zone 1–2 und Kraftsätze RPE ≤ 9, in Wochen mit Kraft und Ausdauer",
    "paladin": "+6 % EP auf Läufe/Fahrten in Zone 3–4 und Kraftsätze RPE ≥ 9,5, in Wochen mit Kraft und Ausdauer",
    "jaeger": "+10 % EP auf Läufe und Fahrten in Zone 1–2",
    "schurke": "+10 % EP auf Läufe und Fahrten in Zone 3–4",
    "moench": "+10 % EP auf Alltagsbewegung",
    "schamane": "+6 % EP auf alle Einheiten in Wochen mit Lauf, Fahrt und Kraft",
}


class ChoiceBlocked(Exception):
    """Wahl gerade nicht möglich (Abklingzeit, zu wenig Gold, Klasse nicht freigeschaltet)."""


def _zone(unit):
    z = getattr(unit, "zone", None)
    return None if z is None or pd.isna(z) else int(z)


def _hard_frac(unit) -> float:
    sets = float(getattr(unit, "sets", 0) or 0)
    hard = float(getattr(unit, "hard_sets", 0) or 0)
    return min(1.0, hard / sets) if sets > 0 else 0.0


def bonus_pct(cls: str | None, kind: str, unit, week: dict) -> float:
    """Klassenbonus (Anteil) für eine Einheit. kind: lauf | rad | kraft | alltag.
    week: {"lauf", "rad", "kraft"} = gab es diese Art in der ISO-Woche (für Hybride und Schamane)."""
    if not cls:
        return 0.0
    endurance = kind in ("lauf", "rad")
    z = _zone(unit) if endurance else None
    hard = _hard_frac(unit) if kind == "kraft" else 0.0
    both = week.get("kraft") and (week.get("lauf") or week.get("rad"))
    if cls == "krieger":
        return BONUS * (1 - hard) if kind == "kraft" else 0.0
    if cls == "todesritter":
        return BONUS * hard if kind == "kraft" else 0.0
    if cls == "jaeger":
        return BONUS if endurance and z is not None and z <= 1 else 0.0
    if cls == "schurke":
        return BONUS if endurance and z is not None and z >= 2 else 0.0
    if cls in ("druide", "paladin"):
        if not both:
            return 0.0
        if kind == "kraft":
            return HYBRID_BONUS * ((1 - hard) if cls == "druide" else hard)
        if endurance and z is not None and (z <= 1) == (cls == "druide"):
            return HYBRID_BONUS
        return 0.0
    if cls == "schamane":
        return HYBRID_BONUS if kind in ("lauf", "rad", "kraft") and week.get("lauf") and week.get("rad") and week.get("kraft") else 0.0
    if cls == "moench":
        return BONUS if kind == "alltag" else 0.0
    return 0.0


def role_pct(class_pct: float, focus_pct: float) -> float:
    """Klassenanteil, der neben dem Fokus noch unter den Rollen-Deckel passt."""
    return max(0.0, min(class_pct, ROLE_CAP - focus_pct))


def active(hist: list[dict], d: date):
    value = None
    for h in hist:
        if h["from"] <= d.isoformat():
            value = h["value"]
    return value


def quote(hist: list[dict], today: date) -> dict:
    """Was kostet ein Wechsel heute? first = erste Wahl, reue = gratis Rücknahme, sonst Abklingzeit + Gold."""
    if not hist:
        return {"first": True, "free": True, "gold": 0, "reue_until": None, "cooldown_until": None, "blocked": False}
    last = hist[-1]
    anchor = date.fromisoformat(last.get("anchor", last["from"]))
    reue_until = anchor + timedelta(days=REUE_DAYS - 1)
    cooldown_until = date.fromisoformat(last["from"]) + timedelta(days=COOLDOWN_DAYS)
    if today <= reue_until:
        return {"first": False, "free": True, "gold": 0, "reue_until": reue_until.isoformat(),
                "cooldown_until": None, "blocked": False}
    paid = sum(1 for h in hist if h.get("gold", 0) > 0)
    decay = (today - date.fromisoformat(last["from"])).days // PRICE_DECAY_DAYS
    tier = max(0, paid - decay)
    return {"first": False, "free": False, "gold": PRICES_G[min(tier, len(PRICES_G) - 1)],
            "reue_until": None, "cooldown_until": cooldown_until.isoformat(), "blocked": today < cooldown_until}


def change(hist: list[dict], value: str | None, today: date, affinity: str, shaman_ok: bool,
           balance_copper: int) -> list[dict]:
    """Neue Historie nach einem Wechsel. KeyError = unbekannt, ChoiceBlocked = gerade nicht möglich."""
    if value is not None and value not in SELECTABLE:
        raise KeyError(value)
    if value == "schamane" and not shaman_ok:
        raise ChoiceBlocked("Schamane braucht Laufen, Rad und Kraft mit je mindestens 20 % deiner Trainings-EP.")
    if value == "moench" and affinity != "moench":
        raise ChoiceBlocked("Mönch kannst du nur wählen, wenn deine Neigung Mönch ist.")
    if active(hist, today) == value and hist:
        raise ChoiceBlocked("Diese Klasse ist schon gewählt.")
    q = quote(hist, today)
    if q["blocked"]:
        raise ChoiceBlocked(f"Abklingzeit bis {q['cooldown_until']}.")
    gold = 0 if q["free"] or value is None else q["gold"] * COPPER_PER_GOLD
    if gold > balance_copper:
        raise ChoiceBlocked(f"Zu wenig Gold: {q['gold']} g nötig.")
    anchor = hist[-1].get("anchor", hist[-1]["from"]) if hist and q["free"] and not q["first"] else today.isoformat()
    same_day = [h for h in hist if h["from"] == today.isoformat()]
    keep_gold = sum(h.get("gold", 0) for h in same_day)  # am selben Tag ersetzt: bereits Bezahltes bleibt bezahlt
    out = [h for h in hist if h["from"] != today.isoformat()]
    out.append({"from": today.isoformat(), "value": value, "gold": gold + keep_gold, "anchor": anchor})
    return out


def spent_copper(hist: list[dict]) -> int:
    return sum(int(h.get("gold", 0)) for h in hist)


# --- Meisterschaft (Paket 6) -----------------------------------------------------------------
MASTERY_RANKS = [2000, 5000, 9000, 14000, 20000, 27000, 35000, 44000, 54000, 65000]
MASTERY_REWARDS = {3: "Titel", 6: "Rahmen", 10: "Aura"}   # rein kosmetisch
MASTERY_TITLES = {"krieger": "Waffenmeister", "todesritter": "Runenfürst", "druide": "Erzdruide",
                  "paladin": "Lichtbringer", "jaeger": "Meisterjäger", "schurke": "Schattenklinge",
                  "schamane": "Sturmrufer", "moench": "Großmeister der Stille"}


def full_bonus(cls: str) -> float:
    return HYBRID_BONUS if cls in ("druide", "paladin", "schamane") else BONUS


def match_frac(cls: str | None, kind: str, unit, week: dict) -> float:
    """Wie weit passt eine Einheit zur Klasse (0..1)? Grundlage der Meisterschafts-EP."""
    return bonus_pct(cls, kind, unit, week) / full_bonus(cls) if cls else 0.0


def mastery_rank(xp: float) -> dict:
    rank = sum(1 for t in MASTERY_RANKS if xp >= t)
    floor = MASTERY_RANKS[rank - 1] if rank else 0
    nxt = MASTERY_RANKS[rank] if rank < len(MASTERY_RANKS) else None
    return {"rank": rank, "xp": round(xp), "floor": floor, "next": nxt,
            "progress": round((xp - floor) / (nxt - floor), 3) if nxt else 1.0}


def mastery_view(xp_by_class: dict[str, float], chosen: str | None) -> dict:
    """Meisterschaft je Klasse (Fortschritt bleibt beim Wechsel erhalten) + Belohnungen der gewählten."""
    classes = []
    for k in SELECTABLE:
        r = mastery_rank(xp_by_class.get(k, 0.0))
        classes.append({"key": k, "label": CLASSES[k]["label"], "color": CLASSES[k]["color"], **r,
                        "title": MASTERY_TITLES[k], "rewards": [{"rank": n, "kind": v, "earned": r["rank"] >= n}
                                                                 for n, v in MASTERY_REWARDS.items()]})
    cur = next((c for c in classes if c["key"] == chosen), None)
    return {"ranks": MASTERY_RANKS, "classes": classes, "current": cur,
            "frame": bool(cur and cur["rank"] >= 6), "aura": bool(cur and cur["rank"] >= 10)}
