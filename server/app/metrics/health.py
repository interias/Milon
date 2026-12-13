"""Allgemeine Gesundheits-/Aktivitätsmetriken: Schritte (Health Connect) + Radfahren.

exercise_type 4 = Radfahren (android.health.connect ExerciseSessionType BIKING; verifiziert
über App-Attribution Samsung Health + Distanz-/Speed-Profil) plus Garmin-Radfahrten mit GPS
(Tabelle garmin_rides; überlappt eine HC-Fahrt zeitlich eine Garmin-Fahrt, gewinnt Garmin).
Indoor-Fahrten (garmin_indoor_rides, Zwift/Rolle) zählen NICHT als Outdoor-km, verdrängen aber
überlappende HC-Spiegel derselben Fahrt.
Reine Funktionen über die DB —
speisen wie alle Metriken REST + Coach + MCP."""
from __future__ import annotations

from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

import pandas as pd
from sqlalchemy import inspect

from ..config import settings, watch_source_for
from ..db import engine

BIKE = 4


def _read(sql: str, **kw) -> pd.DataFrame:
    with engine.connect() as con:
        return pd.read_sql(sql, con, **kw)


# ---------------- Schritte ----------------
STEP_GOAL = 10_000
def _steps() -> pd.DataFrame:
    from .. import walkpad

    df = _read("SELECT day, steps, source FROM steps_daily ORDER BY day", parse_dates=["day"])
    with engine.connect() as con:
        df = walkpad.with_extra_steps(df, con)  # pad steps the wrist missed (arms rest on the desk)
    return df.sort_values("day") if not df.empty else df


def steps_trend(days: int = 30) -> list[dict]:
    """Tagesschritte + 7-Tage-Mittel (kalenderbasiert, lückenfest) der letzten N Tage."""
    df = _steps()
    if df.empty:
        return []
    s = df.set_index("day")["steps"].sort_index().asfreq("D")
    avg = s.rolling("7D").mean()  # gleitendes 7-Kalendertage-Fenster (überspringt fehlende Tage)
    counts = s.rolling("7D").count()
    cutoff = s.index.max() - pd.Timedelta(days=max(days - 1, 0))
    return [
        {"date": d.date().isoformat(), "steps": int(v) if pd.notna(v) else None,
         "avg7": int(round(a)) if pd.notna(a) else None, "days7": int(n)}
        for d, v, a, n in zip(s.index, s.to_numpy(), avg.to_numpy(), counts.to_numpy()) if d >= cutoff
    ]


def _steps_fetched_at(day: date) -> str | None:
    """Wann Milon die Schritte von `day` zuletzt bei Garmin abgeholt hat (lokale HH:MM)."""
    import json
    try:
        df = _read("SELECT normalized_json FROM garmin_daily WHERE day = :d", params={"d": day.isoformat()})
    except Exception:  # noqa: BLE001 -- fehlende Tabelle (alte DB/Tests)
        return None
    if df.empty:
        return None
    stamp = json.loads(df.iloc[0, 0]).get("summary", {}).get("_observed_at", {}).get("steps")
    return datetime.fromisoformat(stamp).astimezone(ZoneInfo(settings.timezone)).strftime("%H:%M") if stamp else None


def steps_today(today: date | None = None, goal: int = STEP_GOAL) -> dict:
    """Schritte heute gegen das Tagesziel + Rückblick: Ø und Zieltage der 7 Tage davor, Serie ab gestern."""
    today = today or datetime.now(ZoneInfo(settings.timezone)).date()
    df = _steps()
    s = df.set_index("day")["steps"] if not df.empty else pd.Series(dtype=float)
    by_day = {d.date(): int(v) for d, v in s.items() if pd.notna(v)}
    steps = by_day.get(today, 0)
    prev = [by_day.get(today - timedelta(days=i)) for i in range(1, 8)]
    known = [v for v in prev if v is not None]
    streak, day = 0, today - timedelta(days=1)
    while by_day.get(day, 0) >= goal:
        streak, day = streak + 1, day - timedelta(days=1)
    return {"date": today.isoformat(), "steps": steps, "goal": goal, "remaining": max(0, goal - steps),
            "reached": steps >= goal, "fetched_at": _steps_fetched_at(today),
            "yesterday": prev[0], "avg7": round(sum(known) / len(known)) if known else None,
            "goal_days7": sum(v >= goal for v in known), "days7": len(known),
            "streak": streak + (1 if steps >= goal else 0)}


def steps_weekly(weeks: int = 12) -> list[dict]:
    """Wochensumme der Schritte (schneller Trendüberblick)."""
    df = _steps()
    if df.empty:
        return []
    g = df.set_index("day")["steps"].resample("W-SUN")
    totals, counts = g.sum(min_count=1).tail(weeks), g.count().tail(weeks)
    return [{"week": d.date().isoformat(), "steps": int(v) if pd.notna(v) else None,
             "days": int(counts.loc[d])} for d, v in totals.items()]


def steps_summary() -> dict:
    df = _steps()
    package = watch_source_for(datetime.now(ZoneInfo(settings.timezone)).date(), settings)
    name = {"com.sec.android.app.shealth": "Samsung Health", "com.garmin.android.apps.connectmobile": "Garmin Connect"}.get(package, package)
    source_label = (f"Health Connect · Import-Auswahl: {name} (Fallback: Tagesmaximum je App)" if package
                    else "Health Connect · Import-Auswahl: Tagesmaximum je App")
    cutoff = getattr(settings, "watch_source_switch_date", None)
    if cutoff is not None:
        source_label = f"Health Connect · Import-Auswahl: {name} ab {cutoff:%d.%m.%Y} (kein Quellen-Fallback)"
    if not df.empty and "source" in df and df.iloc[-1]["source"] == "garmin_direct":
        source_label = "Garmin Connect direkt · ältere Watch-Daten aus Health Connect bleiben erhalten"
    if df.empty:
        return {"last": None, "last_day": None, "avg7": None, "avg30": None, "best": None,
                "total_days": 0, "days7": 0, "days30": 0, "window_start": None,
                "source_label": source_label, "provisional_day": False}
    s = df.set_index("day")["steps"].sort_index()
    last_day = s.index.max()
    w7 = s[s.index > last_day - pd.Timedelta(days=7)]    # letzte 7 Kalendertage (nicht 7 Zeilen)
    w30 = s[s.index > last_day - pd.Timedelta(days=30)]  # letzte 30 Kalendertage
    return {
        "last": int(s.iloc[-1]),
        "last_day": last_day.date().isoformat(),
        "window_start": (last_day - pd.Timedelta(days=6)).date().isoformat(),
        "days7": int(w7.count()),
        "days30": int(w30.count()),
        "source_label": source_label,
        "provisional_day": last_day.date() == datetime.now(ZoneInfo(settings.timezone)).date(),
        "avg7": int(round(w7.mean())),
        "avg30": int(round(w30.mean())),
        "best": int(s.max()),
        "total_days": int(len(s)),
    }


# ---------------- Radfahren ----------------
def _garmin_rides() -> pd.DataFrame:
    """Garmin cycling tracks as ride rows; the elapsed window matches HC's started/ended semantics."""
    with engine.connect() as con:
        if not inspect(con).has_table("garmin_rides"):
            return pd.DataFrame(columns=["started_at", "ended_at", "distance_km"])
        df = pd.read_sql("SELECT started_at, COALESCE(elapsed_duration_seconds, duration_seconds) AS seconds, "
                         "distance_km FROM garmin_rides", con, parse_dates=["started_at"])
    df = df.dropna(subset=["started_at", "seconds"])
    df["ended_at"] = df["started_at"] + pd.to_timedelta(df["seconds"], unit="s")
    return df[["started_at", "ended_at", "distance_km"]]


def _indoor_windows() -> pd.DataFrame:
    """Indoor ride windows, only to drop HC mirrors of the same ride (no km on this page)."""
    with engine.connect() as con:
        if not inspect(con).has_table("garmin_indoor_rides"):
            return pd.DataFrame(columns=["started_at", "ended_at"])
        df = pd.read_sql("SELECT started_at, COALESCE(elapsed_duration_seconds, duration_seconds) AS seconds "
                         "FROM garmin_indoor_rides", con, parse_dates=["started_at"])
    df = df.dropna(subset=["started_at", "seconds"])
    df["ended_at"] = df["started_at"] + pd.to_timedelta(df["seconds"], unit="s")
    return df[["started_at", "ended_at"]]


def _drop_overlapping(hc: pd.DataFrame, windows: pd.DataFrame) -> pd.DataFrame:
    if hc.empty or windows.empty:
        return hc
    starts, ends = windows["started_at"].to_numpy(), windows["ended_at"].to_numpy()
    hc_ends = hc["ended_at"].fillna(hc["started_at"])
    overlap = [bool(((starts < end) & (ends > start)).any())
               for start, end in zip(hc["started_at"].to_numpy(), hc_ends.to_numpy())]
    return hc[[not hit for hit in overlap]]


def _merge_rides(hc: pd.DataFrame, garmin: pd.DataFrame) -> pd.DataFrame:
    """HC rides overlapping any Garmin ride window are the same trip mirrored: Garmin wins."""
    if garmin.empty:
        return hc
    hc = _drop_overlapping(hc, garmin)
    return pd.concat([frame for frame in (hc, garmin) if not frame.empty], ignore_index=True)


def _rides() -> pd.DataFrame:
    hc = _read(
        "SELECT started_at, ended_at, distance_km FROM exercise_sessions "
        f"WHERE exercise_type = {BIKE}",
        parse_dates=["started_at", "ended_at"],
    )
    hc = _drop_overlapping(hc.dropna(subset=["started_at"]), _indoor_windows())
    df = _merge_rides(hc, _garmin_rides())
    if df.empty:
        return df
    df = df.copy()
    df["dur_min"] = (df["ended_at"] - df["started_at"]).dt.total_seconds() / 60
    df["distance_km"] = df["distance_km"].fillna(0.0)
    # plausible Fahrten (GPS-Rauschen / Geister-Sessions aussortieren)
    df = df[(df["distance_km"] >= 0.2) & (df["distance_km"] <= 300)
            & (df["dur_min"] > 2) & (df["dur_min"] < 600)].copy()
    df["speed"] = df["distance_km"] / (df["dur_min"] / 60)  # km/h
    return df[(df["speed"] >= 4) & (df["speed"] <= 60)].copy()


def _detected_rides() -> pd.DataFrame:
    """Move IQ rides (watch-detected, no GPS/km) that no recorded ride covers: recorded wins.
    Columns started_at, ended_at, dur_min."""
    from .. import garmin_moveiq

    df = garmin_moveiq.detected_rides()
    if df.empty:
        return pd.DataFrame(columns=["started_at", "ended_at", "dur_min"])
    hc = _read(f"SELECT started_at, ended_at FROM exercise_sessions WHERE exercise_type = {BIKE}",
               parse_dates=["started_at", "ended_at"]).dropna(subset=["started_at"])
    hc["ended_at"] = hc["ended_at"].fillna(hc["started_at"])
    for windows in (hc, _garmin_rides(), _indoor_windows()):
        df = _drop_overlapping(df, windows)
    df = df.rename(columns={"minutes": "dur_min"})
    return df[["started_at", "ended_at", "dur_min"]].reset_index(drop=True)


def cycling_weekly(weeks: int = 12) -> list[dict]:
    """Wochen-Radvolumen (km) + Anzahl Fahrten der letzten N Wochen."""
    df = _rides()
    if df.empty:
        return []
    df["week"] = df["started_at"].dt.to_period("W-SUN").apply(lambda p: p.start_time.date())
    g = df.groupby("week").agg(km=("distance_km", "sum"), rides=("distance_km", "size")).reset_index()
    g = g.sort_values("week").tail(weeks)
    return [
        {"week": w.isoformat(), "km": round(float(km), 1), "rides": int(n)}
        for w, km, n in zip(g["week"], g["km"], g["rides"])
    ]


def cycling_recent(limit: int = 8) -> list[dict]:
    """Letzte Fahrten (Datum, km, Dauer, Ø-Speed)."""
    df = _rides()
    if df.empty:
        return []
    df = df.sort_values("started_at", ascending=False)
    if limit > 0:
        df = df.head(limit)
    return [
        {"date": s.isoformat(), "km": round(float(k), 1), "dur_min": int(round(d)), "speed": round(float(v), 1)}
        for s, k, d, v in zip(df["started_at"], df["distance_km"], df["dur_min"], df["speed"])
    ]


def cycling_summary(now: datetime | None = None) -> dict:
    """Rad-Eckdaten. km_30d ist bewusst *heute*-relativ (rollendes Fenster), nicht ab letzter
    Fahrt — so zeigt es ehrlich an, wenn gerade eine Rad-Pause ist."""
    df = _rides()
    local_now = (now or datetime.now(ZoneInfo(settings.timezone))).astimezone(ZoneInfo(settings.timezone))
    today = local_now.date()
    start = today - timedelta(days=29)
    # Imported session timestamps are naive local wall times.
    if not df.empty:
        df = df[df["started_at"] <= pd.Timestamp(local_now.replace(tzinfo=None))]
    window = {"window_start": start.isoformat(), "to_date": today.isoformat(), "detected": _detected_summary(start)}
    if df.empty:
        return {"total_km": 0.0, "rides": 0, "km_30d": 0.0, "avg_speed": None,
                "last_day": None, "last_ride": None, **window}
    total_min = float(df["dur_min"].sum())
    latest = df.sort_values("started_at").iloc[-1]
    return {
        "total_km": round(float(df["distance_km"].sum()), 1),
        "rides": int(len(df)),
        "km_30d": round(float(df[df["started_at"] >= pd.Timestamp(start)]["distance_km"].sum()), 1),
        "avg_speed": round(float(df["distance_km"].sum() / (total_min / 60)), 1) if total_min else None,
        "last_day": df["started_at"].max().date().isoformat(),
        "last_ride": {"date": latest["started_at"].isoformat(), "km": round(float(latest["distance_km"]), 1),
                      "dur_min": int(round(latest["dur_min"])), "speed": round(float(latest["speed"]), 1)},
        **window,
    }


def _detected_summary(start: date) -> dict:
    """Watch-detected rides since `start` (km unknown, so they stay out of the km figures)."""
    try:
        df = _detected_rides()
    except Exception:  # noqa: BLE001 -- optional source
        df = pd.DataFrame()
    df = df[df["started_at"] >= pd.Timestamp(start)] if not df.empty else df
    if df.empty:
        return {"rides": 0, "minutes": 0, "last": None}
    last = df.iloc[-1]
    return {"rides": int(len(df)), "minutes": int(round(float(df["dur_min"].sum()))),
            "last": {"date": last["started_at"].isoformat(), "dur_min": int(round(float(last["dur_min"])))}}


# ---------------- Ruhepuls ----------------
def resting_hr_trend(days: int = 365) -> dict:
    """Ruhepuls-Tagesserie + 7-Tage-Mittel. Sinkend = Fitness; plötzlich erhöht =
    Ermüdung/Krankheit. Trend-Urteil über die letzten 90 Tage (Tageswerte)."""
    df = _read("SELECT day, bpm FROM resting_hr_daily ORDER BY day", parse_dates=["day"])
    if df.empty:
        return {}
    from . import stats  # lazy: vermeidet Import bei reinen Schritt-/Rad-Abfragen

    s = df.set_index("day")["bpm"].sort_index()
    avg7 = s.rolling("7D").mean()
    cutoff = s.index.max() - pd.Timedelta(days=days)
    series = [
        {"date": d.date().isoformat(), "bpm": round(float(v), 0), "avg7": round(float(a), 1)}
        for d, v, a in zip(s.index, s.to_numpy(), avg7.to_numpy()) if d >= cutoff
    ]
    win = s[s.index > s.index.max() - pd.Timedelta(days=90)]
    xs = [(d - win.index.min()).days for d in win.index]
    trend = stats.assess(stats.linear_trend(xs, [float(v) for v in win.to_numpy()]), down_is_good=True)
    return {
        "series": series,
        "last": round(float(s.iloc[-1]), 0),
        "last_day": s.index.max().date().isoformat(),
        "avg7": round(float(avg7.iloc[-1]), 1),
        "trend_days": 90,
        "trend": trend,
    }


def overview() -> dict:
    """Allgemeine Gesundheitswerte gebündelt (Schritte + Radfahren)."""
    return {"steps": steps_summary(), "cycling": cycling_summary()}
