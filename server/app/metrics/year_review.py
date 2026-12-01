"""Jahresrückblick (Seite /jahr): Story-Karten, Album und Plakat eines Kalenderjahres.

Alles live aus der Metrik-Schicht, Texte aus Vorlagen (kein LLM). Regeln (Entscheidung User 2026-12-01):
- Jede Kennzahl erscheint nur, wenn genug Daten da sind; leere Kapitel fallen weg. Lückenhafte Jahre nennen
  den Beginn der Erfassung.
- Verglichen wird mit dem Vorjahr nur im selben Kalenderfenster, in dem beide Jahre Daten haben.
- Keine Orte, Koordinaten oder Garmin-Titel. Karten mit Gewicht oder Essen tragen `private`, sie werden nie
  ohne ausdrückliche Bestätigung geteilt.
- Läufe kommen aus `running._runs` (Dubletten und unplausible Distanzen sind dort gefiltert), Tonnen ohne
  Aufwärmsätze.
"""
from __future__ import annotations

import math
import re
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

import pandas as pd

from ..config import settings
from ..data_cache import cached
from ..db import engine

SPORTS = {"run": "Laufen", "gym": "Kraft", "ride": "Rad", "pad": "Laufband"}
MONTHS = ("Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober",
          "November", "Dezember")
SHORT = ("Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez")
WEEKDAYS = ("Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag")
TRAINING_MIN = 15       # ab so vielen Minuten zählt ein Tag als Trainingstag
STEP_GOAL = 10_000
ELEPHANT_T = 6          # afrikanischer Elefant
MARATHON_KM = 42.195
GYM_MAX_MIN = 150       # vergessene, nie beendete Workouts kappen
MIN_OVERLAP_DAYS = 28   # so viele gemeinsame Tage braucht ein Vorjahresvergleich
COFFEE = re.compile(r"kaffee|coffee|cappuccino|espresso|latte macchiato", re.I)
INGREDIENT = re.compile(r"zucker|\böl\b|rapsöl|olivenöl|salz|milch|mandel|wasser|süßstoff", re.I)


def _today() -> date:
    return datetime.now(ZoneInfo(settings.timezone)).date()


def _safe(read, default=None):
    try:
        return read()
    except Exception:  # noqa: BLE001 -- eine fehlende Quelle kürzt nur ihr Kapitel
        return pd.DataFrame() if default is None else default


def _sql(query: str, dates: list[str]) -> pd.DataFrame:
    with engine.connect() as con:
        return pd.read_sql(query, con, parse_dates=dates)


# --- Text-Helfer -----------------------------------------------------------------------------------------

def _n(value: float, digits: int = 0) -> str:
    return f"{value:,.{digits}f}".replace(",", "\x00").replace(".", ",").replace("\x00", ".")


def _kg(value: float) -> str:
    return _n(value, 0 if float(value).is_integer() else 1)


def _hm(minutes: float) -> str:
    total = round(minutes)
    return f"{total // 60}:{total % 60:02d}"


def _clock(seconds: float) -> str:
    total = round(seconds)
    h, rest = divmod(total, 3600)
    return f"{h}:{rest // 60:02d}:{rest % 60:02d}" if h else f"{rest // 60}:{rest % 60:02d}"


def _d(day: date) -> str:
    return f"{day.day}. {MONTHS[day.month - 1]}"


def _ds(day: date) -> str:
    return f"{day.day}. {SHORT[day.month - 1]}"


def _days(count: int) -> str:
    return f"{count} Tag" if count == 1 else f"{count} Tage"


def _signed(value: float) -> str:
    return f"{'+' if value >= 0 else '−'}{_n(abs(value), 1)}"


# --- Laden -----------------------------------------------------------------------------------------------

def _with_day(df: pd.DataFrame, column: str = "started_at") -> pd.DataFrame:
    if df is None or df.empty or column not in df:
        return pd.DataFrame()
    df = df.copy()
    df[column] = pd.to_datetime(df[column])
    df["day"] = df[column].dt.date
    return df


def _load() -> dict:
    from . import cycling, health, running

    def table(query: str, dates: list[str]) -> pd.DataFrame:
        return _with_day(_safe(lambda: _sql(query, dates)), dates[0])

    workouts = table("SELECT id, started_at, ended_at, source FROM workouts", ["started_at", "ended_at"])
    if not workouts.empty:
        length = (workouts["ended_at"] - workouts["started_at"]).dt.total_seconds() / 60
        workouts["min"] = length.clip(0, GYM_MAX_MIN).fillna(0)
    sets = table("SELECT w.started_at, s.exercise, s.exercise_template_id, s.weight_kg, s.reps FROM workout_sets s "
                 "JOIN workouts w ON w.id = s.workout_id WHERE COALESCE(s.set_type, '') != 'warmup' "
                 "AND s.weight_kg > 0 AND s.reps > 0", ["started_at"])
    if not sets.empty:
        sets["t"] = sets["weight_kg"] * sets["reps"] / 1000
    indoor = _with_day(_safe(cycling.indoor_rides))
    if not indoor.empty:
        indoor["min"] = indoor["duration_seconds"] / 60
    pad = table("SELECT started_at, moving_s, distance_m FROM walkpad_sessions", ["started_at"])
    if not pad.empty:
        pad["min"] = pad["moving_s"] / 60
    steps = _safe(health._steps)
    if not steps.empty:
        steps = steps.assign(day=pd.to_datetime(steps["day"]).dt.date)
    nights = table("SELECT started_at, ended_at, asleep_minutes, source FROM sleep_sessions WHERE main_sleep = 1 "
                   "AND asleep_minutes >= 180", ["started_at", "ended_at"])
    if not nights.empty:  # je Nacht eine Quelle, Garmin vor dem Health-Connect-Spiegel
        nights["day"] = nights["ended_at"].dt.date
        nights = nights.sort_values("source").drop_duplicates("day")
    sick = table("SELECT day AS at FROM checkins WHERE sick = 1", ["at"])
    return {
        "runs": _with_day(_safe(running._runs)), "workouts": workouts, "sets": sets, "indoor": indoor,
        "outdoor": _with_day(_safe(health._rides)), "pad": pad, "steps": steps, "nights": nights,
        "sick": set() if sick.empty else set(sick["day"]),
        "efforts": table("SELECT distance_m, seconds, started_at FROM run_best_efforts", ["started_at"]),
        # langsame Riesenstrecken, die running._runs bewusst nicht als Lauf wertet
        "treks": table("SELECT started_at, ended_at, distance_km FROM exercise_sessions WHERE exercise_type = 33 "
                       "AND distance_km >= 15", ["started_at", "ended_at"]),
        "weight": table("SELECT measured_at, weight_kg FROM body_measurements WHERE weight_kg > 0", ["measured_at"]),
        "food": table("SELECT eaten_at, description, kcal, protein_g, source FROM nutrition_entries", ["eaten_at"]),
        "photos": table("SELECT taken_on, front FROM progress_entries WHERE front IS NOT NULL", ["taken_on"]),
    }


def _day_minutes(data: dict) -> dict[date, dict]:
    """Je Tag Minuten je Sport und Schritte."""
    out: dict[date, dict] = {}
    for sport, frame, column in (("run", "runs", "dur_min"), ("gym", "workouts", "min"), ("ride", "indoor", "min"),
                                 ("ride", "outdoor", "dur_min"), ("pad", "pad", "min")):
        df = data[frame]
        if df.empty:
            continue
        for day, value in df.groupby("day")[column].sum().items():
            cell = out.setdefault(day, {})
            cell[sport] = cell.get(sport, 0.0) + float(value)
    if not data["steps"].empty:
        for day, value in zip(data["steps"]["day"], data["steps"]["steps"]):
            out.setdefault(day, {})["steps"] = int(value)
    return out


def _minutes(cell: dict) -> float:
    return sum(cell.get(k, 0.0) for k in SPORTS)


def _trained(cell: dict) -> bool:
    return _minutes(cell) >= TRAINING_MIN


def _in(df: pd.DataFrame, start: date, end: date) -> pd.DataFrame:
    return df if df.empty else df[(df["day"] >= start) & (df["day"] <= end)]


# --- Auswertungen ----------------------------------------------------------------------------------------

def _streak(cells: dict[date, dict], start: date, end: date, sick: set[date], hit) -> dict:
    """Längste Serie und längste Pause; Krankheitstage pausieren beide (zählen nicht, brechen nicht)."""
    best = cur = gap = worst = 0
    best_end = gap_end = None
    d = start
    while d <= end:
        if d not in sick:
            if hit(cells.get(d, {})):
                cur, gap = cur + 1, 0
            else:
                cur, gap = 0, gap + 1
            if cur > best:
                best, best_end = cur, d
            if gap > worst:
                worst, gap_end = gap, d
        d += timedelta(days=1)
    return {"best": best, "best_end": best_end, "gap": worst, "gap_end": gap_end}


def _gains(sets: pd.DataFrame, min_days: int = 15) -> list[dict]:
    """Übungen mit gestiegenem Arbeitsgewicht (Median der ersten gegen die letzten 5 Trainingstage)."""
    if sets.empty:
        return []
    out = []
    key = sets["exercise_template_id"].where(sets["exercise_template_id"].notna(), sets["exercise"])
    for _, g in sets.groupby(key):
        top = g.groupby("day")["weight_kg"].max().sort_index()
        if len(top) < min_days:
            continue
        jump = top.diff()
        # Ein Sprung von >= 25 kg und >= 30 % zwischen zwei Einheiten ist eine andere Zählweise
        # (z. B. Beinpresse plötzlich mit 53-kg-Schlitten), keine Kraft.
        if ((jump >= 25) & (jump >= 0.3 * top.shift())).any():
            continue
        a, b = float(top.iloc[:5].median()), float(top.iloc[-5:].median())
        if b > a:
            out.append({"name": g.sort_values("day")["exercise"].iloc[-1].strip(), "from": a, "to": b, "pct": b / a - 1})
    return sorted(out, key=lambda r: -r["pct"])


def _months(df: pd.DataFrame, column: str) -> list[float]:
    grouped = df.groupby(pd.to_datetime(df["day"]).dt.month)[column].sum()
    return [round(float(grouped.get(m, 0.0)), 1) for m in range(1, 13)]


def _index_span(start: date, end: date) -> tuple[int, int] | None:
    """Gesamtstärke am Anfang und Ende des Zeitraums (drift-freier Monatsanker)."""
    from . import strength
    series = (_safe(lambda: strength.strength_index("12m"), {}) or {}).get("series") or []
    part = [s["anchor"] for s in series if start.isoformat() <= s["week"] <= end.isoformat()]
    before = [s["anchor"] for s in series if s["week"] < start.isoformat()]
    if len(part) < 8:
        return None
    return round(before[-1] if before else part[0]), round(part[-1])


def _shift(day: date, year: int) -> date:
    try:
        return day.replace(year=year)
    except ValueError:  # 29. Februar
        return date(year, 2, 28)


def _window(data: dict, year: int, end: date) -> dict:
    """Gleiche Kalenderfenster beider Jahre; je Kennzahl nur der Abschnitt, in dem beide Daten haben."""
    out = {}
    prev_end = _shift(end, year - 1)
    for key in ("runs", "steps", "workouts", "sets"):
        last = _in(data[key], date(year - 1, 1, 1), prev_end)
        now = _in(data[key], date(year, 1, 1), end)
        if last.empty or now.empty:
            continue
        # Beginn der Erfassung insgesamt; Schwankungen im Jahr selbst gehören zum Vergleich
        first = max(data[key]["day"].min(), date(year - 1, 1, 1))
        begin = _shift(first, year)
        if (end - begin).days < MIN_OVERLAP_DAYS:
            continue
        out[key] = {"start": begin, "prev": _in(last, first, prev_end), "now": _in(now, begin, end)}
    return out


def _type(minutes: dict[str, float]) -> tuple[str, str, list]:
    total = sum(minutes.values()) or 1
    share = {k: v / total for k, v in minutes.items() if v > 0}
    top = max(share, key=share.get)
    strong = [k for k, v in share.items() if v >= 0.05]
    bars = [[SPORTS[k], round(share[k] * 100)] for k in SPORTS if share.get(k, 0) >= 0.005]
    if share[top] >= 0.75:
        name = {"gym": "Die Eisenkraft", "run": "Der Dauerlauf", "ride": "Das Pedalherz", "pad": "Der Dauerschritt"}[top]
        return name, "Ein Sport, voller Einsatz.", bars
    if len(strong) >= 3:
        return "Der Hybrid", f"{'Drei' if len(strong) == 3 else 'Vier'} Sportarten, und {SPORTS[top]} liegt vorn.", bars
    return "Das Doppel", "Zwei Sportarten, die sich ergänzen.", bars


# --- Rückblick -------------------------------------------------------------------------------------------

@cached
def review(year: int | None = None) -> dict:
    """Kompletter Rückblick. Ohne Jahr: das laufende, im Januar das gerade beendete."""
    today = _today()
    data = _load()
    cells = _day_minutes(data)
    years = sorted({d.year for d, c in cells.items() if _minutes(c) > 0 and d <= today})
    if year is None and years:
        year = today.year - 1 if today.month == 1 else today.year
        if year not in years:
            year = years[-1]
    if year not in years:
        return {"year": None, "years": years}
    return _Review(data, cells, year, today).build(years)


class _Review:
    """Baut die Kapitel eines Jahres; jedes hängt seine Karten, Awards und Album-Abschnitte an."""

    def __init__(self, data: dict, cells: dict[date, dict], year: int, today: date):
        self.data, self.year, self.today = data, year, today
        self.ongoing = year == today.year
        self.jan1 = date(year, 1, 1)
        self.end = today if self.ongoing else date(year, 12, 31)
        self.start = max(self.jan1, min(d for d, c in cells.items() if _minutes(c) > 0))
        self.partial = self.start > self.jan1
        self.cells = {d: c for d, c in cells.items() if self.jan1 <= d <= self.end}
        self.train = {d: c for d, c in self.cells.items() if _minutes(c) > 0}
        self.minutes = {k: sum(c.get(k, 0.0) for c in self.train.values()) for k in SPORTS}
        self.hours = sum(self.minutes.values()) / 60
        self.span = (self.end - self.start).days + 1
        self.trained = sum(_trained(c) for c in self.train.values())
        # heute ist noch offen: zählt mit, wenn schon trainiert, bricht aber keine Serie
        open_today = self.ongoing and not _trained(self.cells.get(today, {}))
        self.closed = today - timedelta(days=1) if open_today else self.end
        self.streak = _streak(self.cells, self.start, self.closed, data["sick"], _trained)
        for key in ("runs", "sets", "workouts", "steps", "pad", "nights", "efforts", "treks"):
            setattr(self, key, _in(data[key], self.jan1, self.end))
        self.window = _window(data, year, self.end)
        self.cards: list[dict] = []
        self.awards: list[dict] = []
        self.timeline: list[tuple[date, str]] = []
        self.poster: list[list[str]] = []
        self.more: list[list] = []
        self.sections: dict = {"private": []}

    def card(self, color, title, *, number=None, unit=None, text="", foot="", figure=None, rows=None, bars=None, private=None):
        self.cards.append({"color": color, "title": title, "number": number, "unit": unit, "text": text, "foot": foot,
                           "figure": figure, "rows": rows, "bars": bars, "private": private})

    def award(self, title, value, text, short=None):
        """`short` = Zeile auf der Award-Karte der Story; ohne steht der Award nur im Album."""
        self.awards.append({"title": title, "value": value, "text": text, "short": short})

    def build(self, years: list[int]) -> dict:
        self._opening()
        self._running()
        self._strength()
        self._riding()
        self._everyday()
        self._sleep()
        self._body()
        self._food()
        self._award_list()
        name = self._sport_type()
        self._dents()
        self._outlook()
        self._firsts()
        hero = _safe(_hero, []) if self.ongoing else []
        if hero:
            self.more.append(["Heldenreise", hero])
        self.sections["more"] = self.more
        self.sections["awards"] = [{k: a[k] for k in ("title", "value", "text")} for a in self.awards]
        self.sections["timeline"] = [[_ds(d), text] for d, text in sorted(self.timeline)]
        self.sections["compare"] = _compare(self.window)
        intro = f"Das laufende Jahr, Stand {_d(self.end)}." if self.ongoing else "Das ganze Jahr auf einen Blick."
        if self.partial:
            intro += f" Trainingsdaten gibt es ab {_d(self.start)}, deshalb ist dieser Rückblick kürzer."
        return {"year": self.year, "years": years, "ongoing": self.ongoing, "partial": self.partial,
                "as_of": self.end.isoformat(), "intro": intro, "cards": self.cards, "sections": self.sections,
                "type": name, "poster": self.poster[:6],
                "days": {d.isoformat(): {k: round(v) for k, v in c.items()} for d, c in sorted(self.cells.items())}}

    def _opening(self) -> None:
        lifter = self.minutes["gym"] > 2 * self.minutes["run"]
        self.card("teal", "Das Jahr, in dem alles anfing" if self.partial else "Dein Jahr in einer Zahl",
                  number=_n(self.hours), unit="Stunden in Bewegung",
                  text=f"Das sind {_n(self.hours / 24, 1)} volle Tage am Stück.",
                  foot=f"Erfasst ab {_d(self.start)}" if self.partial else "Kraft, Laufen, Rad und Laufband zusammen",
                  figure="lift" if lifter else "run")
        self.poster.append([f"{_n(self.hours)} h", "in Bewegung"])
        share = self.trained / self.span
        if 0.42 <= share < 0.58:
            text = f"Das ist {'fast ' if share < 0.5 else ''}jeder zweite Tag."
        else:
            text = f"An {_n(share * 10)} von 10 Tagen hast du trainiert."
        if self.streak["best"] >= 2:
            text += f" Die längste Serie lief {self.streak['best']} Tage am Stück, bis zum {_d(self.streak['best_end'])}."
        self.card("paper", "Trainingstage", number=_n(self.trained), unit=f"von {self.span} Tagen", text=text,
                  foot=f"Trainingstag heißt: mindestens {TRAINING_MIN} Minuten")
        self.poster.append([_n(self.trained), "Trainingstage"])

    # --- Laufen ---

    def _efforts(self, metres: int) -> pd.DataFrame:
        """Best-Efforts einer Distanz, nur aus echten Läufen (Wanderungen filtert running._runs heraus)."""
        if self.efforts.empty or self.runs.empty:
            return pd.DataFrame()
        e = self.efforts
        return e[(e["distance_m"] == metres) & e["started_at"].isin(self.runs["started_at"])].sort_values("started_at")

    def _running(self) -> None:
        runs = self.runs
        if len(runs) < 3:
            return
        km, count = float(runs["distance_km"].sum()), len(runs)
        longest = f"{_n(runs['distance_km'].max(), 1)} km"
        ten = int((runs["distance_km"] >= 10).sum())
        text = f"Verteilt auf {count} Läufe."
        marathons = math.floor(km / MARATHON_KM)
        if marathons:
            text = f"So weit wie {marathons} Marathon{'s' if marathons > 1 else ''}, verteilt auf {count} Läufe."
        if ten:
            text += f" {ten} davon {'war' if ten == 1 else 'waren'} mindestens 10 km lang."
        new = self.data["runs"]["day"].min() >= self.jan1
        self.card("run", "Gelaufen", number=_n(km), unit="Kilometer", text=text, figure="run",
                  foot=f"Erster erfasster Lauf: {_d(runs['day'].min())}" if new else f"Längster Lauf: {longest}")
        self.poster.append([f"{_n(km)} km", "gelaufen"])
        facts = [[label, _clock(e["seconds"].min())]
                 for metres, label in ((1000, "1 km"), (5000, "5 km"), (10000, "10 km"), (15000, "15 km"), (20000, "20 km"))
                 if not (e := self._efforts(metres)).empty]
        week = runs.groupby(runs["started_at"].dt.to_period("W-SUN"))["distance_km"].sum().max()
        early = int((runs["started_at"].dt.hour < 9).sum())
        facts += [["Längster Lauf", longest], ["Größte Woche", f"{_n(week, 1)} km"], ["Läufe vor 9 Uhr", f"{early} von {count}"]]
        self.sections["run"] = {"months": _months(runs, "distance_km"), "facts": facts}
        self._best_time(new)

    def _best_time(self, all_runs_this_year: bool) -> None:
        from . import running
        for metres, label in ((10000, "10 Kilometer"), (5000, "5 Kilometer"), (1000, "1 Kilometer")):
            e = self._efforts(metres)
            if e.empty:
                continue
            best, first = e.loc[e["seconds"].idxmin()], e.iloc[0]
            saved = round(first["seconds"]) - round(best["seconds"])
            text = f"Gelaufen am {_d(best['day'])}."
            if saved >= 5:
                text = (f"Im {MONTHS[first['day'].month - 1]} brauchtest du {_clock(first['seconds'])}. "
                        f"Am {_d(best['day'])} warst du {_clock(saved)} Minuten schneller.")
                self.award("Größter Sprung", f"−{_clock(saved)}",
                           f"Minuten auf {label}, vom {_d(first['day'])} bis {_d(best['day'])}.")
            foot = f"Schnellste {label} des Jahres"
            # Das Puls-Modell rechnet über alle Läufe; nur nennen, wenn sie alle in dieses Jahr fallen.
            if all_runs_this_year and len(self.data["runs"]) == len(self.runs):
                trend = (_safe(running.pace_at_hr, {}) or {}).get("trend") or {}
                if trend.get("significant") and trend.get("verdict") == "besser":
                    foot = (f"Bei gleichem Puls {_n(abs(trend['delta_sec_per_km']))} s pro km schneller als im "
                            f"{MONTHS[self.runs['day'].min().month - 1]}")
            self.card("mint", "Die Bestzeit des Jahres", number=_clock(best["seconds"]), unit=f"auf {label}",
                      text=text, foot=foot, figure="run")
            self.poster.append([_clock(best["seconds"]), f"auf {metres // 1000} km"])
            self.timeline.append((best["day"], f"{label} in {_clock(best['seconds'])}"))
            break
        for metres, limit, label in ((10000, 3600, "10 km unter einer Stunde"), (5000, 1800, "5 km unter 30 Minuten")):
            history = self.data["efforts"]
            if history.empty:
                continue
            under = history[(history["distance_m"] == metres) & (history["seconds"] < limit)].sort_values("started_at")
            if not under.empty and self.jan1 <= (day := under.iloc[0]["day"]) <= self.end:
                self.timeline.append((day, f"{label}: {_clock(under.iloc[0]['seconds'])}"))

    # --- Kraft ---

    def _strength(self) -> None:
        from . import strength
        sets = self.sets
        if len(self.workouts) < 5 or sets.empty:
            return
        tons = float(sets["t"].sum())
        self.card("gym", "Bewegt", number=_n(tons), unit="Tonnen Eisen", figure="lift",
                  text=f"So viel wie {_n(tons / ELEPHANT_T)} Elefanten. Verteilt auf {_n(sets['reps'].sum())} Wiederholungen.",
                  foot=f"An {sets['day'].nunique()} Trainingstagen, ohne Aufwärmsätze")
        self.poster.append([f"{_n(tons)} t", "gehoben"])
        gains = _gains(sets)
        records = _safe(lambda: strength.personal_records(20_000, 1_000_000), [])
        prs = sum(r["date"].startswith(str(self.year)) for r in records) if isinstance(records, list) else 0
        index = _index_span(self.start, self.end)
        facts = [[g["name"], f"{_kg(g['from'])} → {_kg(g['to'])} kg"] for g in gains[:4]]
        if prs:
            facts.append(["Neue Bestleistungen", _n(prs)])
        if index:
            facts.append(["Gesamtstärke", f"{index[0]} → {index[1]}"])
        facts.append(["Einheiten", _n(len(self.workouts))])
        self.sections["gym"] = {"months": _months(sets, "t"), "facts": facts}
        if index and index[1] > index[0]:
            pct = f"+{_n((index[1] / index[0] - 1) * 100)} %"
            text = f"Von {index[0]} auf {index[1]} Punkte."
            if gains:
                text += f" Größter Sprung: {gains[0]['name']}, von {_kg(gains[0]['from'])} auf {_kg(gains[0]['to'])} kg."
            self.card("mint", "Stärker geworden", number=pct, unit="Gesamtstärke", text=text, figure="lift",
                      foot=f"{prs} neue Bestleistungen" if prs else "Index über alle Übungen")
        by_day = sets.groupby("day")["t"].sum()
        self.award("Schwerster Gym-Tag", f"{_n(by_day.max(), 1)} t", f"am {_d(by_day.idxmax())}.", f"am {_d(by_day.idxmax())}")

    # --- Rad, Alltag, Schlaf ---

    def _riding(self) -> None:
        all_rides = self.data["indoor"]
        if all_rides.empty:
            return
        all_rides = all_rides[all_rides["distance_km"].fillna(0) > 0]  # ohne Strecke = Aufzeichnung ohne Trainer
        rides = _in(all_rides, self.jan1, self.end)
        if rides.empty:
            return
        hm, km = float(rides["elevation_gain_m"].fillna(0).sum()), float(rides["distance_km"].sum())
        first = all_rides["day"].min()
        new = first >= self.jan1
        text = f"{_n(km)} virtuelle Kilometer auf {len(rides)} Fahrten."
        if new and (same_day := int((rides["day"] == first).sum())) >= 2:
            text += f" Am ersten Tag waren es gleich {same_day}."
            self.award("Kuriosum", f"{same_day} Fahrten", f"auf Zwift am allerersten Tag, dem {_d(first)}.")
        hilly = hm >= 300
        self.card("ride", "Neu dabei: Zwift" if new else "Zwift", number=_n(hm if hilly else km),
                  unit="Höhenmeter im Wohnzimmer" if hilly else "virtuelle Kilometer", text=text,
                  foot=f"Los ging es am {_d(first)}" if new else f"{_n(rides['min'].sum() / 60)} Stunden im Sattel")
        if new:
            self.timeline.append((first, "Erste Fahrt auf Zwift"))
        self.more.append(["Rad und Zwift", [
            ["Zwift-Kilometer", _n(km)], ["Höhenmeter", _n(hm)], ["Geleistete Arbeit", f"{_n(rides['work_kj'].fillna(0).sum())} kJ"],
            ["Höchste Kletterfahrt", f"{_n(rides['elevation_gain_m'].fillna(0).max())} Hm"]]])

    def _everyday(self) -> None:
        steps, pad = self.steps, self.pad
        if len(steps) < 30:
            return
        total, ten = int(steps["steps"].sum()), int((steps["steps"] >= STEP_GOAL).sum())
        millions = total >= 1_000_000
        shown = _n(total / 1e6, 1) if millions else _n(total)
        text = f"{_n(steps['steps'].mean())} am Tag. An {ten} Tagen fünfstellig."
        if not pad.empty:
            text += f" Dazu {_n(pad['min'].sum() / 60)} Stunden auf dem Laufband."
        foot = f"Erfasst an {len(steps)} Tagen"
        if steps["day"].min() > self.jan1 + timedelta(days=7):
            foot = f"Erfasst ab {_d(steps['day'].min())}, {len(steps)} Tage"
        if "steps" in self.window:
            w = self.window["steps"]
            ratio = w["now"]["steps"].mean() / w["prev"]["steps"].mean() - 1
            if ratio >= 0.02:
                foot = f"{_n(ratio * 100)} % mehr pro Tag als im gleichen Zeitraum {self.year - 1}"
        self.card("pad", "Schritte", number=shown, unit="Millionen" if millions else "Schritte", text=text, foot=foot)
        self.poster.append([f"{shown} Mio." if millions else shown, "Schritte"])
        top = steps.loc[steps["steps"].idxmax()]
        self.award("Meiste Schritte", _n(top["steps"]), f"am {_d(top['day'])}.", f"am {_d(top['day'])}")
        row = _streak(self.cells, steps["day"].min(), self.closed, self.data["sick"], lambda c: c.get("steps", 0) >= STEP_GOAL)
        if row["best"] >= 5:
            self.award("Dranbleiben", f"{row['best']} Tage", f"in Folge über 10.000 Schritte, bis zum {_d(row['best_end'])}.")
        weekday = int(steps.groupby(pd.to_datetime(steps["day"]).dt.weekday)["steps"].mean().idxmax())
        facts = [["Schritte", _n(total)], ["Tage ab 10.000", _n(ten)], ["Bester Wochentag", WEEKDAYS[weekday]]]
        if not pad.empty:
            facts.append(["Laufband", f"{_n(pad['distance_m'].sum() / 1000)} km in {_n(pad['min'].sum() / 60)} h"])
        self.more.append(["Alltag", facts])

    def _sleep(self) -> None:
        nights = self.nights
        if len(nights) < 14:
            return
        bed = (nights["started_at"].dt.hour + nights["started_at"].dt.minute / 60 + 12) % 24 - 12  # um Mitternacht
        wake = float((nights["ended_at"].dt.hour + nights["ended_at"].dt.minute / 60).median())
        kind = "Eindeutig Lerche" if wake < 6.5 else "Eher Eule" if wake >= 8 else "Weder Lerche noch Eule"
        best = nights.loc[nights["asleep_minutes"].idxmax()]
        self.card("ink", "Schlaf", number=_hm(nights["asleep_minutes"].mean()), unit="Stunden im Schnitt",
                  text=f"{kind}: meist gegen {_hm(float(bed.median()) % 24 * 60)} Uhr im Bett, gegen {_hm(wake * 60)} Uhr wach. "
                       f"Die längste Nacht hatte {_hm(best['asleep_minutes'])} Stunden.",
                  foot=f"{len(nights)} gemessene Nächte")

    # --- Privat: Körper, Teller ---

    def _body(self) -> None:
        w = _in(self.data["weight"], self.jan1, self.end)
        if w.empty or w["day"].nunique() < 20:
            return
        daily = w.groupby("day")["weight_kg"].mean()
        a = float(daily[daily.index < daily.index.min() + timedelta(days=14)].mean())
        b = float(daily[daily.index > daily.index.max() - timedelta(days=14)].mean())
        waist = _safe(lambda: _waist_span(self.jan1, self.end), [])
        facts = [["Gewicht", f"{_n(a, 1)} → {_n(b, 1)} kg"]]
        text = f"Von {_n(a, 1)} auf {_n(b, 1)} kg."
        if waist:
            facts.append(["Taille", f"{_kg(waist[0])} → {_kg(waist[1])} cm"])
            text += f" Taille von {_kg(waist[0])} auf {_kg(waist[1])} cm."
        self.card("ink", "Körper", number=_signed(b - a), unit="Kilogramm", text=text, private="weight",
                  foot=f"Mittel der ersten und letzten 14 Tage, ab {_d(daily.index.min())}")
        block = {"title": "Körper", "kind": "weight", "facts": facts, "poster": [f"{_signed(b - a)} kg", "Gewicht"], "photos": []}
        photos = _in(self.data["photos"], self.jan1, self.end)
        if len(photos) >= 2:
            photos = photos.sort_values("day")
            block["photos"] = [{"date": _d(p["day"]), "file": p["front"]} for _, p in photos.iloc[[0, -1]].iterrows()]
        self.sections["private"].append(block)

    def _food(self) -> None:
        from . import nutrition
        f = _in(self.data["food"], self.jan1, self.end)
        if f.empty or f["day"].nunique() < 30:
            return
        names = pd.Series([nutrition._food_name(d, s) for d, s in zip(f["description"], f["source"])])
        days = int(f["day"].nunique())
        coffee = int(names.str.contains(COFFEE).sum())
        # Grundzutaten und der Kaffee (eigene Zahl) sind kein Lieblingsessen
        favourites = names[~names.str.contains(INGREDIENT) & ~names.str.contains(COFFEE)].value_counts()
        favourite = f"{favourites.index[0]}, {favourites.iloc[0]}-mal" if len(favourites) else None
        daily = f.groupby("day")[["kcal", "protein_g"]].sum()
        if coffee >= 30:
            number, unit, text = _n(coffee), "Kaffees", f"Das sind {_n(coffee / days, 1)} an jedem erfassten Tag."
        else:
            number, unit, text = _n(daily["protein_g"].sum() / 1000, 1), "Kilogramm Protein", ""
        if favourite:
            text += f" Am häufigsten auf dem Teller: {favourite}."
        self.card("gym", "Auf dem Teller", number=number, unit=unit, text=text.strip(), private="food",
                  foot=f"Aus {days} Tagen Tagebuch")
        facts = [["Am häufigsten", favourite]] if favourite else []
        facts += [["Kaffees", _n(coffee)], ["Protein am Tag", f"{_n(daily['protein_g'].mean())} g"],
                  ["Kalorien am Tag", _n(daily["kcal"].mean())], ["Erfasste Tage", _n(days)]]
        self.sections["private"].append({"title": "Teller", "kind": "food", "facts": facts, "poster": [number, unit], "photos": []})

    # --- Awards, Typ, Dellen, Ausblick ---

    def _award_list(self) -> None:
        if not self.treks.empty:
            treks = self.treks.assign(min=(self.treks["ended_at"] - self.treks["started_at"]).dt.total_seconds() / 60)
            treks = treks[(treks["min"] / treks["distance_km"]).between(12, 30)]  # langsamer als jeder gewertete Lauf
            if not treks.empty:
                t = treks.loc[treks["distance_km"].idxmax()]
                self.award("Längster Tag auf den Beinen", f"{_n(t['distance_km'], 1)} km",
                           f"in {_hm(t['min'])} Stunden am {_d(t['day'])}. Zählt nicht als Lauf-Rekord.", f"am {_d(t['day'])}")
                self._milestone(t["day"], "Der längste Tag auf den Beinen")
        day = max(self.train, key=lambda d: _minutes(self.train[d]))
        parts = ", ".join(f"{round(v)} Minuten {SPORTS[k]}" for k, v in self.train[day].items() if k in SPORTS and v >= 1)
        self.award("Vollster Tag", f"{_hm(_minutes(self.train[day]))} h", f"am {_d(day)}: {parts}.", f"am {_d(day)}")
        weeks: dict[date, float] = {}
        for d, c in self.train.items():
            monday = d - timedelta(days=d.weekday())
            weeks[monday] = weeks.get(monday, 0.0) + _minutes(c)
        hardest = max(weeks, key=weeks.get)
        self.award("Härteste Woche", f"{_hm(weeks[hardest])} h", f"ab dem {_d(hardest)}.", f"ab dem {_d(hardest)}")
        s = self.streak
        if s["best"] >= 3:
            self.award("Längste Serie", f"{s['best']} Tage", f"am Stück trainiert, bis zum {_d(s['best_end'])}.")
        if s["gap"] >= 5 and s["gap_end"] + timedelta(days=30) <= self.end:
            after = sum(_minutes(c) for d, c in self.train.items() if s["gap_end"] < d <= s["gap_end"] + timedelta(days=30))
            self.award("Comeback", f"{_n(after / 60)} Stunden",
                       f"Training in den 30 Tagen nach der längsten Pause ({_days(s['gap'])} bis {_d(s['gap_end'])}).")
        order = ["Längster Tag auf den Beinen", "Vollster Tag", "Härteste Woche"]
        self.awards.sort(key=lambda a: order.index(a["title"]) if a["title"] in order else len(order))
        rows = [[a["value"], f"{a['title']}, {a['short']}"] for a in self.awards if a["short"]][:4]
        self.card("paper", "Jahres-Awards", rows=rows, foot="Alle Awards stehen im Album")

    def _sport_type(self) -> str:
        name, text, bars = _type(self.minutes)
        self.card("teal", "Dein Sport-Typ", number=name, bars=bars, text=text, foot=f"Anteil an deinen {_n(self.hours)} Stunden")
        return name

    def _dents(self) -> None:
        rows: list[list[str]] = []
        for key, unit, label in (("gym", "t", "dein leichtester Gym-Monat"), ("run", "km", "dein kürzester Laufmonat")):
            months = self.sections.get(key, {}).get("months")
            if not months:
                continue
            first = next(i for i, v in enumerate(months) if v)
            skip = 0 if self.data["sets" if key == "gym" else "runs"]["day"].min() < self.jan1 else first + 1  # Anfangsmonat angebrochen
            full = months[skip:self.today.month - 1 if self.ongoing else 12]  # laufender Monat zählt nicht
            if len(full) >= 4 and min(full) < 0.6 * sum(full) / len(full):
                rows.append([f"{_n(min(full))} {unit}", f"im {MONTHS[skip + full.index(min(full))]}, {label}"])
        s = self.streak
        if s["gap"] >= 5:
            rows.append([_days(s["gap"]), f"ohne Training bis zum {_d(s['gap_end'])}"])
        if "workouts" in self.window:
            now, prev = len(self.window["workouts"]["now"]), len(self.window["workouts"]["prev"])
            if prev >= 10 and now < 0.85 * prev:
                rows.append([f"−{_n((1 - now / prev) * 100)} %", f"Krafttrainings gegenüber dem gleichen Zeitraum {self.year - 1}"])
        if s["best"] < 5:
            rows.append([_days(s["best"]), "war die längste Serie"])
        if rows:
            comeback = next((a for a in self.awards if a["title"] == "Comeback"), None)
            self.card("mint", "Was nicht so lief", rows=rows[:3], foot="Auch das gehört zum Jahr",
                      text=f"Danach kamen {comeback['value']} Training in 30 Tagen." if comeback else "")

    def _outlook(self) -> None:
        left = (date(self.year, 12, 31) - self.today).days
        if not self.ongoing or not 0 < left <= 180:
            return
        title = f"Noch {_days(left)}"
        if len(self.runs) < 3:
            self.card("ink", title, number=_n(self.trained + self.trained / self.span * left), unit="Trainingstage bis Silvester",
                      text="So viele werden es, wenn du im Schnitt weitermachst.", foot="Hochrechnung, kein Versprechen")
            return
        km = float(self.runs["distance_km"].sum())
        goal = (math.floor(km / 100) + 1) * 100
        recent = float(self.runs[self.runs["day"] > self.today - timedelta(days=90)]["distance_km"].sum()) / 90
        text = f"In deinem Tempo der letzten drei Monate landest du Silvester bei rund {_n(km + recent * left)} km"
        if len(self.steps) >= 30:
            steps = self.steps["steps"]
            text += f" und {_n((steps.sum() + steps.tail(90).mean() * left) / 1e6, 1)} Millionen Schritten"
        self.card("ink", title, number=_n(math.ceil(goal - km)), unit=f"Kilometer bis zur {_n(goal)}", text=text + ".",
                  foot="Hochrechnung, kein Versprechen", figure="run")

    def _firsts(self) -> None:
        """Erste Male, die in dieses Jahr fallen."""
        for key, label in (("runs", "Erster erfasster Lauf"), ("sets", "Erstes Krafttraining im Tagebuch"),
                           ("steps", "Die Schritte werden erfasst"), ("weight", "Erste Wiegung"),
                           ("food", "Erste Mahlzeit eingetragen"), ("pad", "Das Laufband zieht ein")):
            if not self.data[key].empty:
                self._milestone(self.data[key]["day"].min(), label)
        workouts = self.data["workouts"]
        if not workouts.empty and not (egym := workouts[workouts["source"] == "egym"]).empty:
            self._milestone(egym["day"].min(), "Start mit eGym")
        self._milestone(_safe(_hero_start, ""), "Die Heldenreise beginnt")

    def _milestone(self, day, label: str) -> None:
        if day and self.jan1 <= day <= self.end:
            self.timeline.append((day, label))


def _waist_span(start: date, end: date) -> list[float]:
    from . import composition
    s = composition._waists()
    s = s[(s.index >= pd.Timestamp(start)) & (s.index <= pd.Timestamp(end))].sort_index()
    return [float(s.iloc[0]), float(s.iloc[-1])] if len(s) >= 2 else []


def _hero() -> list[list[str]]:
    from .. import hero
    h = hero.coach_summary()
    return [["Stufe", f"{h['level']}, {h['titel']}"], ["Klasse", str(h["klasse"])], ["Spezialisierung", str(h["spezialisierung"])]]


def _hero_start() -> date | str:
    with engine.connect() as con:  # nur lesen: hero.start_date() würde den Start anlegen
        row = con.exec_driver_sql("SELECT value FROM hero_state WHERE key = 'start'").fetchone()
    return date.fromisoformat(str(row[0]).strip('"')[:10]) if row else ""


def _compare(window: dict) -> list[list[str]]:
    rows = []
    for key, label, value in (("runs", "Laufkilometer", lambda d: _n(d["distance_km"].sum())),
                              ("steps", "Schritte pro Tag", lambda d: _n(d["steps"].mean())),
                              ("workouts", "Krafttrainings", lambda d: _n(len(d))),
                              ("sets", "Tonnen", lambda d: _n(d["t"].sum()))):
        if key in window:
            rows.append([f"{label} (ab {_d(window[key]['start'])})", value(window[key]["prev"]), value(window[key]["now"])])
    return rows
