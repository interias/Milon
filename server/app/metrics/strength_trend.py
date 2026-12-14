"""Kraft-Trend mit Spanne (ersetzt die „Basis 100“-Kopfzahl, User-Entscheid 2026-12-14,
docs/strength-index-concepts.md Konzept D/A/B/E/G).

Datenpunkt = bester Satz einer Übung an einem Trainingstag (e1RM wie `strength.add_e1rm`).
Übung = Hevy-Vorlage; Vergleich nur innerhalb eines Wdh.-Bands von 4 Wdh. (je zwei verglichene
Termine liegen ≤ 3 Wdh. auseinander — Epley rechnet 8 → 12 Wdh. sonst als Verlust).

Modell (gewichtete kleinste Quadrate, jede Muskelgruppe zählt je Woche gleich):
    log(e1RM) = Niveau[Übung × Wdh.-Band] + γ · Tage + δ · RPE-erfasst
Das Urteil kommt aus γ und seinem 95-%-Intervall auf diesen Rohzeilen, nie aus einer geglätteten Kurve.
Die Wochenkurve (Niveau[Übung] + Faktor[Woche]) und ihre EWMA sind nur Anzeige.
Je kg Körpergewicht: dasselbe Modell auf log(e1RM / 7-Tage-Gewicht am Trainingstag)."""
from __future__ import annotations

import math
from datetime import date, timedelta

import numpy as np
import pandas as pd

from ..data_cache import cached
from ..db import engine
from . import strength
from .stats import t95

GROUPS = ["Brust", "Rücken", "Schultern", "Beine", "Bizeps", "Trizeps"]
PERIODS = {"1m": 30, "3m": 91, "6m": 182, "12m": 365}
REP_BAND = 4          # Wdh. je Band: 1–4, 5–8, 9–12, … → verglichene Termine ≤ 3 Wdh. auseinander
MIN_DAYS = 3          # Übung braucht ≥ 3 Trainingstage
MIN_ROWS = 10         # weniger Rohzeilen im Fenster → „zu wenig Daten“
ALPHA = 0.25          # EWMA der Wochenkurve (nur Anzeige)
NEAR_BEST = 0.975     # „nahe Bestform“: bestes e1RM der letzten 28 Tage ≥ 97,5 % des Allzeit-Bests
MONTH = 30.44


def _today() -> date:
    return date.today()


def _read() -> pd.DataFrame:
    from sqlalchemy import inspect
    if not inspect(engine).has_table("workout_sets"):   # frische DB / Tests ohne Kraftdaten
        return pd.DataFrame(columns=["exercise", "tid", "weight_kg", "reps", "rpe", "started_at"])
    with engine.connect() as con:
        df = pd.read_sql(
            "SELECT ws.exercise, ws.exercise_template_id AS tid, ws.weight_kg, ws.reps, ws.rpe, w.started_at "
            "FROM workout_sets ws JOIN workouts w ON w.id = ws.workout_id "
            "WHERE ws.set_type = 'normal' AND ws.weight_kg > 0 AND ws.reps > 0",
            con, parse_dates=["started_at"])
    return df


def sessions(df: pd.DataFrame | None = None) -> pd.DataFrame:
    """Eine Zeile je Übung (Hevy-Vorlage) und Trainingstag: bester Satz, Wdh.-Band, Gruppe."""
    df = _read() if df is None else df.copy()
    if df.empty:
        return pd.DataFrame()
    df[["weight_kg", "reps", "rpe"]] = df[["weight_kg", "reps", "rpe"]].apply(pd.to_numeric, errors="coerce")
    strength.add_e1rm(df)
    if "tid" not in df:
        df["tid"] = None
    df["key"] = df["tid"].fillna(df["exercise"])
    latest = df.sort_values("started_at").groupby("key")["exercise"].last()
    df["name"] = df["key"].map(latest)
    df["day"] = df["started_at"].dt.floor("D")
    best = df.loc[df.groupby(["key", "day"])["e1rm"].idxmax()]
    agg = df.groupby(["key", "day"]).agg(rpe_share=("has_rpe", "mean")).reset_index()
    s = best.merge(agg, on=["key", "day"])[["key", "name", "day", "e1rm", "e1rm_raw", "weight_kg", "reps", "rpe", "rpe_share"]]
    s["mg"] = s["name"].map(strength._muscle_group)
    s = s[s["mg"].isin(GROUPS)]
    nd = s.groupby("key")["day"].nunique()
    s = s[s["key"].isin(nd[nd >= MIN_DAYS].index)].copy()
    s["band"] = ((s["reps"].astype(int) - 1) // REP_BAND).astype(int)
    s["unit"] = s["key"].astype(str) + "|" + s["band"].astype(str)
    s["has_rpe"] = (s["rpe_share"] >= 0.5).astype(float)
    s["y"] = np.log(s["e1rm"])
    return s.sort_values("day").reset_index(drop=True)


def _balance(f: pd.DataFrame, period: pd.Series) -> np.ndarray:
    """Jede Muskelgruppe zählt je Periode gleich; innerhalb einer Gruppe jeder Termin gleich."""
    cnt = f.groupby([period, f["mg"]])["y"].transform("size")
    ng = f.groupby(period)["mg"].transform("nunique")
    w = 1.0 / (cnt * ng)
    return (w / w.mean()).to_numpy()


def _wls(X: np.ndarray, y: np.ndarray, w: np.ndarray):
    sw = np.sqrt(w)
    Xw, yw = X * sw[:, None], y * sw
    beta, *_ = np.linalg.lstsq(Xw, yw, rcond=None)
    res = yw - Xw @ beta
    dof = max(1, len(y) - np.linalg.matrix_rank(Xw))
    cov = float(res @ res) / dof * np.linalg.pinv(Xw.T @ Xw)
    return beta, np.sqrt(np.clip(np.diag(cov), 0, None)), dof


def trend(f: pd.DataFrame, days: int, today: date, y: str = "y", balanced: bool = True) -> dict:
    """γ (Zeittrend innerhalb jeder Übung × Wdh.-Band) über die letzten `days` Tage, mit 95-%-Intervall."""
    lo = pd.Timestamp(today) - pd.Timedelta(days=days)
    f = f[f["day"] > lo]
    # nur Einheiten mit ≥ 2 Terminen im Fenster tragen zur Steigung bei
    f = f[f.groupby("unit")["day"].transform("nunique") >= 2]
    n, units = len(f), f["unit"].nunique()
    base = {"days": days, "n": int(n), "exercises": int(f["key"].nunique()), "pct": None, "ci": None,
            "pct_per_month": None, "significant": False, "verdict": "wenig_daten", "label": "zu wenig Daten"}
    if n < MIN_ROWS or units < 1:
        return base
    t = (f["day"] - pd.Timestamp(today)).dt.days.to_numpy(float)
    ui = {u: i for i, u in enumerate(sorted(f["unit"].unique()))}
    use_rpe = f["has_rpe"].nunique() > 1
    X = np.zeros((n, len(ui) + 1 + int(use_rpe)))
    X[np.arange(n), [ui[u] for u in f["unit"]]] = 1
    X[:, len(ui)] = t
    if use_rpe:
        X[:, -1] = f["has_rpe"].to_numpy()
    w = _balance(f, f["day"].dt.to_period("W-SUN")) if balanced else np.ones(n)
    beta, se, dof = _wls(X, f[y].to_numpy(), w)
    g, sg = float(beta[len(ui)]), float(se[len(ui)])
    if not np.isfinite(sg) or sg == 0:
        return base
    ci = t95(dof) * sg
    span = float(days)
    sig = abs(g) > ci
    verdict = ("besser" if g > 0 else "schlechter") if sig else "unklar"
    label = {"besser": "stärker geworden", "schlechter": "schwächer geworden", "unklar": "gleich geblieben"}[verdict]
    return {**base, "pct": round((math.exp(g * span) - 1) * 100, 1), "ci": round(ci * span * 100, 1),
            "pct_per_month": round((math.exp(g * MONTH) - 1) * 100, 2), "significant": bool(sig),
            "verdict": verdict, "label": label}


def _weekly(f: pd.DataFrame, y: str = "y") -> pd.Series:
    """Anzeige: Wochenfaktor aus Niveau[Übung × Band] + Faktor[Woche] (gruppen-balanciert), Start = 100."""
    wk = f["day"].dt.to_period("W-SUN")
    weeks = sorted(wk.unique())
    if len(weeks) < 2:
        return pd.Series(dtype=float)
    ui = {u: i for i, u in enumerate(sorted(f["unit"].unique()))}
    wi = {p: i for i, p in enumerate(weeks)}
    n, U, P = len(f), len(ui), len(weeks)
    X = np.zeros((n, U + P - 1 + 1))
    X[np.arange(n), [ui[u] for u in f["unit"]]] = 1
    for r, p in enumerate(wk):
        if wi[p]:
            X[r, U + wi[p] - 1] = 1
    X[:, -1] = f["has_rpe"].to_numpy()
    beta, _, _ = _wls(X, f[y].to_numpy(), _balance(f, wk))
    b = np.concatenate([[0.0], beta[U:U + P - 1]])
    b = b - b[: min(4, P)].mean()
    return pd.Series(100 * np.exp(b), index=[p.start_time.date() for p in weeks])


def _group_months(f: pd.DataFrame) -> list[dict]:
    """Monatsfaktor einer Gruppe; Monate ohne Verbindung (keine gemeinsame Übung mit dem Rest) bleiben leer."""
    mo = f["day"].dt.to_period("M")
    months = sorted(mo.unique())
    if len(months) < 2:
        return []
    par = {m: m for m in months}

    def find(x):
        while par[x] != x:
            x = par[x]
        return x
    for _, mm in mo.groupby(f["unit"]):
        ms = sorted(set(mm))
        for a, b in zip(ms[:-1], ms[1:]):
            par[find(a)] = find(b)
    comp = {m: find(m) for m in months}
    big = pd.Series([comp[m] for m in mo]).value_counts().idxmax()
    keep = mo.map(lambda m: comp[m] == big).to_numpy()
    g = f[keep]
    gm = mo[keep]
    ms = sorted(gm.unique())
    if len(ms) < 2:
        return []
    ui = {u: i for i, u in enumerate(sorted(g["unit"].unique()))}
    mi = {p: i for i, p in enumerate(ms)}
    X = np.zeros((len(g), len(ui) + len(ms) - 1))
    X[np.arange(len(g)), [ui[u] for u in g["unit"]]] = 1
    for r, p in enumerate(gm):
        if mi[p]:
            X[r, len(ui) + mi[p] - 1] = 1
    beta, se, _ = _wls(X, g["y"].to_numpy(), np.ones(len(g)))
    b = np.concatenate([[0.0], beta[len(ui):]])
    s = np.concatenate([[0.0], se[len(ui):]])
    rows = gm.value_counts()
    out, base = [], None
    for p, v, e in zip(ms, b, s):
        ok = rows.get(p, 0) >= 3 and e < 0.12
        if ok and base is None:
            base = v
        out.append({"month": str(p), "value": round(100 * math.exp(v - base), 1) if ok and base is not None else None})
    return out


def _kilos(s: pd.DataFrame, today: date) -> list[dict]:
    """Je aktueller Übung: bester Termin der letzten 28 Tage gegen den besten Termin vor 3–4 Monaten mit
    ähnlicher Wdh.-Zahl (±3), ausgedrückt als Gewicht bei den heutigen Wdh."""
    t = pd.Timestamp(today)
    out = []
    for key, f in s.groupby("key"):
        now = f[f["day"] > t - pd.Timedelta(days=28)]
        if now.empty:
            continue
        a = now.loc[now["e1rm"].idxmax()]
        then = f[(f["day"] <= t - pd.Timedelta(days=91)) & (f["day"] > t - pd.Timedelta(days=119))]
        then = then[(then["reps"] - a["reps"]).abs() <= 3]
        row = {"exercise": a["name"], "group": a["mg"], "weight": round(float(a["weight_kg"]), 1), "reps": int(a["reps"]),
               "rpe": None if pd.isna(a["rpe"]) else float(a["rpe"]), "date": str(a["day"].date())}
        if then.empty:
            out.append({**row, "then": None})
            continue
        b = then.loc[then["e1rm"].idxmax()]
        both = bool(a["has_rpe"] and b["has_rpe"])
        ea, eb = (a["e1rm"], b["e1rm"]) if both else (a["e1rm_raw"], b["e1rm_raw"])
        rir = 0.0 if not both or pd.isna(a["rpe"]) else max(0.0, min(strength.RIR_MAX, 10 - a["rpe"]))
        eq = eb / (1 + min(a["reps"] + rir, strength.E1RM_REP_CAP) / 30)
        out.append({**row, "then": {"weight": round(float(b["weight_kg"]), 1), "reps": int(b["reps"]),
                                    "date": str(b["day"].date()), "weight_at_reps": round(float(eq), 1)},
                    "pct": round(float(ea / eb - 1) * 100, 1)})
    order = {g: i for i, g in enumerate(GROUPS)}
    return sorted(out, key=lambda r: (order.get(r["group"], 9), r["exercise"]))


def _near_best(s: pd.DataFrame, today: date) -> dict:
    t = pd.Timestamp(today)
    hist = s[s["day"] <= t]
    win = hist[hist["day"] > t - pd.Timedelta(days=28)]
    if win.empty:
        return {"share": None, "count": 0, "of": 0}
    best_all = hist.groupby("key")["e1rm_raw"].max()
    best_win = win.groupby("key")["e1rm_raw"].max()
    near = (best_win / best_all.reindex(best_win.index)) >= NEAR_BEST
    return {"share": round(float(near.mean()) * 100), "count": int(near.sum()), "of": int(len(near))}


def _bodyweight(s: pd.DataFrame) -> pd.Series:
    from . import cycling
    try:
        w = cycling._weights()
    except Exception:   # keine Körperdaten → nur absolute Kraft
        w = pd.Series(dtype=float)
    if w.empty:
        return pd.Series(np.nan, index=s.index)
    w = w.copy()
    w.index = pd.to_datetime(w.index)
    pos = w.index.searchsorted(s["day"], side="right") - 1
    vals = np.where(pos >= 0, w.to_numpy()[np.clip(pos, 0, None)], np.nan)
    return pd.Series(vals, index=s.index)


def _cut_active(today: date) -> bool:
    try:
        from . import cut
        return cut.cut_phase(today) is not None
    except Exception:
        return False


@cached
def strength_trend(period: str = "3m", today: date | None = None) -> dict:
    """Kopfzahl der Kraft-Seite: Trend mit Spanne (absolut + je kg), Gruppen, Kilo je Übung, Bestform."""
    today = today or _today()
    days = PERIODS.get(period, 91)
    s = sessions()
    if s.empty:
        return {"period": period, "days": days, "empty": True}
    s = s[s["day"] <= pd.Timestamp(today)]
    s["bw"] = _bodyweight(s)
    rel = s[s["bw"].notna()].copy()
    rel["y_rel"] = rel["y"] - np.log(rel["bw"])

    weekly = _weekly(s)
    weekly_rel = _weekly(rel, "y_rel") if len(rel) else pd.Series(dtype=float)
    smooth = weekly.ewm(alpha=ALPHA, adjust=False).mean()
    smooth_rel = weekly_rel.ewm(alpha=ALPHA, adjust=False).mean()
    series = [{"week": str(w), "value": round(float(weekly[w]), 1), "smoothed": round(float(smooth[w]), 1),
               "relative": round(float(weekly_rel[w]), 1) if w in weekly_rel.index else None,
               "relative_smoothed": round(float(smooth_rel[w]), 1) if w in smooth_rel.index else None}
              for w in weekly.index]

    bw = s.dropna(subset=["bw"])
    t0 = pd.Timestamp(today)
    bw_now = float(bw["bw"].iloc[-1]) if len(bw) else None
    before = bw[bw["day"] <= t0 - pd.Timedelta(days=days)]
    bw_then = float(before["bw"].iloc[-1]) if len(before) else (float(bw["bw"].iloc[0]) if len(bw) else None)

    groups = []
    for g in GROUPS:
        f = s[s["mg"] == g].assign(mg=lambda x: x["key"])   # in der Gruppe zählt jede Übung gleich
        if f.empty:
            continue
        tr = trend(f, days, today)
        active = sorted(s[(s["mg"] == g) & (s["day"] > t0 - pd.Timedelta(days=60))]["name"].unique().tolist())
        groups.append({"group": g, **tr, "months": _group_months(f), "active": active})

    return {
        "period": period, "days": days, "today": today.isoformat(),
        "headline": trend(s, days, today),
        "relative": {**trend(rel, days, today, "y_rel"), "weight_now": round(bw_now, 1) if bw_now else None,
                     "weight_then": round(bw_then, 1) if bw_then else None},
        "cut": _cut_active(today),
        "series": series,
        "groups": groups,
        "exercises": _kilos(s, today),
        "near_best": _near_best(s, today),
        "rep_band": REP_BAND,
        "caveat": ("Urteil aus allen Trainingstagen (bester Satz je Übung), 95-%-Intervall; jede Muskelgruppe "
                   "zählt gleich, verglichen wird nur bei ähnlicher Wdh.-Zahl (±3). Die Kurve ist geglättet und "
                   "nur Anzeige."),
    }


def exercise_trend(name: str, days: int = 91, today: date | None = None) -> dict:
    """Konzept C für die Übungs-Detailseite: Steigung in %/Monat ± 95 % auf den Terminen der letzten
    `days` Tage, nur im Wdh.-Band des letzten Termins (±3)."""
    today = today or _today()
    s = sessions()
    if s.empty:
        return {"verdict": "wenig_daten", "label": "zu wenig Daten", "n": 0}
    keys = s.loc[s["name"] == name, "key"].unique()
    f = s[s["key"].isin(keys) & (s["day"] > pd.Timestamp(today) - pd.Timedelta(days=days))
          & (s["day"] <= pd.Timestamp(today))]
    if f.empty:
        return {"verdict": "wenig_daten", "label": "zu wenig Daten", "n": 0, "days": days}
    last_reps = int(f.iloc[-1]["reps"])
    f = f[(f["reps"] - last_reps).abs() <= 3]
    out = {"days": days, "n": int(len(f)), "reps_from": max(1, last_reps - 3), "reps_to": last_reps + 3}
    if len(f) < 5:
        return {**out, "verdict": "wenig_daten", "label": "zu wenig Daten", "pct_per_month": None, "ci": None}
    t = (f["day"] - pd.Timestamp(today)).dt.days.to_numpy(float)
    X = np.column_stack([np.ones(len(f)), t])
    beta, se, dof = _wls(X, f["y"].to_numpy(), np.ones(len(f)))
    g, ci = float(beta[1]), float(t95(dof) * se[1])
    sig = ci > 0 and abs(g) > ci
    verdict = ("besser" if g > 0 else "schlechter") if sig else "unklar"
    return {**out, "pct_per_month": round((math.exp(g * MONTH) - 1) * 100, 1), "ci": round(ci * MONTH * 100, 1),
            "significant": bool(sig), "verdict": verdict,
            "label": {"besser": "wird stärker", "schlechter": "wird schwächer", "unklar": "kein belastbarer Trend"}[verdict]}


def coach_view(period: str = "3m") -> dict:
    """Ausgedünnt für Coach/MCP/Snapshot: Urteile ohne Wochenreihe."""
    r = strength_trend(period)
    if r.get("empty"):
        return r
    keep = ("pct", "ci", "significant", "verdict", "label", "n", "exercises")
    return {
        "period": period, "headline": {k: r["headline"][k] for k in keep},
        "relative": {**{k: r["relative"][k] for k in keep}, "weight_now": r["relative"]["weight_now"],
                     "weight_then": r["relative"]["weight_then"]},
        "cut": r["cut"],
        "groups": [{"group": g["group"], **{k: g[k] for k in keep}} for g in r["groups"]],
        "exercises": r["exercises"], "near_best": r["near_best"],
        "hinweis": ("pct ± ci = Änderung über den Zeitraum mit 95-%-Intervall. Nur bei significant=true als "
                    "echten Trend deuten, sonst „gleich geblieben“. Im Cut ist das Ziel, die Kraft je kg zu halten."),
    }
