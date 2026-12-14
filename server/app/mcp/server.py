"""Milon MCP-Server (Phase 3): dieselbe metrics-Schicht als MCP-Tools.
In Claude Desktop/Code einhängen (siehe .mcp.json im Repo-Root) und die Fitness-Daten
dort befragen — außerhalb der App. Liest dieselbe SQLite-DB (data/tracker.db).

Start (stdio):  python -m app.mcp.server
"""
from __future__ import annotations
from typing import Literal

from mcp.server.fastmcp import FastMCP

from ..coach import snapshot
from ..db import init_db
from .. import checkins
from ..metrics import achievements, activity, body, composition, health, run_analysis, run_fitness_service, run_zones, running, sleep, strength, strength_trend

mcp = FastMCP("Milon")


@mcp.tool()
def get_personal_run_vo2() -> dict:
    """Eigener VO2-Aequivalent-Trend, keine VO2max-Messung. Kalibrierung und
    Datenalter nennen; Ruhepuls kann Annahme sein, Belastungsreferenz ist keine
    gemessene HFmax. Ueberlappende 8-Wochen-Fenster sind nicht unabhaengig.
    """
    return run_fitness_service.fitness()


@mcp.tool()
def get_standardized_run_hr() -> dict:
    """Experimentelle Lauf-HF bei Minute 30, belegte Pace-Stufen in 30 Sekunden/km.
    Rollierende 8-Wochen-Werte, Lauf-Bootstrap-Intervalle, Lücken und Gründe. Nur hr/ci sind freigegeben;
    exploratory_hr ist diagnostisch. Datenalter/Vergleichsmonate nennen. Kein kausaler
    Fitnessnachweis, Temperatur/Terrain unkontrolliert, keine VO₂max-Messung.
    """
    return run_fitness_service.standardized_hr()


@mcp.tool()
def get_overview() -> dict:
    """Aktuelle Kennzahlen aller drei Bereiche: Körper, Laufen, Kraft."""
    return {"body": body.summary(), "running": running.summary(), "strength": strength.summary()}


@mcp.tool()
def get_snapshot() -> str:
    """Kompakter Text-Snapshot aller Kernmetriken (schnelle Gesamtlage)."""
    return snapshot.snapshot_text()


@mcp.tool()
def get_weight_trend(days: int = 90) -> list:
    """Gewichtsverlauf (Tageswert, 7-Tage-Mittel, EWMA) der letzten N Tage."""
    return body.weight_trend(days)


@mcp.tool()
def get_body_composition() -> dict:
    """Taillenumfang, Taille/Größe und Körperfett als Spanne (bf_low..bf_high) mit fettfreier Masse je
    Taillenmessung. Nie als Einzelwert lesen: oben Taillenformel (RFM), unten blinde Fotobewertung."""
    return composition.estimate()


@mcp.tool()
def get_tdee() -> dict:
    """Adaptives TDEE / echtes Defizit: Ø-Intake, Defizit pro Tag, Gewichtsänderung im Fenster."""
    return body.adaptive_tdee()


@mcp.tool()
def get_steps(days: int = 14) -> dict:
    """Tagesschritte + 7-Tage-Schnitt."""
    return body.steps_recent(days)


@mcp.tool()
def get_running_volume(weeks: int = 12) -> list:
    """Wochen-Laufvolumen (km) + Anzahl Läufe."""
    return running.weekly_volume(weeks)


@mcp.tool()
def get_pace_trend(weeks: int = 12) -> list:
    """Pace-Trend (min/km) je Woche (niedriger = schneller)."""
    return running.pace_trend(weeks)


@mcp.tool()
def get_vo2max_trend(days: int = 365) -> list:
    """VO2max-Verlauf (Uhr-Schätzung, Trend zählt)."""
    return running.vo2_trend(days)


@mcp.tool()
def get_run_heart_rate(weeks: int = 12) -> list:
    """Herzfrequenz je Woche über alle Läufe mit HF: Ø-HF, Max-HF, aerobe Effizienz ef
    (Meter pro Herzschlag, höher = fitter) + Ø-Drift (HF 2. vs. 1. Hälfte in %)."""
    return running.heart_rate_trend(weeks)


@mcp.tool()
def get_hero() -> dict:
    """Heldenreise (Gamification im WoW-Stil): gewählte Klasse (hero.class) und natürliche Neigung
    (hero.affinity, aus Ausdauer-Anteil × Intensität der letzten 90 Tage, class_detail), Passung,
    Meisterschaft, Spezialisierung, Level/XP,
    Ruhebonus, Attribute 0–100 (aus VO₂max, 5-km-Zeit, Kraftindex, Trainingstagen, Schlaf,
    Schritten), Wochentruhe (Slots bei 1/3/4 Läufen) und Inventar. Spiel-Ebene — die echten
    Kennzahlen kommen aus den übrigen Tools."""
    from .. import hero
    return hero.overview()


@mcp.tool()
def get_run_achievements() -> dict:
    """Lauf-Achievements (sammelbare Trophäen, WoW-Style): summary (Gesamtpunkte, erreichte/
    gesamte Trophäen, Läufer-Level + Titel) + vollständige Liste aller Erfolge mit earned-Status,
    Punkten, Stufe (bronze/silber/gold/platin) und Fortschritt. Gut zum Motivieren/Feiern."""
    return achievements.evaluate()


@mcp.tool()
def get_run_records() -> dict:
    """Lauf-Bestzeiten: Top-3 Best-Effort-Splits je Standard-Distanz (1/5/10/15/20 km =
    schnellstes zusammenhängendes Fenster INNERHALB eines Laufs, nicht die Gesamtzeit) +
    weitere Rekorde (längster Lauf, größte Wochendistanz, beste aerobe Effizienz).
    Distanzen ohne qualifizierten Lauf haben eine leere entries-Liste (nie so weit gelaufen).
    race_prediction = Wettkampf-Prognose 5 km bis Marathon je HFmax-Annahme (180/170): Zeit
    ± Unsicherheit beim nötigen Renn-Puls, floor = Riegel aus Bestzeiten; reliable=false =
    ohne Grundlage. Schätzung aus Training, nicht aus Rennen."""
    from ..metrics import race_prediction
    return {**running.best_efforts(), "race_prediction": race_prediction.predict()}


@mcp.tool()
def get_week_plan(offset: int = 0) -> dict:
    """Mein Wochenplan (Mo–So; offset 0 = aktuelle Woche, -1 = Vorwoche, 1 = nächste): geplant vs. erledigt über
    Rad-Plan, Kraft (Milon OK/UK), Arme zu Hause, zwei Cardio-Plätze (Lauf oder Rad) und Lauf, Summen, harte Einheiten (höchstens 2 Rad + Lauf), Regel-Hinweise und je Tag
    die Einheiten mit Farbe. Krankheitstage sind pausiert, kein Versäumnis."""
    from ..metrics import week_plan
    return week_plan.compact(max(-52, min(8, offset)))


@mcp.tool()
def get_cycling_power() -> dict:
    """Indoor-Rad (Zwift/Rolle): eFTP + W/kg, ausgedünnte Leistungskurve, Puls bei Referenzleistung und
    Effizienz Leistung/Puls mit Signifikanz-Urteil, letzte Fahrten, Form (TSB, pulsbasiert über Lauf + Rad).
    Urteil nur bei significant=true als echten Trend deuten. Watt-TSS nie mit Lauflast verrechnen;
    Form-TRIMP (HFmax-Setting) ist nicht direkt mit dem TRIMP aus get_run_fitness_trends vergleichbar."""
    from ..coach import rad
    return rad.power_overview()


@mcp.tool()
def get_run_fitness_trends() -> dict:
    """Lauf-Fitness-Entwicklung mit Signifikanz-Urteil (95%-CI, Lauf-Level-Regression):
    pace_at_hr (Pace bei Referenzpuls), easy_hr (Ø-HF im Locker-Korridor), trimp
    (Wochen-Trainingslast), pace_by_zone (Ø-Pace je physiologischer Puls-Zone Z1-Z4 in
    %HFmax: Z1<70/Z2 70-80/Z3 80-90/Z4≥90 %, Δ/Monat als Punkt-Schätzer OHNE Signifikanz;
    ACHTUNG Zonen-Wanderung: fittere Läufe rutschen in tiefere Zonen — Zonen-Slopes
    unterschätzen den Fortschritt systematisch),
    resting_hr (Ruhepuls). trend.verdict nur bei significant=true als echten Trend deuten."""
    return {
        "pace_at_hr": running.pace_at_hr(),
        "easy_hr": running.easy_hr_trend(),
        "trimp": running.trimp_weekly(),
        "pace_by_zone": running.pace_by_hr_zone(),
        "resting_hr": health.resting_hr_trend(),
    }


@mcp.tool()
def get_strength_summary() -> dict:
    """Kraft-Überblick: Hauptübungen (e1RM/Peak/Sätze), Wochen-Tonnage, Ø-RPE."""
    return strength.summary()


@mcp.tool()
def get_exercises() -> list:
    """Alle Kraftübungen mit e1RM/Peak/Sätzen, gruppiert nach Muskelgruppe (Feld 'muscle')."""
    return strength.all_exercises()


@mcp.tool()
def get_tonnage(weeks: int = 12) -> list:
    """Wochen-Tonnage (kg) der letzten N Wochen."""
    return strength.weekly_tonnage(weeks)


@mcp.tool()
def get_rpe_trend(weeks: int = 12) -> list:
    """Wöchentlicher Ø-RPE (Ermüdungssignal)."""
    return strength.rpe_trend(weeks)


@mcp.tool()
def get_e1rm_trend(exercise: str, weeks: int = 26) -> list:
    """e1RM-Verlauf einer bestimmten Übung (genauer Name, z. B. 'Squat (Langhantel)')."""
    return strength.e1rm_trend(exercise, weeks)


@mcp.tool()
def get_recent_activity(limit: int = 10) -> list:
    """Letzte Aktivitäten: Läufe, Kraft-Workouts und Radfahrten (Indoor/Zwift + GPS), neueste zuerst."""
    return activity.recent(limit)


@mcp.tool()
def get_health_overview() -> dict:
    """Allgemeine Gesundheitswerte: Schritte (heute/Ø7T/Ø30T) + Radfahren (gesamt/30T/diese Woche/Ø-Speed)."""
    return health.overview()


@mcp.tool()
def get_cycling_volume(weeks: int = 12) -> list:
    """Wochen-Radvolumen (km) + Anzahl Fahrten der letzten N Wochen (exercise_type 4 = Radfahren)."""
    return health.cycling_weekly(weeks)


@mcp.tool()
def get_forecast() -> dict:
    """30-Tage-Prognose (linearer Trend) für das Gewicht: aktuell -> projiziert, Δ/Woche, Δ/Monat."""
    return {"weight": body.weight_forecast()}


@mcp.tool()
def get_strength_index(period: str = "3m") -> dict:
    """Kraft-Trend mit Spanne: Änderung in % ± 95-%-Intervall aus allen Trainingstagen (Muskelgruppen
    gleich gewichtet, nur ähnliche Wdh. ±3), absolut und je kg Körpergewicht, je Muskelgruppe, Kilo-Vergleich
    je Übung, Anteil nahe Bestform. Nur bei significant=true als Trend deuten. period = 1m|3m|6m|12m."""
    return strength_trend.coach_view(period if period in strength_trend.PERIODS else "3m")


@mcp.tool()
def get_strength_energy() -> dict:
    """Zusammenhang Gesamtstärke ↔ Energiebilanz (TDEE/Defizit), wöchentlich aligned.
    corr_index_deficit describes levels; corr_change_deficit compares index changes from the
    previous available week with energy balance. Both are descriptive, not causal evidence.
    Null correlations are unavailable, not zero. recent_* and phase_label describe recent weeks;
    legacy phase keys such as recomp do not demonstrate recomposition. Read caveat."""
    return strength.strength_energy()


@mcp.tool()
def get_run_zones() -> dict:
    """Five %HRmax reference zones with observed, equally run-weighted pace distributions.
    Current watch wins; historical fallback is labeled per zone. Missing pace is unavailable,
    P10–P90 is not a confidence interval and an observed peak does not establish HRmax."""
    return run_zones.zones()


@mcp.tool()
def get_sleep_overview(days: int = 90) -> dict:
    """Main sleep, naps and coverage by watch; window duration is not sleep duration."""
    return sleep.overview(max(1, min(days, 1825)))


@mcp.tool()
def get_sleep_performance(kind: Literal["run", "strength"] = "run", source: Literal["current", "legacy", "all"] = "current", days: int = 180) -> dict:
    """Prior-night sleep versus run EF or comparable exercise strength changes, separated by device.
    Exploratory correlations are descriptive, not evidence of causation. Read method and coverage."""
    return sleep.performance(kind, source, max(1, min(days, 1825)))


@mcp.tool()
def get_coach_actions() -> list:
    """User-accepted weekly actions, voluntary feedback and descriptive metric comparisons.
    Read only: never infer acceptance or failure from free text or missing feedback.
    Coverage and device boundaries apply; observed changes do not demonstrate causality."""
    from .. import coach_actions
    return coach_actions.coach_context()


@mcp.tool()
def get_checkin_summary(days: int = 30) -> dict:
    """Optional self-reported energy and effort (1–5), counts and coverage; missing is unknown."""
    return checkins.summary(max(1, min(days, 365)))


@mcp.tool()
def get_weekly_review() -> dict:
    """Training, weight, sleep and check-ins for seven completed local calendar days."""
    return activity.weekly_review()


@mcp.tool()
def get_garmin_recovery(days: int = 14) -> dict:
    """Direct Garmin recovery observations with dates; missing HRV baseline stays unknown.
    Readiness and Body Battery reuse sleep/HRV inputs, not independent evidence or clearance to train.
    Garmin resting HR is distinct from historical HC resting-HR entries. No GPS or raw recordings."""
    from .. import garmin_daily
    return garmin_daily.coach_summary(max(1, min(days, 90)))


@mcp.tool()
def get_running_intensity(weeks: int = 8) -> dict:
    """Time-weighted Milon HRmax zones from complete Garmin runs; missing coverage is not zero training."""
    from ..metrics import run_insights
    return run_insights.weekly_zones(max(1, min(26, weeks)))


@mcp.tool()
def get_recovery_performance(metric: Literal["sleep", "hrv", "energy"] = "hrv",
                             kind: Literal["run", "strength"] = "run", days: int = 180) -> dict:
    """Exploratory prior-night sleep/HRV or same-day subjective energy versus training.
    One point per day, device-separated. Correlation, including detrended values, never proves causality."""
    from ..metrics import recovery_analysis
    return recovery_analysis.performance(metric, kind, days=max(7, min(365, days)))


def main() -> None:
    # MCP liest tracker.db direkt (laeuft NICHT im Container) -> Spalten-Migrationen
    # muessen auch hier laufen, sonst bricht die Metrik-Schicht nach einem git pull,
    # bevor der FastAPI-Server einmal mit dem neuen Code gestartet wurde.
    init_db()
    mcp.run()  # stdio


if __name__ == "__main__":
    main()
