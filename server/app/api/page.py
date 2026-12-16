"""Sammel-Endpunkte je Seite (Phase 3): `GET /page/{name}` liefert die Antworten aller Abfragen,
die eine Seite beim ersten Aufbau stellt, in einer Antwort.

Die Bausteine bleiben die vorhandenen GET-Routen (Coach, MCP und andere Aufrufer nutzen sie weiter):
der Sammler ruft sie im Prozess über die ASGI-App auf (wie der Vorwärmer) und trifft so dieselben
`@cached`-Einträge. Der Browser legt jede Teilantwort unter ihrer eigenen Adresse in seinen
Zwischenspeicher (`client/lib/fetch-cache.ts`); die Karten fragen wie bisher und bekommen sie ohne Netz.
Eingeklappte Karten stehen bewusst nicht in den Listen — sie laden weiter erst beim Öffnen.

Die Adressen müssen exakt so geschrieben sein, wie der Client sie abfragt (Pfad + Query).
"""
from __future__ import annotations

import asyncio

import httpx
from fastapi import APIRouter, HTTPException, Request

from .. import data_cache

router = APIRouter(prefix="/page", tags=["page"])

# Kürzer als data_cache.TTL: Uhrzeit-Abhängiges (heute gegessen, Schritte) soll nicht lange hängen.
TTL = 30.0

# Stand: Mess-Tor (client/scripts/perf-gate.mjs), Adressen der ersten Ansicht bei 375 und 1280 px.
# `/ingest/status` fehlt bewusst: der Client speichert es nie zwischen (zeigt „zuletzt“).
BUNDLES: dict[str, list[str]] = {
    "today": [
        "/checkins?days=2", "/scale/measurements?days=2", "/weather?index=0&day=0",
        "/metrics/day-plan", "/metrics/week/today", "/metrics/nutrition/target", "/metrics/health/steps-today",
        "/metrics/body/weigh-comment", "/metrics/cut", "/metrics/morning",
        # unterhalb der ersten Ansicht (WhenVisible) — am Desktop sofort im Bild
        "/metrics/activity/active-kcal?days=14", "/metrics/body/summary", "/metrics/running/standardized-hr",
        "/metrics/running/fitness", "/metrics/strength/trend?period=3m", "/hero/summary",
        "/metrics/activity/consistency?days=0", "/metrics/activity/day-badge",
    ],
    "running": [
        "/metrics/running/week-overview", "/metrics/running/recent?limit=3", "/metrics/running/standardized-hr",
        "/metrics/running/best-efforts?top=3", "/metrics/running/achievements",
    ],
    "cycling": [
        "/bike-plan", "/metrics/cycling/summary", "/metrics/cycling/rides?limit=0",
        "/metrics/cycling/power-curve", "/metrics/cycling/eftp?weeks=26",
    ],
    "strength": [
        "/metrics/strength/plan", "/metrics/strength/trend?period=3m", "/metrics/strength/volume",
        "/metrics/cut", "/training/session",
    ],
    "body": [
        "/scale/measurements?days=60", "/metrics/body/summary", "/metrics/body/weight?days=90",
        "/metrics/body/weight-rate", "/metrics/body/composition",
    ],
}


async def _fetch_all(app, urls: list[str]) -> dict:
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://page", timeout=60) as client:
        async def one(url: str):
            try:
                r = await client.get(url)
            except Exception:  # noqa: BLE001 -- ein Baustein darf den Sammler nie umwerfen
                return url, None
            if r.status_code != 200 or "json" not in r.headers.get("content-type", ""):
                return url, None
            try:
                return url, r.json()
            except ValueError:
                return url, None

        results = await asyncio.gather(*(one(u) for u in urls))
    return {
        "responses": {u: body for u, body in results if body is not None},
        "failed": [u for u, body in results if body is None],
    }


async def compose(app, name: str) -> dict:
    """Teilantworten der Seite `name`; zwischengespeichert je Datenstand (`data_cache.version`)."""
    urls = BUNDLES.get(name)
    if urls is None:
        raise KeyError(name)
    key = (__name__, "compose", name)

    async def produce():
        return {"page": name, **await _fetch_all(app, urls)}

    return await data_cache.cached_async(key, produce, ttl=TTL)


@router.get("/{name}")
async def page(name: str, request: Request):
    try:
        return await compose(request.app, name)
    except KeyError:
        raise HTTPException(404, f"Unbekannte Seite: {name}") from None

