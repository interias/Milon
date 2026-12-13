from datetime import date

import pandas as pd

from app.metrics import health

TODAY = date(2026, 12, 13)
DAYS = pd.date_range("2026-12-05", "2026-12-13")


def run(monkeypatch, steps):
    monkeypatch.setattr(health, "_steps", lambda: pd.DataFrame({"day": DAYS, "steps": steps}))
    monkeypatch.setattr(health, "_steps_fetched_at", lambda day: "11:30")
    return health.steps_today(TODAY)


def test_goal_remaining_and_last_seven_days(monkeypatch):
    #        05.   06.    07.    08.   09.    10.    11.    12.   13.
    steps = [3000, 12000, 11000, 9000, 10500, 10000, 12500, 4000, 6000]
    r = run(monkeypatch, steps)
    assert r["steps"] == 6000 and r["remaining"] == 4000 and not r["reached"] and r["fetched_at"] == "11:30"
    assert r["yesterday"] == 4000 and r["days7"] == 7 and r["goal_days7"] == 5   # 06., 07., 09., 10., 11.
    assert r["avg7"] == round(sum(steps[1:8]) / 7)
    assert r["streak"] == 0                                                       # yesterday below goal


def test_streak_runs_back_from_yesterday_and_counts_today_once_reached(monkeypatch):
    steps = [3000, 12000, 11000, 9000, 10500, 10000, 12500, 10000, 10200]
    r = run(monkeypatch, steps)
    assert r["reached"] and r["remaining"] == 0
    assert r["streak"] == 5                                                       # 09.–12. + today; 08. breaks it


def test_no_steps_today_yet(monkeypatch):
    monkeypatch.setattr(health, "_steps", lambda: pd.DataFrame({"day": DAYS[:-1], "steps": [1] * 8}))
    monkeypatch.setattr(health, "_steps_fetched_at", lambda day: None)
    r = health.steps_today(TODAY)
    assert r["steps"] == 0 and r["remaining"] == 10000 and r["fetched_at"] is None
