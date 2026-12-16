"""Metrik-Endpunkte für das Dashboard. Dünne Wrapper über die reine metrics/-Schicht."""
from __future__ import annotations

from datetime import date, timedelta
from typing import Literal

from fastapi import APIRouter, HTTPException, Query, Response
from pydantic import BaseModel, Field, model_validator

from .. import zwift_worlds
from ..metrics import strength_trend
from ..metrics import calorie_target, egym, gym_cardio, race_prediction, week_plan, weight_phase
from ..metrics import achievements, active_kcal, activity, day_badge, body, composition, cycling, endurance, health, nutrition, run_analysis, run_fitness_service, running, strength, strength_plan, year_review

router = APIRouter(prefix="/metrics", tags=["metrics"])


@router.get("/overview")
def overview() -> dict:
    return {
        "body": body.summary(),
        "running": running.summary(),
        "strength": strength.summary(),
    }


# --- Körper ---
@router.get("/body/summary")
def body_summary() -> dict:
    return body.summary()


@router.get("/body/weight")
def body_weight(days: int = 180) -> list[dict]:
    return body.weight_trend(days)


@router.get("/body/composition")
def body_composition() -> dict:
    return composition.estimate()


@router.get("/body/tdee")
def body_tdee(window_days: int = 14) -> dict:
    return body.adaptive_tdee(window_days)


@router.get("/body/tdee-trend")
def body_tdee_trend(window_days: int = 14, days: int = 180) -> list[dict]:
    return body.tdee_trend(window_days, days)


class WeightPhaseInput(BaseModel):
    start: date
    preset: str


@router.get("/body/weight-rate")
def body_weight_rate() -> dict:
    """Tempo der letzten 4 Wochen (Regression über Einzelwiegungen) gegen den Korridor der Gewichtsphase."""
    return weight_phase.status()


@router.post("/body/weight-phases")
def body_weight_phase_set(body: WeightPhaseInput) -> dict:
    """Phase ab `start` setzen (gleicher Starttag = ersetzen)."""
    try:
        return weight_phase.set_phase(body.start, body.preset)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc


@router.delete("/body/weight-phases/{phase_id}")
def body_weight_phase_delete(phase_id: int) -> dict:
    if not weight_phase.delete_phase(phase_id):
        raise HTTPException(404, "Phase nicht gefunden")
    return {"deleted": phase_id}


@router.get("/body/weight-weekly")
def body_weight_weekly(weeks: int = 12) -> list[dict]:
    return body.weekly_weight(weeks)


@router.get("/body/weight-forecast")
def body_weight_forecast(horizon: int = 30, fit_days: int = 30) -> dict:
    return body.weight_forecast(horizon, fit_days)


# --- Ernährung (FDDB: kcal + Makros) ---
@router.get("/nutrition/summary")
def nutrition_summary() -> dict:
    return nutrition.summary()


@router.get("/nutrition/protein")
def nutrition_protein(days: int = 30) -> list[dict]:
    return nutrition.protein_trend(days)


@router.get("/nutrition/kcal")
def nutrition_kcal(days: int = 30) -> list[dict]:
    return nutrition.kcal_trend(days)


@router.get("/nutrition/target")
def nutrition_target() -> dict:
    return calorie_target.today()


@router.get("/nutrition/today")
def nutrition_today() -> dict:
    return nutrition.today()


@router.get("/nutrition/macro")
def nutrition_macro(macro: Literal["protein", "carb", "fat"] = "carb", days: int = Query(30, ge=7, le=400)) -> list[dict]:
    return nutrition.macro_trend(macro, days)


@router.get("/nutrition/foods")
def nutrition_foods(days: int = Query(30, ge=1, le=400), limit: int = Query(8, ge=1, le=30)) -> dict:
    return nutrition.foods(days, limit)


@router.get("/nutrition/meals")
def nutrition_meals(days: int = Query(30, ge=1, le=400)) -> dict:
    return nutrition.meals(days)


@router.get("/nutrition/daily")
def nutrition_daily(days: int = 30) -> list[dict]:
    return nutrition.daily(days)


@router.get("/body/steps")
def body_steps(days: int = 14) -> dict:
    return body.steps_recent(days)


@router.get("/activity/recent")
def activity_recent(limit: int = 8) -> list[dict]:
    return activity.recent(limit)


@router.get("/activity/active-kcal")
def activity_active_kcal(days: int = Query(default=14, ge=1, le=365)) -> dict:
    return active_kcal.daily(days)


class GymCardioIncline(BaseModel):
    incline_pct: float | None = Field(default=None, ge=0, le=gym_cardio.INCLINE_MAX)  # None = Notiz/Standard


@router.get("/activity/gym-cardio")
def activity_gym_cardio(days: int = Query(default=120, ge=1, le=1100)) -> dict:
    """Cardio-Sätze aus Hevy (Laufband, Spinning, Treppe) mit Steigung und aktiven kcal."""
    return gym_cardio.listing(days)


@router.put("/activity/gym-cardio/{key}")
def activity_gym_cardio_incline(key: str, body: GymCardioIncline) -> dict:
    if not gym_cardio.set_incline(key, body.incline_pct):
        raise HTTPException(404, "Unbekannter Cardio-Satz.")
    return {"ok": True}


@router.get("/activity/day-badge")
def activity_day_badge(day: date | None = None) -> dict:
    """Tages-Badge „Heute geschafft“; Routen nur als anonyme Linienform (siehe metrics/day_badge.py)."""
    today = day_badge._today()
    if day is not None and not today - timedelta(days=366) <= day <= today:
        raise HTTPException(422, "Tag muss im letzten Jahr liegen und darf nicht in der Zukunft sein.")
    return day_badge.badge(day)


@router.get("/year-review")
def year_review_get(year: int | None = Query(default=None, ge=2000, le=2100)) -> dict:
    """Jahresrückblick; unbekanntes Jahr → 404 (ohne Trainingsdaten: `year: null`)."""
    result = year_review.review(year)
    if year is not None and result["year"] is None:
        raise HTTPException(404, "Für dieses Jahr gibt es keine Trainingsdaten.")
    return result


@router.get("/activity/consistency")
def activity_consistency(days: int = 140) -> dict:
    return activity.consistency(days)


@router.get("/activity/compare")
def activity_compare(days: int = 7) -> dict:
    return activity.compare(days)


@router.get("/activity/overview")
def activity_overview() -> dict:
    return activity.overview()


@router.get("/activity/weekly-review")
def activity_weekly_review() -> dict:
    return activity.weekly_review()


# --- Gesundheit (Schritte + Radfahren) ---
@router.get("/health/overview")
def health_overview() -> dict:
    return health.overview()


@router.get("/health/steps")
def health_steps(days: int = 30) -> list[dict]:
    return health.steps_trend(days)


@router.get("/health/steps-today")
def health_steps_today() -> dict:
    return health.steps_today()


@router.get("/health/steps-weekly")
def health_steps_weekly(weeks: int = 12) -> list[dict]:
    return health.steps_weekly(weeks)


@router.get("/health/cycling")
def health_cycling(weeks: int = 12) -> list[dict]:
    return health.cycling_weekly(weeks)


@router.get("/health/cycling-recent")
def health_cycling_recent(limit: int = 8) -> list[dict]:
    return health.cycling_recent(limit)


# --- Rad (Indoor/Zwift) ---
@router.get("/endurance/fitness")
def endurance_fitness(days: int = 180) -> dict:
    return endurance.fitness(max(14, min(days, 1100)))


@router.get("/cycling/summary")
def cycling_summary() -> dict:
    return cycling.summary()


@router.get("/cycling/power-curve")
def cycling_power_curve() -> dict:
    return cycling.power_curve()


@router.get("/cycling/eftp")
def cycling_eftp(weeks: int = 26) -> dict:
    return cycling.eftp(weeks)


@router.get("/cycling/hr-at-power")
def cycling_hr_at_power(ref_power: int | None = None) -> dict:
    return cycling.hr_at_power(ref_power)


@router.get("/cycling/efficiency")
def cycling_efficiency() -> dict:
    return cycling.efficiency()


@router.get("/week")
def week(offset: int = 0) -> dict:
    """Mein Wochenplan: Kalenderwoche relativ zur aktuellen (−1 Vorwoche, +1 nächste)."""
    if not -52 <= offset <= 8:
        raise HTTPException(422, "offset zwischen -52 und 8")
    return week_plan.week(offset)


class WeekGymInput(BaseModel):
    day: date
    program: Literal["ok", "uk"] | None = None


class WeekGymMove(BaseModel):
    from_day: date
    to_day: date


@router.get("/week/today")
def week_today() -> dict:
    """Heute dran: offene/erledigte Einheiten von heute, Anpassungen, Kontext, Briefing-Überschrift."""
    return week_plan.today_focus()


@router.put("/week/gym")
def week_gym(body: WeekGymInput) -> dict:
    """Kraft-Tag setzen (ok/uk) oder löschen (null); im Rad-Plan als Gym-Label, sonst eigene Übersteuerung."""
    week_plan.set_gym(body.day, body.program)
    return {"day": body.day.isoformat(), "program": week_plan.gym_program(body.day)}


@router.post("/week/gym/move")
def week_gym_move(body: WeekGymMove) -> dict:
    """Kraft-Tag verschieben (am Ziel belegt = tauschen)."""
    try:
        week_plan.move_gym(body.from_day, body.to_day)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    return {"from": week_plan.gym_program(body.from_day), "to": week_plan.gym_program(body.to_day)}


@router.get("/cycling/wkg-hr")
def cycling_wkg_hr() -> dict:
    return cycling.wkg_hr()


@router.get("/cycling/zones")
def cycling_zones(weeks: int = 12) -> dict:
    return cycling.zones(weeks)


@router.get("/cycling/rides")
def cycling_rides(limit: int = 20) -> list[dict]:
    return cycling.rides(limit)


@router.get("/cycling/ride/{activity_id}")
def cycling_ride(activity_id: str) -> dict:
    detail = cycling.ride_detail(activity_id)
    if detail is None:
        raise HTTPException(status_code=404, detail="Fahrt nicht gefunden.")
    return detail


@router.get("/cycling/worlds")
def cycling_worlds() -> dict:
    return cycling.worlds()


@router.get("/cycling/tracks/{world}")
def cycling_tracks(world: str) -> dict:
    """Alle Fahrten einer Zwift-Welt als Spuren auf der Karte (Positionen 0..1)."""
    result = cycling.tracks(world)
    if result is None:
        raise HTTPException(404, "Unbekannte Zwift-Welt")
    return result


@router.get("/cycling/map/{world}.jpg")
def cycling_map(world: str, v: str | None = None) -> Response:
    """Kartenbild einer Zwift-Welt (einmal von Zwifts CDN geholt, lokal zwischengespeichert).

    Mit Version in der Adresse (`?v=2`, Client zählt sie bei jeder Bildänderung hoch) unveränderlich cachebar.
    """
    try:
        image = zwift_worlds.map_image(world)
    except Exception as exc:  # noqa: BLE001 -- CDN unreachable or not an image
        raise HTTPException(502, "Kartenbild nicht erreichbar") from exc
    if image is None:
        raise HTTPException(404, "Unbekannte Zwift-Welt")
    cache = "public, max-age=31536000, immutable" if v else "public, max-age=604800"
    return Response(image, media_type="image/jpeg", headers={"Cache-Control": cache})


@router.get("/health/resting-hr")
def health_resting_hr(days: int = 365) -> dict:
    return health.resting_hr_trend(days)


# --- Laufen ---
@router.get("/running/standardized-hr")
def running_standardized_hr() -> dict:
    return run_fitness_service.standardized_hr()


class SensorChange(BaseModel):
    date: str
    label: str = Field(min_length=1, max_length=100)


class FitnessReferenceUpdate(BaseModel):
    rest_hr: float | None = Field(default=None, ge=25, le=120, allow_inf_nan=False)
    rest_source: str | None = Field(default=None, min_length=1, max_length=300)
    max_hr: float | None = Field(default=None, ge=100, le=250, allow_inf_nan=False)
    sensor_change: SensorChange | None = None

    @model_validator(mode="after")
    def validate_update(self):
        if not self.model_fields_set or any(getattr(self, name) is None for name in self.model_fields_set):
            raise ValueError("Mindestens eine ausgefüllte Änderung ist erforderlich.")
        if (self.rest_hr is None) != (self.rest_source is None):
            raise ValueError("Ruhepuls und Messbeschreibung gehören zusammen.")
        return self


@router.get("/running/fitness")
def running_fitness() -> dict:
    return run_fitness_service.fitness()


@router.put("/running/fitness-reference")
def running_fitness_reference(update: FitnessReferenceUpdate) -> dict:
    try:
        return run_fitness_service.update_reference(update.model_dump(exclude_unset=True))
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.get("/running/analysis-sessions")
def running_analysis_sessions() -> list[dict]:
    return run_analysis.analysis_sessions()


class RunAnnotationUpdate(BaseModel):
    category: Literal["auto", "normal", "beast", "trail", "run_walk", "measurement_error"]
    exclude: bool


@router.put("/running/analysis-sessions/{external_id}")
def running_annotate_session(external_id: str, update: RunAnnotationUpdate) -> dict:
    result = run_analysis.annotate_session(external_id, update.category, update.exclude)
    if result is None:
        raise HTTPException(status_code=404, detail="Lauf nicht gefunden")
    return result


@router.get("/running/summary")
def running_summary() -> dict:
    return running.summary()


@router.get("/running/week-overview")
def run_week_overview() -> dict:
    return running.week_overview()


@router.get("/running/volume")
def running_volume(weeks: int = 26) -> list[dict]:
    return running.weekly_volume(weeks)


@router.get("/running/pace")
def running_pace(weeks: int = 26) -> list[dict]:
    return running.pace_trend(weeks)


@router.get("/running/pace-detail")
def running_pace_detail() -> dict:
    return running.pace_detail()


@router.get("/running/vo2")
def running_vo2(days: int = 365) -> list[dict]:
    return running.vo2_trend(days)


@router.get("/running/heart-rate")
def running_heart_rate(weeks: int = 26) -> list[dict]:
    return running.heart_rate_trend(weeks)


@router.get("/running/pace-at-hr")
def running_pace_at_hr(ref_hr: int | None = None, window_weeks: int = 8) -> dict:
    return running.pace_at_hr(ref_hr, window_weeks)


@router.get("/running/easy-hr")
def running_easy_hr(band_pct: float = 5.0) -> dict:
    return running.easy_hr_trend(band_pct)


@router.get("/running/trimp")
def running_trimp(weeks: int = 26) -> dict:
    return running.trimp_weekly(weeks)


@router.get("/running/pace-by-zone")
def running_pace_by_zone() -> dict:
    return running.pace_by_hr_zone()


@router.get("/running/ef")
def running_ef() -> dict:
    return running.ef_trend()


@router.get("/running/recent")
def running_recent(limit: int = Query(3, ge=1, le=20)) -> list[dict]:
    return running.recent_runs(limit)


@router.get("/running/best-efforts")
def running_best_efforts(top: int = 3) -> dict:
    return running.best_efforts(top)


@router.get("/running/race-prediction")
def running_race_prediction() -> dict:
    return race_prediction.predict()


@router.get("/running/achievements")
def running_achievements() -> dict:
    return achievements.evaluate()


# --- Kraft ---
@router.get("/strength/summary")
def strength_summary() -> dict:
    return strength.summary()


@router.get("/strength/tonnage")
def strength_tonnage(weeks: int = 26) -> list[dict]:
    return strength.weekly_tonnage(weeks)


@router.get("/strength/rpe")
def strength_rpe(weeks: int = 26) -> list[dict]:
    return strength.rpe_trend(weeks)


@router.get("/strength/e1rm")
def strength_e1rm(exercise: str, weeks: int = 26) -> list[dict]:
    return strength.e1rm_trend(exercise, weeks)


@router.get("/strength/exercises")
def strength_exercises() -> list[dict]:
    return strength.all_exercises()


@router.get("/strength/exercise")
def strength_exercise(name: str, period: str = "all") -> dict:
    out = strength.exercise_detail(name, period)
    return {**out, "trend": strength_trend.exercise_trend(name)} if out else out


@router.get("/strength/records")
def strength_records(days: int = 120, limit: int = 25) -> list[dict]:
    return strength.personal_records(days, limit)


@router.get("/strength/index")
def strength_index(period: str = "3m") -> dict:
    return strength.strength_index(period)


@router.get("/strength/trend")
def strength_trend_route(period: Literal["1m", "3m", "6m", "12m"] = "3m") -> dict:
    return strength_trend.strength_trend(period)


@router.get("/strength/plan")
def strength_next_training() -> dict:
    return strength_plan.next_training()


class StrengthRuleInput(BaseModel):
    min_reps: int
    target_reps: int


@router.get("/strength/rules")
def strength_rules() -> list[dict]:
    return strength_plan.rule_list()


@router.put("/strength/rules/{key}")
def strength_rule_set(key: str, body: StrengthRuleInput) -> dict:
    try:
        return strength_plan.set_rule(key, body.min_reps, body.target_reps)
    except KeyError:
        raise HTTPException(404, "Unbekannte Planübung.")
    except ValueError as exc:
        raise HTTPException(422, str(exc))


@router.delete("/strength/rules/{key}")
def strength_rule_reset(key: str) -> dict:
    try:
        return strength_plan.reset_rule(key)
    except KeyError:
        raise HTTPException(404, "Unbekannte Planübung.")


class EgymInput(BaseModel):
    day: date | None = None  # leer = heute


@router.get("/strength/egym")
def strength_egym() -> dict:
    return egym.listing()


@router.post("/strength/egym")
def strength_egym_add(body: EgymInput) -> dict:
    try:
        return egym.add(body.day)
    except ValueError as exc:
        raise HTTPException(422, str(exc))


@router.delete("/strength/egym/{day}")
def strength_egym_remove(day: date) -> dict:
    result = egym.remove(day)
    if result is None:
        raise HTTPException(404, "An diesem Tag ist kein eGym-Training eingetragen.")
    return result


@router.get("/strength/volume")
def strength_volume() -> dict:
    return strength_plan.weekly_volume()


@router.get("/strength/energy")
def strength_energy() -> dict:
    return strength.strength_energy()


@router.get("/morning")
def morning_tasks() -> dict:
    from ..metrics import morning
    return morning.tasks()


@router.get("/cut")
def cut_cockpit() -> dict:
    from ..metrics import cut
    return cut.cockpit()


class MaintenanceInput(BaseModel):
    day: date
    on: bool = True


@router.put("/cut/maintenance")
def cut_maintenance(body: MaintenanceInput) -> dict:
    from ..metrics import cut
    return {"days": [d.isoformat() for d in cut.set_maintenance(body.day, body.on)]}


@router.get("/body/weigh-comment")
def weigh_comment() -> dict:
    from ..metrics import cut
    return cut.weigh_comment()


@router.get("/day-plan")
def day_plan_today(day: date | None = None) -> dict:
    from ..metrics import day_plan
    return day_plan.plan(day)


@router.get("/day-plan/history")
def day_plan_history(days: int = Query(14, ge=1, le=60)) -> list[dict]:
    from ..metrics import day_plan
    return day_plan.history(days)


@router.get("/day-plan/templates")
def day_plan_templates() -> list[dict]:
    from ..metrics import day_plan
    return [day_plan.template(k) for k in day_plan.TYPES]


class DayPlanTemplateInput(BaseModel):
    blocks: list[dict] | None = None   # None = zurück auf den Standard


@router.put("/day-plan/templates/{key}")
def day_plan_save_template(key: str, body: DayPlanTemplateInput) -> dict:
    from ..metrics import day_plan
    if key not in day_plan.TYPES:
        raise HTTPException(404, "Unbekannte Tagesart.")
    try:
        return day_plan.save_template(key, body.blocks)
    except ValueError as err:
        raise HTTPException(422, str(err)) from err


class DayPlanChoiceInput(BaseModel):
    day: date
    kind: str | None = None


@router.put("/day-plan/day")
def day_plan_choose(body: DayPlanChoiceInput) -> dict:
    from ..metrics import day_plan
    try:
        day_plan.choose(body.day, body.kind)
    except KeyError as err:
        raise HTTPException(422, "Unbekannte Tagesart.") from err
    return day_plan.plan(body.day)
