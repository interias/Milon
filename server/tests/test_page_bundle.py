"""Sammel-Endpunkt /page/{name}: setzt die vorhandenen GET-Routen zusammen und speichert je Datenstand."""
import asyncio

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app import data_cache
from app.api import page as page_api


def _app(counter: dict) -> FastAPI:
    app = FastAPI()

    @app.get("/a")
    def a():
        counter["a"] = counter.get("a", 0) + 1
        return {"n": counter["a"]}

    @app.get("/b")
    def b(days: int = 7):
        return {"days": days}

    @app.get("/boom")
    def boom():
        raise RuntimeError("kaputt")

    @app.get("/text")
    def text():
        from fastapi.responses import PlainTextResponse
        return PlainTextResponse("x")

    app.include_router(page_api.router)
    return app


def test_page_composes_existing_routes_and_reports_failures(monkeypatch):
    monkeypatch.setattr(page_api, "BUNDLES", {"t": ["/a", "/b?days=30", "/boom", "/text", "/fehlt"]})
    api = TestClient(_app({}), raise_server_exceptions=False)
    body = api.get("/page/t").json()
    assert body["page"] == "t"
    assert body["responses"] == {"/a": {"n": 1}, "/b?days=30": {"days": 30}}
    assert sorted(body["failed"]) == ["/boom", "/fehlt", "/text"]
    assert api.get("/page/unbekannt").status_code == 404


def test_page_is_cached_per_data_version(monkeypatch):
    monkeypatch.setattr(data_cache, "ENABLED", True)
    data_cache.clear()
    stand = {"v": 1}
    monkeypatch.setattr(data_cache, "version", lambda: ("heute", stand["v"]))
    monkeypatch.setattr(page_api, "BUNDLES", {"t": ["/a"], "u": ["/a"]})
    counter: dict = {}
    api = TestClient(_app(counter))
    assert api.get("/page/t").json()["responses"]["/a"] == {"n": 1}
    assert api.get("/page/t").json()["responses"]["/a"] == {"n": 1}  # Treffer: /a nicht erneut gerufen
    assert api.get("/page/u").json()["responses"]["/a"] == {"n": 2}  # andere Seite = eigener Schlüssel
    stand["v"] = 2
    assert api.get("/page/t").json()["responses"]["/a"] == {"n": 3}  # neuer Datenstand rechnet neu
    data_cache.clear()


def test_cached_async_shares_one_computation_and_returns_copies(monkeypatch):
    monkeypatch.setattr(data_cache, "ENABLED", True)
    data_cache.clear()
    monkeypatch.setattr(data_cache, "version", lambda: ("heute", 1))
    calls = {"n": 0}

    async def produce():
        calls["n"] += 1
        await asyncio.sleep(0.01)
        return {"list": [1]}

    async def run():
        return await asyncio.gather(*(data_cache.cached_async(("k",), produce) for _ in range(5)))

    results = asyncio.run(run())
    assert calls["n"] == 1
    results[0]["list"].append(2)
    assert results[1] == {"list": [1]}  # tiefe Kopie je Aufrufer
    data_cache.clear()


def test_bundles_name_existing_get_routes():
    """Jede Adresse eines Bündels muss eine vorhandene GET-Route der echten App treffen."""
    from app.main import app
    from starlette.routing import Match
    for name, urls in page_api.BUNDLES.items():
        for url in urls:
            path = url.split("?")[0]
            scope = {"type": "http", "path": path, "method": "GET"}
            assert any(r.matches(scope)[0] == Match.FULL for r in app.routes), f"{name}: {url}"
