from datetime import date, datetime

import pytest
from sqlmodel import SQLModel, create_engine

from app.metrics import day_plan

MON = date(2026, 12, 14)


@pytest.fixture(autouse=True)
def _db(tmp_path, monkeypatch):
    engine = create_engine(f"sqlite:///{tmp_path / 'plan.db'}", connect_args={"check_same_thread": False})
    SQLModel.metadata.create_all(engine, tables=[day_plan.DayPlanTemplate.__table__, day_plan.DayPlanChoice.__table__])
    monkeypatch.setattr(day_plan, "engine", engine)
    monkeypatch.setattr(day_plan, "_gym_program", lambda d: "ok" if d.weekday() in (0, 2, 4) else None)
    monkeypatch.setattr(day_plan, "_sleep", lambda d: None)
    monkeypatch.setattr(day_plan, "_moveiq", lambda d: [])
    monkeypatch.setattr(day_plan, "_sessions", lambda d: [])
    monkeypatch.setattr(day_plan, "_steps", lambda d: None)
    monkeypatch.setattr(day_plan, "_weather_noon", lambda d: None)
    monkeypatch.setattr(day_plan, "_set_gym", lambda d, p: None)  # never write the real week plan


def test_kind_follows_week_plan_choice_and_weekend():
    assert day_plan.day_kind(MON)[0] == "gym"
    assert day_plan.day_kind(date(2026, 12, 15))[0] == "lauf"   # trains daily: no gym planned → run/ride
    assert day_plan.day_kind(date(2026, 12, 19))[0] == "wochenende"
    day_plan.choose(date(2026, 12, 15), "ruhe")
    assert day_plan.day_kind(date(2026, 12, 15)) == ("ruhe", "selbst gewählt")
    day_plan.choose(date(2026, 12, 15), None)
    assert day_plan.day_kind(date(2026, 12, 15))[0] == "lauf"


def test_actual_training_beats_the_plan(monkeypatch):
    monkeypatch.setattr(day_plan, "_sessions", lambda d: [("lauf", datetime(2026, 12, 14, 7, 5))])
    assert day_plan.day_kind(MON) == ("lauf", "Lauf erkannt")          # swapped: ran on a gym day
    monkeypatch.setattr(day_plan, "_sessions", lambda d: [("gym", datetime(2026, 12, 15, 16, 0))])
    assert day_plan.day_kind(date(2026, 12, 15)) == ("gym", "Gym-Training erkannt")
    monkeypatch.setattr(day_plan, "_sessions", lambda d: [("arme", datetime(2026, 12, 15, 12, 0))])
    assert day_plan.day_kind(date(2026, 12, 15))[0] == "lauf"          # arms at home are not the gym


def test_gym_plan_names_the_program_and_picks_bike_or_car(monkeypatch):
    monkeypatch.setattr(day_plan, "_weather_noon", lambda d: {"wet": True, "temp": 4, "rain_prob": 80})
    p = day_plan.plan(MON, now=datetime(2026, 12, 14, 7, 0))
    titles = [b["title"] for b in p["blocks"]]
    assert "Gym · Oberkörper (Milon OK)" in titles
    go = next(b for b in p["blocks"] if b["title"].startswith("Ausloggen"))
    assert go["note"].startswith("Nass um 12 → Auto + 20 min Laufband")
    assert next(b for b in p["blocks"] if b["title"] == "Licht aus")["start"] == "20:45"


def test_checks_from_watch_data(monkeypatch):
    monkeypatch.setattr(day_plan, "_sleep", lambda d: {
        MON: {"start": datetime(2026, 12, 13, 20, 55), "end": datetime(2026, 12, 14, 5, 2), "asleep": 470},
        date(2026, 12, 15): {"start": datetime(2026, 12, 14, 21, 40), "end": datetime(2026, 12, 15, 4, 30), "asleep": 380},
    }.get(d))
    monkeypatch.setattr(day_plan, "_moveiq", lambda d: [("walking", datetime(2026, 12, 14, 9, 37), datetime(2026, 12, 14, 10, 12)),
                                                        ("walking", datetime(2026, 12, 14, 12, 22), datetime(2026, 12, 14, 12, 40))])
    monkeypatch.setattr(day_plan, "_sessions", lambda d: [("gym", datetime(2026, 12, 14, 16, 20))])
    monkeypatch.setattr(day_plan, "_steps", lambda d: 11_200)
    cs = {c["key"]: c for c in day_plan.checks(MON, "gym", now=datetime(2026, 12, 15, 10, 0))}
    assert "wake" not in cs and "lights" not in cs                     # times are guidance only
    assert cs["sleep"]["state"] == "hit" and cs["sleep"]["detail"] == "7,8 h · 7,5 h geschafft"
    assert cs["walk"]["state"] == "hit" and cs["walk"]["detail"] == "35 min ab 09:37"   # later than planned still counts
    assert cs["training"]["state"] == "hit" and cs["training"]["detail"] == "Gym 16:20"   # any time counts
    assert cs["steps"]["state"] == "hit"
    short = {c["key"]: c for c in day_plan.checks(date(2026, 12, 15), "gym", now=datetime(2026, 12, 15, 10, 0))}
    assert short["sleep"]["state"] == "miss" and short["sleep"]["detail"] == "6,3 h · 7,5 h wären besser"


def test_open_checks_before_their_time_and_no_sleep_data_does_not_count():
    cs = {c["key"]: c["state"] for c in day_plan.checks(MON, "gym", now=datetime(2026, 12, 14, 9, 0))}
    assert cs["walk"] == "open" and cs["training"] == "open" and cs["steps"] == "open" and "sleep" not in cs
    later = day_plan.lights_out(MON, now=datetime(2026, 12, 15, 13, 0))
    assert later["state"] == "none"


def test_custom_template_validation_and_reset():
    with pytest.raises(ValueError):
        day_plan.save_template("ruhe", [{"start": "10:00", "end": "09:00", "title": "x", "kind": "deep"}])
    t = day_plan.save_template("ruhe", [{"start": "6:00", "end": "7:30", "title": "Deep Work", "kind": "deep"}])
    assert t["custom"] and t["blocks"][0]["start"] == "06:00"
    assert day_plan.save_template("ruhe", None)["custom"] is False


def test_week_plan_is_the_one_truth_for_todays_training(monkeypatch):
    """B2: a chosen day kind sets the times; the training comes from the week plan and the choice writes it back."""
    gym = {MON: "ok"}
    monkeypatch.setattr(day_plan, "_gym_program", lambda d: gym.get(d))
    monkeypatch.setattr(day_plan, "_set_gym", lambda d, p: gym.__setitem__(d, p) if p else gym.pop(d, None))
    monkeypatch.setattr(day_plan, "_due_program", lambda: "uk")
    # A run template on a planned gym day still names the gym program in its training block.
    p = day_plan.plan(MON, now=datetime(2026, 12, 14, 7, 0))
    assert p["program"] == "ok" and "Gym · Oberkörper (Milon OK)" in [b["title"] for b in p["blocks"]]
    # Choosing "lauf" drops the gym day from the week plan, choosing "gym" adds the due program.
    day_plan.choose(MON, "lauf")
    assert MON not in gym and day_plan.plan(MON, now=datetime(2026, 12, 14, 7, 0))["program"] is None
    tue = date(2026, 12, 15)
    day_plan.choose(tue, "gym")
    assert gym[tue] == "uk"
    titles = [b["title"] for b in day_plan.plan(tue, now=datetime(2026, 12, 15, 7, 0))["blocks"]]
    assert "Gym · Unterkörper (Milon UK)" in titles and "Ausloggen & los zum Gym" in titles
