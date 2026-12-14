"""Vorschaubilder der Fortschrittsfotos: /media/progress/<datei>?w=…"""
from io import BytesIO

from fastapi.testclient import TestClient
from PIL import Image

from app.api import progress


def _client(tmp_path, monkeypatch):
    monkeypatch.setattr(progress, "PROGRESS_DIR", tmp_path)
    monkeypatch.setattr(progress, "THUMB_DIR", tmp_path / "thumbs")
    from app.main import app
    return TestClient(app)


def _photo(tmp_path, name="a" * 32 + ".jpg", size=(810, 1080)):
    Image.new("RGB", size, (200, 120, 90)).save(tmp_path / name, "JPEG", quality=90)
    return name


def test_thumbnail_is_generated_once_and_immutable(tmp_path, monkeypatch):
    api = _client(tmp_path, monkeypatch)
    name = _photo(tmp_path)
    r = api.get(f"/media/progress/{name}?w=320")
    assert r.status_code == 200 and r.headers["content-type"] == "image/jpeg"
    assert "immutable" in r.headers["cache-control"]
    with Image.open(BytesIO(r.content)) as img:
        assert img.size == (320, 427)
    thumb = tmp_path / "thumbs" / "320" / name
    assert thumb.exists()
    stamp = thumb.stat().st_mtime_ns
    assert api.get(f"/media/progress/{name}?w=320").status_code == 200
    assert thumb.stat().st_mtime_ns == stamp  # nicht neu erzeugt
    full = api.get(f"/media/progress/{name}")
    assert full.status_code == 200 and len(full.content) > len(r.content)


def test_small_original_is_not_upscaled(tmp_path, monkeypatch):
    api = _client(tmp_path, monkeypatch)
    name = _photo(tmp_path, size=(100, 120))
    with Image.open(BytesIO(api.get(f"/media/progress/{name}?w=640").content)) as img:
        assert img.size == (100, 120)


def test_invalid_names_and_widths(tmp_path, monkeypatch):
    api = _client(tmp_path, monkeypatch)
    name = _photo(tmp_path)
    assert api.get(f"/media/progress/{name}?w=333").status_code == 422
    assert api.get("/media/progress/" + "b" * 32 + ".jpg").status_code == 404
    assert api.get("/media/progress/..%2Fsecret.jpg").status_code == 404
    assert api.get("/media/progress/thumbs").status_code == 404


def test_unlink_removes_thumbnails(tmp_path, monkeypatch):
    api = _client(tmp_path, monkeypatch)
    name = _photo(tmp_path)
    api.get(f"/media/progress/{name}?w=160")
    progress._unlink(name)
    assert not (tmp_path / name).exists()
    assert not (tmp_path / "thumbs" / "160" / name).exists()
