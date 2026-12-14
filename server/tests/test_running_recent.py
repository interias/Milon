from datetime import datetime

import pandas as pd
from sqlmodel import create_engine

from app.metrics import running


def test_recent_runs_newest_first_without_garmin_table(tmp_path, monkeypatch):
    monkeypatch.setattr(running, "engine", create_engine(f"sqlite:///{tmp_path / 'x.db'}"))
    starts = [datetime(2026, 12, d, 7, 0) for d in (1, 5, 3, 9)]
    df = pd.DataFrame({"started_at": starts, "distance_km": [5.0, 10.0, 6.0, 8.0], "dur_min": [30.0, 60.0, 36.0, 48.0],
                       "avg_hr": [140.0, None, 150.0, 145.0]})
    df["pace"] = df["dur_min"] / df["distance_km"]
    monkeypatch.setattr(running, "_runs", lambda: df)
    out = running.recent_runs(3)
    assert [r["started_at"][:10] for r in out] == ["2026-12-09", "2026-12-05", "2026-12-03"]
    assert out[0] == {"started_at": "2026-12-09T07:00:00", "distance_km": 8.0, "minutes": 48.0, "pace_sec": 360,
                      "avg_hr": 145, "activity_id": None}
    assert out[1]["avg_hr"] is None
