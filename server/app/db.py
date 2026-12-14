"""DB-Engine, Schema-Erstellung, Session-Dependency."""
from collections.abc import Iterator
import json

from sqlalchemy import func
from sqlalchemy import select as _select
from sqlalchemy.dialects.sqlite import insert as _sqlite_insert
from sqlmodel import Session, SQLModel, create_engine

from . import models  # noqa: F401  -- registriert die Tabellen-Metadaten
from .config import settings

engine = create_engine(
    settings.resolved_database_url(),
    echo=False,
    connect_args={"check_same_thread": False},  # SQLite + FastAPI
)


def init_db() -> None:
    from . import checkins  # noqa: F401 -- register optional self-report table for every entry point
    from . import circumferences  # noqa: F401 -- keep manual measurements independent of imports
    from . import garmin_routes  # noqa: F401 -- routes supplement existing sessions
    from . import garmin_indoor  # noqa: F401 -- indoor/Zwift rides, map positions only, no coordinates
    from . import garmin_moveiq  # noqa: F401 -- watch-detected activities (Move IQ), no coordinates
    from . import garmin_activity, garmin_daily  # noqa: F401 -- source-owned Garmin records
    from . import garmin_weather, run_context, run_reference, coach_actions  # noqa: F401
    from . import garmin_load  # noqa: F401 -- optional Garmin running tolerance
    from .metrics import gym_cardio  # noqa: F401 -- incline overrides for Hevy treadmill sets
    from . import hero  # noqa: F401 -- gamification state (start day, vault claims)
    from . import hero_keystone  # noqa: F401 -- Mythisch+ keystones per dungeon
    from . import hero_events_live  # noqa: F401 -- spontaneous events during a keystone run
    from . import hero_import  # noqa: F401 -- own GPX dungeons and walked tracks
    from . import bike_plan  # noqa: F401 -- imported bike training block (local only)
    from .metrics import week_plan  # noqa: F401 -- gym-day overrides outside a bike plan
    from .metrics import strength_plan  # noqa: F401 -- per-exercise rep rules of the strength plan
    from .metrics import strength_log  # noqa: F401 -- workouts logged in Milon, own templates, Hevy exercise catalog
    from .metrics import weight_phase  # noqa: F401 -- cut/maintain/bulk phases with a rate corridor
    from .metrics import cut  # noqa: F401 -- planned maintenance days during a cut
    from .metrics import day_plan  # noqa: F401 -- workday routine templates and per-day choices
    from . import walkpad  # noqa: F401 -- walking pad sessions from the host recorder
    from . import scale  # noqa: F401 -- body scale readings over Web Bluetooth (raw resistances)

    SQLModel.metadata.create_all(engine)
    _run_migrations()


def _run_migrations() -> None:
    """Leichte, idempotente Spalten-Migrationen fuer bereits bestehende DBs."""
    with engine.begin() as con:
        def cols(table: str) -> set[str]:
            return {row[1] for row in con.exec_driver_sql(f"PRAGMA table_info({table})").fetchall()}

        cr = cols("coach_reports")
        if "prompt" not in cr:
            con.exec_driver_sql("ALTER TABLE coach_reports ADD COLUMN prompt TEXT")
        for col, typ in (("prompt_tokens", "INTEGER"), ("completion_tokens", "INTEGER"), ("cost_usd", "REAL")):
            if col not in cr:
                con.exec_driver_sql(f"ALTER TABLE coach_reports ADD COLUMN {col} {typ}")
        if "visuals" not in cr:
            con.exec_driver_sql("ALTER TABLE coach_reports ADD COLUMN visuals TEXT")
        for col, typ in (("provider", "TEXT"), ("fallback_reason", "TEXT"), ("cache_read_tokens", "INTEGER")):
            if col not in cr:
                con.exec_driver_sql(f"ALTER TABLE coach_reports ADD COLUMN {col} {typ}")
        tables = {r[0] for r in con.exec_driver_sql("SELECT name FROM sqlite_master WHERE type='table'")}
        if "walkpad_sessions" in tables and "source" not in cols("walkpad_sessions"):
            con.exec_driver_sql("ALTER TABLE walkpad_sessions ADD COLUMN source TEXT NOT NULL DEFAULT 'recorder'")
        sync_cols = cols("sync_state")
        if "status" not in sync_cols:
            con.exec_driver_sql("ALTER TABLE sync_state ADD COLUMN status TEXT")
        if "detail" not in sync_cols:
            con.exec_driver_sql("ALTER TABLE sync_state ADD COLUMN detail TEXT")
        if "last_success_at" not in sync_cols:
            con.exec_driver_sql("ALTER TABLE sync_state ADD COLUMN last_success_at DATETIME")
            for source, last_sync, detail in con.exec_driver_sql(
                "SELECT source, last_sync, detail FROM sync_state WHERE status='ok' AND last_sync IS NOT NULL"
            ).fetchall():
                try:
                    result = json.loads(detail or "")
                except (ValueError, TypeError):
                    continue
                if isinstance(result, dict) and result.get("mode") != "not_configured":
                    con.exec_driver_sql("UPDATE sync_state SET last_success_at=? WHERE source=?", (last_sync, source))
        set_cols = cols("workout_sets")
        for col, typ in (("distance_m", "REAL"), ("duration_s", "REAL"), ("custom_metric", "REAL"), ("notes", "TEXT")):
            if set_cols and col not in set_cols:
                con.exec_driver_sql(f"ALTER TABLE workout_sets ADD COLUMN {col} {typ}")
        nut_cols = cols("nutrition_entries")
        for col, typ in (("grams", "REAL"), ("meal", "TEXT"), ("food_ref", "TEXT"), ("brand", "TEXT"),
                         ("category", "TEXT"), ("group_name", "TEXT")):
            if nut_cols and col not in nut_cols:
                con.exec_driver_sql(f"ALTER TABLE nutrition_entries ADD COLUMN {col} {typ}")
        ex_cols = cols("exercise_sessions")
        for col in ("max_hr", "hr_drift_pct"):
            if col not in ex_cols:
                con.exec_driver_sql(f"ALTER TABLE exercise_sessions ADD COLUMN {col} REAL")
        mod_cols = cols("hero_item_mods")
        if mod_cols and "sold" not in mod_cols:
            con.exec_driver_sql("ALTER TABLE hero_item_mods ADD COLUMN sold BOOLEAN NOT NULL DEFAULT 0")
            con.exec_driver_sql("ALTER TABLE hero_item_mods ADD COLUMN gold INTEGER NOT NULL DEFAULT 0")
        if mod_cols and "archived" not in mod_cols:
            con.exec_driver_sql("ALTER TABLE hero_item_mods ADD COLUMN archived BOOLEAN NOT NULL DEFAULT 0")
        if cols("hero_live_points"):
            con.exec_driver_sql("CREATE INDEX IF NOT EXISTS ix_hero_live_points_session_ts "
                                "ON hero_live_points (session, ts)")
        if cols("hero_keystones"):
            con.exec_driver_sql("CREATE INDEX IF NOT EXISTS ix_hero_keystones_session_status "
                                "ON hero_keystones (session, status)")
        set_cols = cols("workout_sets")
        if set_cols and "exercise_template_id" not in set_cols:
            con.exec_driver_sql("ALTER TABLE workout_sets ADD COLUMN exercise_template_id VARCHAR")
            con.exec_driver_sql("CREATE INDEX IF NOT EXISTS ix_workout_sets_exercise_template_id "
                                "ON workout_sets (exercise_template_id)")
        checkin_cols = cols("checkins")
        if checkin_cols and "sick" not in checkin_cols:
            con.exec_driver_sql("ALTER TABLE checkins ADD COLUMN sick BOOLEAN")
        for col in ("hunger", "extra_food"):
            if checkin_cols and col not in checkin_cols:
                con.exec_driver_sql(f"ALTER TABLE checkins ADD COLUMN {col} INTEGER")
        indoor_cols = cols("garmin_indoor_rides")
        if indoor_cols and "track_json" not in indoor_cols:
            con.exec_driver_sql("ALTER TABLE garmin_indoor_rides ADD COLUMN track_json TEXT NOT NULL DEFAULT '{}'")


def get_session() -> Iterator[Session]:
    with Session(engine) as session:
        yield session


def count_rows(session: Session, model, source: str | None = None) -> int:
    q = _select(func.count()).select_from(model)
    if source is not None:
        q = q.where(model.source == source)
    return int(session.execute(q).scalar_one())


def upsert(session: Session, model, rows: list[dict], conflict_cols: list[str],
           update_cols: list[str] | None = None, chunk: int = 400,
           coalesce: bool = False) -> None:
    """Idempotentes Einfuegen via SQLite ON CONFLICT.
    - update_cols=None  -> DO NOTHING (Append: nur neue Zeilen werden geschrieben)
    - update_cols=[...]  -> DO UPDATE der genannten Spalten (z. B. Schritte/Tag)
    - coalesce=True     -> DO UPDATE ueberschreibt vorhandene Werte NICHT mit NULL
                           (COALESCE(neu, alt) — Haertung z. B. fuer HF-Retro-Fill)."""
    for i in range(0, len(rows), chunk):
        batch = rows[i:i + chunk]
        if not batch:
            continue
        stmt = _sqlite_insert(model).values(batch)
        if update_cols:
            if coalesce:
                set_ = {c: func.coalesce(getattr(stmt.excluded, c), model.__table__.c[c])
                        for c in update_cols}
            else:
                set_ = {c: getattr(stmt.excluded, c) for c in update_cols}
            stmt = stmt.on_conflict_do_update(index_elements=conflict_cols, set_=set_)
        else:
            stmt = stmt.on_conflict_do_nothing(index_elements=conflict_cols)
        session.execute(stmt)
