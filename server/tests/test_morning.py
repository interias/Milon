from datetime import date, datetime

from sqlalchemy import create_engine

from app.metrics import morning

MONDAY = date(2026, 12, 14)
FULL = {"waist_narrowest": 80.5, "abdomen_navel": 84.0}


def test_measure_shows_from_monday_until_waist_and_belly_measured():
    assert morning.measure_task(MONDAY, [])["done"] is False
    late = morning.measure_task(MONDAY.replace(day=16), [])
    assert late["done"] is False and late["overdue"] is True
    # nur Taille reicht nicht
    assert morning.measure_task(MONDAY, [(MONDAY, {"waist_narrowest": 80.5})])["done"] is False
    done = morning.measure_task(MONDAY, [(MONDAY, FULL)])
    assert done["done"] is True and done["value"] == "80,5 / 84 cm"
    # am Folgetag verschwindet die erledigte Kachel, letzte Woche zählt nicht
    assert morning.measure_task(MONDAY.replace(day=15), [(MONDAY, FULL)]) is None
    assert morning.measure_task(MONDAY, [(date(2026, 12, 10), FULL)])["done"] is False


def test_photo_once_a_month():
    assert morning.photo_task(MONDAY, None)["done"] is False
    assert morning.photo_task(MONDAY, date(2026, 11, 20)) is None          # 24 Tage
    assert morning.photo_task(MONDAY, date(2026, 11, 16))["done"] is False  # 28 Tage
    assert morning.photo_task(MONDAY, MONDAY)["done"] is True


def test_tasks_tick_off_from_the_database(monkeypatch, tmp_path):
    eng = create_engine(f"sqlite:///{tmp_path / 'm.db'}")
    with eng.begin() as con:
        con.exec_driver_sql("CREATE TABLE body_measurements (measured_at TIMESTAMP, weight_kg REAL, source TEXT)")
        con.exec_driver_sql("CREATE TABLE checkins (day DATE, energy INT, sick BOOL, hunger INT, extra_food INT)")
        con.exec_driver_sql("CREATE TABLE body_circumference_entries (measured_on DATE, values_json TEXT)")
        con.exec_driver_sql("CREATE TABLE progress_entries (taken_on DATE)")
        con.exec_driver_sql("INSERT INTO progress_entries VALUES ('2026-12-01')")
    monkeypatch.setattr(morning, "engine", eng)
    tuesday = date(2026, 12, 15)
    first = morning.tasks(tuesday)
    assert [t["key"] for t in first["tasks"]] == ["weigh", "checkin", "yesterday", "measure"]
    assert not any(t["done"] for t in first["tasks"]) and first["all_done"] is False

    with eng.begin() as con:
        con.exec_driver_sql("INSERT INTO body_measurements VALUES (?, 73.44, 'scale_ble')", (datetime(2026, 12, 15, 6, 12),))
        con.exec_driver_sql("INSERT INTO checkins VALUES ('2026-12-15', 4, 0, NULL, NULL)")
        con.exec_driver_sql("INSERT INTO checkins VALUES ('2026-12-14', 3, 0, 2, 0)")
        con.exec_driver_sql("INSERT INTO body_circumference_entries VALUES ('2026-12-15', ?)", ('{"waist_narrowest": 80, "abdomen_navel": 84}',))
    done = morning.tasks(tuesday)
    by = {t["key"]: t for t in done["tasks"]}
    assert done["all_done"] is True
    assert by["weigh"]["value"] == "73,4 kg" and by["weigh"]["detail"] == "um 06:12"
    assert by["checkin"]["value"] == "Energie 4"
    assert by["yesterday"]["value"] == "Hunger 2"


def test_missing_tables_mean_nothing_done(monkeypatch, tmp_path):
    monkeypatch.setattr(morning, "engine", create_engine(f"sqlite:///{tmp_path / 'e.db'}"))
    out = morning.tasks(MONDAY)
    assert {t["key"] for t in out["tasks"]} == {"weigh", "checkin", "yesterday", "measure", "photo"}
