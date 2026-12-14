# Heldenreise: Gegenstände mit Wirkung — Bauplan

Stand 2026-12-14. Ideensammlung (Berater-Agent) als Artefakt „Gegenstände mit Wirkung“; die Entscheidungen hier sind vom User bestätigt (✔ = selbst entschieden, vom User nicht beanstandet).

## Grundregeln
- Gegenstände heben **nie** einen Messwert (die 6 Attribute, Fitness-Kennzahlen, Coach-Snapshot bleiben echte Daten). Wirkung nur im Spiel: EP, Gold, Glück, Beute, Ruhebonus, Ruf.
- **Deckel:** alle Ausrüstungs-Boni zusammen höchstens **+10 % Trainings-EP** je Einheit, dazu kleine Gold-/Glücks-Boni. Wirken **nach** der Halbierung ab der 5. Einheit/Woche (`ledger()`), also über `Mods`.
- Boni hängen an **Herkunft/Affix/Rarität**, nicht an der Gegenstandsstufe — sonst ist „Beste anlegen“ immer richtig.
- Rad, Kraft, Lauf gleich behandeln, wo der Affix es hergibt; harte Einheiten nie stärker belohnen als lockere.

## 1. Anlege-Historie ✔ (Voraussetzung)
- Neue Tabelle `hero_equip_history` (`day`, `slot`, `item_id|null`), geschrieben bei jedem Anlegen/Ablegen/Set-Wechsel (letzter Stand des Tages gilt). Alter Zustand aus `hero_equipment` gilt als Stand am Tag der Einführung — **keine** Wirkung davor.
- `Mods.gear(day)` liefert die am Tag angelegten Gegenstände; der Ledger rechnet Boni nur ab dem Anlegetag. Umziehen ändert nie vergangene EP.

## 2. Gespeicherte Ausrüstungs-Sets ✔
- Tabelle `hero_outfits` (`id`, `name`, `slots_json`, `season|null`). API: anlegen/umbenennen/löschen, `POST /hero/outfit/{id}/wear` (legt alle Plätze an, fehlende/verkaufte Teile werden übersprungen und gemeldet).
- UI im Charakter-Tab: Leiste „Ausrüstungs-Sets“ (Speichern aktueller Ausrüstung, 1 Klick zum Wechseln, optimistisch wie `hero-gear.ts`).
- **Vorschlag:** beginnt eine Saison/ein Fest (s. 3) und es gibt ein Outfit mit passendem `season` oder ≥ 2 passenden Saison-Teilen → Banner „Osterzeit: [Osterset] anziehen?“ (einmal je Fenster wegklickbar, localStorage).

## 3. Saison-Sets als Jahrgänge + Saisonbonus (User-Entscheid)
- Feste mit Fenster: **Ostern** (Gauß-Osterformel, Karfreitag–Ostermontag ± 7 T), Sonnenwende (21.06. ± 7), Halloween/Herbstfest (24.10.–02.11.), Weihnachten/Winterhauch (20.12.–06.01.). Dazu bleiben die Monats-Events (`hero_events.EVENTS`).
- Je Fest ein **4-teiliges Set** (z. B. Kopf/Schultern/Brust/Füße), Teile fallen für Läufe/Fahrten/Krafttrainings im Fenster (z. B. 1. Einheit, 3., 5., Fest-Auftrag). Item-Id `season:<fest>:<jahr>:<slot>`.
- **Jahrgang:** jedes Jahr neu verdienbar, Name „… · Jahrgang 2027“, Stufe = Ø-Stufe des Angelegten beim Verdienen + 10. Alte Jahrgänge bleiben als Trophäe (Archiv-fähig).
- **Saisonbonus** (nur im Fenster, ab 2 angelegten Teilen, stufenunabhängig, **außerhalb** des EP-Deckels, weil keine EP): +1 Sammelstück je Einheit beim Monats-Event, Gold +25 %. Ab 4 Teilen zusätzlich eine kosmetische Szene (Ostereier/Laub/Schnee).

## 4. Zeit- & Zonenaffix
- Affix aus dem Namenszusatz (`_TIME_SUFFIX`, `_ZONE_SUFFIX`, `_RIDE_ZONE_SUFFIX`): angelegt +3 % EP für Einheiten im selben Zeitfenster bzw. +5 % für Einheiten in passender Zone. „der Nacht“ wirkt nie; „der Glut“/Z4 nur auf die erste harte Einheit der Woche.
- Tooltip zeigt die Wirkung in Grün über der „verdient“-Zeile.

## 5. Set-Boni (2/4 Teile)
- Je Namenszusatz (`item.set`): 2er/4er-Bonus (z. B. Morgengrauen 2er +5 % vor 8 Uhr, 4er Tagesaufgabe +25 EP; ruhiger Atem 2er +8 % Z1–2, 4er Fokus Ausdauer doppelt; Frostpfad Gold ×1,5 unter 0 °C; Glut 2er +5 % Z3–4 nur 2 harte Einheiten/Woche). Zählt in den +10-%-Deckel.
- Ersetzt die rein optische Aura nicht, sondern ergänzt sie.

## 6. Trophäenhalle + Archiv (User-Entscheid: Archiv ab Episch/Bestzeit)
- **Archiv:** Gegenstände ab Episch und alle mit Bestzeit-Grund sind nicht mehr entzauber-/verkaufbar, nur „ins Archiv legen“ (Flag in `hero_item_mods`, kein Taschenplatz, nicht anlegbar bis „herausholen“). Gewöhnliches bleibt Material.
- **Halle:** Punkte aus allen besessenen + archivierten Gegenständen (grau 0, weiß 1, grün 2, blau 3, lila 5, orange 15, rot 40; je verschiedenem `reason` einmal). Alle 100 Punkte Hallenstufe: +1 % Gold, +1 Taschenplatz. Eigener Tab-Bereich „Trophäenhalle“ mit Vitrinen (Bestzeiten, Gipfel, Verliese, Saison-Jahrgänge).

## 7. Jahrestag
- Am Jahrestag des Gegenstand-Datums +4 Stufe „Jahresglanz“ (max. 3 Jahre), Log-Eintrag „Vor einem Jahr: [Gegenstand] – <Grund>“. Glanz zählt nicht für „Beste anlegen“ (Vergleich ohne Glanz).

## Reihenfolge / Pakete
1. Anlege-Historie + `Mods.gear` + Deckel (Tests: Umziehen ändert keine alten EP; Deckel greift nach Halbierung).
2. Zeit-/Zonenaffix + Set-Boni + Tooltip-Zeilen.
3. Ausrüstungs-Sets (Outfits) + Vorschlag.
4. Feste + Saison-Sets als Jahrgänge + Saisonbonus.
5. Archiv + Trophäenhalle + Jahrestag.

Jedes Paket: Tests (synthetische Daten), Prüfung auf DB-Kopie, CLAUDE.md-Abschnitt.
