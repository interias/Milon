import sqlite3

import pytest
from sqlalchemy import event
from sqlalchemy.engine import Engine
from sqlmodel import SQLModel, create_engine

from app import data_cache
from app import models  # noqa: F401 - registriert die Tabellen in SQLModel.metadata
from app.coach import client
from app.config import settings

# Tests tauschen Engines je Modul aus; der Datenstand-Schlüssel sähe das nicht.
data_cache.ENABLED = False


@event.listens_for(Engine, "connect")
def _fast_sqlite(dbapi_connection, _record):
    """Test-DBs sind Wegwerf-Dateien: kein fsync je Anweisung. Unter Windows kostete das Anlegen aller
    Tabellen sonst ~1 s je Test-DB (mit diesen Pragmas ~0,03 s)."""
    if isinstance(dbapi_connection, sqlite3.Connection):
        dbapi_connection.execute("PRAGMA synchronous=OFF")
        dbapi_connection.execute("PRAGMA journal_mode=MEMORY")


@pytest.fixture(autouse=True)
def _fresh_sync_seen():
    """Letzte Abgleich-Zeiten im Speicher gelten je Prozess; Tests starten ohne."""
    from app import sync_seen
    sync_seen._seen.clear()
    yield
    sync_seen._seen.clear()


@pytest.fixture(autouse=True)
def _no_real_llm_provider(monkeypatch):
    """server/.env may hold a real ANTHROPIC_API_KEY; tests must never reach the live API."""
    monkeypatch.setattr(settings, "anthropic_api_key", "")
    monkeypatch.setattr(settings, "llm_provider", "")
    monkeypatch.setattr(settings, "anthropic_model", type(settings).model_fields["anthropic_model"].default)


@pytest.fixture(autouse=True)
def _code_default_sources(monkeypatch):
    """server/.env switches Health Connect off; tests start from the code default."""
    monkeypatch.setattr(settings, "health_connect_enabled", True)


@pytest.fixture(autouse=True)
def _no_real_hevy(monkeypatch):
    """Der Plan-Schreiber setzt Hevy-Routinen; Tests dürfen nie das echte Konto beschreiben."""
    monkeypatch.setattr(settings, "hevy_api_key", "")


@pytest.fixture(autouse=True)
def _default_nutrition_source(monkeypatch):
    """server/.env selects the live food diary (biss); tests start from the code default and never call BISS."""
    monkeypatch.setattr(settings, "nutrition_source", "fddb")
    monkeypatch.setattr(settings, "calorie_target_kcal", 0.0)
    monkeypatch.setattr(settings, "calorie_deficit_kcal", 0.0)
    monkeypatch.setattr(settings, "calorie_deficit_since", None)
    monkeypatch.setattr(settings, "protein_target_g", 0.0)  # .env may fix 160 g; tests use 1.8 g/kg


@pytest.fixture(scope="session")
def _costs_engine(tmp_path_factory):
    engine = create_engine(f"sqlite:///{tmp_path_factory.mktemp('costs') / 'costs.db'}",
                           connect_args={"check_same_thread": False})
    SQLModel.metadata.create_all(engine)
    yield engine
    engine.dispose()


@pytest.fixture(autouse=True)
def _no_real_cost_db(monkeypatch, _costs_engine):
    """Die Budget-Pruefung (client._skip_reason, GET /settings) liest coach_reports; nie aus data/tracker.db."""
    monkeypatch.setattr(client, "engine", _costs_engine)


@pytest.fixture(scope="session")
def _world_engine(tmp_path_factory):
    engine = create_engine(f"sqlite:///{tmp_path_factory.mktemp('world') / 'world.db'}",
                           connect_args={"check_same_thread": False})
    SQLModel.metadata.create_all(engine)
    yield engine
    engine.dispose()


@pytest.fixture(autouse=True)
def _no_real_world_db(monkeypatch, _world_engine):
    """hero_world liest Radfahrten und eigene Strecken über sein engine; Tests, die nur _routes mocken,
    dürfen dabei nie data/tracker.db öffnen. Tests mit eigener DB setzen hero_world.engine danach selbst."""
    from app import hero_world
    monkeypatch.setattr(hero_world, "engine", _world_engine)


@pytest.fixture(scope="session")
def _ride_engine(tmp_path_factory):
    from app import bike_plan, garmin_indoor, garmin_moveiq  # noqa: F401 -- registriert garmin_indoor_*/bike_plan_*/garmin_moveiq* vor create_all
    engine = create_engine(f"sqlite:///{tmp_path_factory.mktemp('rides') / 'rides.db'}",
                           connect_args={"check_same_thread": False})
    SQLModel.metadata.create_all(engine)
    yield engine
    engine.dispose()


@pytest.fixture(autouse=True)
def _no_real_ride_db(monkeypatch, _ride_engine):
    """Fahrten zählen als Trainingstage (activity.*, weekly_journal); cycling/health lesen sie über ihr
    eigenes engine und dürfen in Tests nie data/tracker.db öffnen. Tests mit eigener DB setzen es danach selbst."""
    from app import bike_plan, garmin_moveiq
    from app.metrics import cycling, health
    monkeypatch.setattr(garmin_moveiq, "engine", _ride_engine)  # erkannte Fahrten (Move IQ)
    monkeypatch.setattr(cycling, "engine", _ride_engine)
    monkeypatch.setattr(health, "engine", _ride_engine)
    monkeypatch.setattr(bike_plan, "engine", _ride_engine)  # Morgenbriefing liest den Rad-Plan
    from app.metrics import gym_cardio
    monkeypatch.setattr(gym_cardio, "engine", _ride_engine)  # Hevy-Cardio-Sätze (active_kcal)


@pytest.fixture(scope="session")
def _indoor_engine(tmp_path_factory):
    from app import garmin_indoor  # noqa: F401 -- registriert garmin_indoor_* vor create_all
    engine = create_engine(f"sqlite:///{tmp_path_factory.mktemp('indoor') / 'indoor.db'}",
                           connect_args={"check_same_thread": False})
    SQLModel.metadata.create_all(engine)
    yield engine
    engine.dispose()


@pytest.fixture(autouse=True)
def _no_real_indoor_db(monkeypatch, _indoor_engine):
    """Jeder Garmin-Sync mit gemocktem Client reicht Indoor-Fahrten an garmin_indoor weiter; der darf
    nie data/tracker.db öffnen. Tests mit eigener DB setzen garmin_indoor.engine danach selbst."""
    from app import garmin_indoor
    monkeypatch.setattr(garmin_indoor, "engine", _indoor_engine)


@pytest.fixture(scope="session")
def _walkpad_engine(tmp_path_factory):
    from app import walkpad  # noqa: F401 -- registriert walkpad_sessions vor create_all
    engine = create_engine(f"sqlite:///{tmp_path_factory.mktemp('walkpad') / 'walkpad.db'}",
                           connect_args={"check_same_thread": False})
    SQLModel.metadata.create_all(engine)
    yield engine
    engine.dispose()


@pytest.fixture(autouse=True)
def _no_real_walkpad_db(monkeypatch, _walkpad_engine):
    """Jeder Garmin-Sync (gemockter Client) lädt Laufband-Walks hoch und liest Uhr-Schritte; nie aus data/tracker.db."""
    from app import walkpad
    monkeypatch.setattr(walkpad, "engine", _walkpad_engine)
    monkeypatch.setattr(walkpad, "_weights", lambda: None)  # ACSM-kcal liest sonst das Gewicht aus tracker.db
    monkeypatch.setattr(settings, "walkpad_token", "")


@pytest.fixture(autouse=True)
def _no_real_week_plan(request, monkeypatch):
    """Briefing und Wochenbericht lesen die Wochenseite (viele Quellen + Wetter-Netz); außerhalb der
    eigenen Tests nie gegen data/tracker.db oder Open-Meteo."""
    if request.module.__name__.endswith("test_week_plan"):
        return
    from app.metrics import week_plan
    monkeypatch.setattr(week_plan, "briefing_lines", lambda day: [])
    monkeypatch.setattr(week_plan, "compact", lambda *args, **kwargs: {})


@pytest.fixture(autouse=True)
def _no_real_active_kcal(monkeypatch):
    """Das Verbrauchsmodell holt die aktiven kcal aus vielen Quellen; in Tests ohne Bewegung (eigene Tests
    reichen eine Serie direkt an `expenditure.run`)."""
    import pandas as pd
    from app.metrics import expenditure
    monkeypatch.setattr(expenditure, "_active_series", lambda start, end: pd.Series(dtype=float))


@pytest.fixture(autouse=True)
def _no_real_waists(monkeypatch):
    """Die Körperzusammensetzung liest Taillenmessungen über die gemeinsame Engine; in Tests keine
    (eigene Tests setzen `composition._waists`)."""
    import pandas as pd
    from app.metrics import composition
    monkeypatch.setattr(composition, "_waists", lambda: pd.Series(dtype=float))


@pytest.fixture(scope="session")
def _phase_engine(tmp_path_factory):
    from app.metrics import cut, weight_phase
    engine = create_engine(f"sqlite:///{tmp_path_factory.mktemp('phases') / 'phases.db'}",
                           connect_args={"check_same_thread": False})
    SQLModel.metadata.create_all(engine, tables=[weight_phase.WeightPhase.__table__, cut.MaintenanceDay.__table__])
    yield engine
    engine.dispose()


@pytest.fixture(autouse=True)
def _no_real_weight_phase_db(monkeypatch, _phase_engine):
    """body.weight_trend liest Gewichtsphasen; Tests nie aus data/tracker.db. Eine DB für alle Tests,
    vor jedem Test geleert (eine neue Datei je Test kostete spürbar Zeit)."""
    from sqlalchemy import delete
    from app.metrics import cut, weight_phase
    with _phase_engine.begin() as con:
        con.execute(delete(weight_phase.WeightPhase.__table__))
        con.execute(delete(cut.MaintenanceDay.__table__))
    monkeypatch.setattr(weight_phase, "engine", _phase_engine)
    monkeypatch.setattr(cut, "engine", _phase_engine)  # Erhaltungstage (Kalorienziel liest sie)
