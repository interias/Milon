# Heldenreise · Klassen 2.0 – Konzept

Stand 14.12.2026. Prototyp: `index.html` im selben Ordner.

## Ausgangslage
Heute zählt für die Klasse nur eine Achse: der Ausdauer-Anteil der Trainings-EP über 90 Tage (`hero.classify`). Bis 35 % ist man Krieger, ab 65 % Jäger, dazwischen Paladin. Mönch wird man bei weniger als 6 Einheiten oder wenn der Alltag mehr EP bringt als das Training.

**Befund:** Am 13.12. fiel der Anteil von 66,6 % auf 64,3 %. Nach 10 Wochen als Jäger bist du deshalb wieder Paladin, obwohl sich das Training kaum geändert hat. Die harte Grenze ohne Hysterese erzeugt Flackern.

## Dimensionen in den Daten (90 T, echte Werte)
| Dimension | Formel | Du | Verwendung |
|---|---|---|---|
| Ausdauer-Anteil | (Lauf-EP + Rad-EP) ÷ Trainings-EP | 64,3 % (Lauf 3.394, Rad 1.777, Kraft 2.868 EP) | **Achse X** |
| Intensität | s. u. | 0,28 | **Achse Y** |
| Umfang/Last | Ausdauer-min/Woche, TRIMP, CTL | 174 min/Wo, TRIMP 220/Wo, CTL 26 | Spec „Last“ (wertend, darum keine Achse) |
| Rad ↔ Lauf | Rad-EP ÷ Ausdauer-EP | 34 % | Spec „Rad“, Sonderklasse Schamane |
| Kraft-Split | harte Sätze Unterkörper ÷ alle (Ø 4 Wo) | 9 % (4,1 von 48) | Kraft-Specs |
| Beständigkeit | Trainingstage/28 T, Serie | 19/28, Serie 8 | Meisterschaft/Titel |
| Alltag | Schritte, Alltags-EP ÷ Training | Ø 10.490, 0,31 | Sonderklasse Mönch |
| Erholung | Schlaf | Ø 7,0 h | Buff „Erholt“ (kein Lohn fürs Nicht-Trainieren) |
| Erkundung | Fläche der Weltkarte | 10,2 km² | Titel/Ruf (wohnortabhängig) |
| Ernährung | Protein-Tage | – | Buff (im Cut keine Klasse ans Essen koppeln) |

Als Achse taugen nur Dimensionen, die aus jeder Einheit messbar sind, keine Seite als „besser“ werten und nicht vom Wohnort abhängen.

## Achsen
- **X (wie bisher):** `x = Ausdauer-EP ÷ Trainings-EP`. Grenzen 0,35 / 0,65. **Hysterese ±3 Pkt.:** Jäger ab 0,68, raus erst unter 0,62; Krieger ab 0,32, raus über 0,38.
- **Y (neu):** `e` = Ausdauer-Minuten mit Ø-HF ≥ 80 % HFmax (Z3–4; Rad mit Watt: Coggan ≥ 3) ÷ alle Ausdauer-Minuten. `k` = Arbeitssätze mit RPE ≥ 9,5 ÷ alle (ohne RPE = locker). Daraus `y = x·min(1, e/0,40) + (1−x)·min(1, k/1,0)`. Die Referenzwerte (20 % harte Minuten, 50 % Sätze am Versagen) ergeben je 0,5. Grenze 0,45, Band ±0,05.
- Ausgewertet wird sonntags. Eine neue Zelle muss 2 Wochen in Folge halten. Die Hysterese ist zustandslos: ein wöchentlicher Replay ab dem ersten Tag, kein gespeicherter Zustand.

## Klassen
| Zelle | Klasse | Bonus bei Wahl (nur passende Einheiten) |
|---|---|---|
| Kraft · Grundlage | **Krieger** | +10 % auf Kraftsätze RPE ≤ 9 |
| Kraft · Intensiv | **Todesritter** | +10 % auf Kraftsätze RPE ≥ 9,5 |
| Hybrid · Grundlage | **Druide** | +6 % auf Z1–2 + Sätze RPE ≤ 9, nur in Wochen mit Kraft und Ausdauer |
| Hybrid · Intensiv | **Paladin** | +6 % auf Z3–4 + Sätze RPE ≥ 9,5, nur in Wochen mit beidem |
| Ausdauer · Grundlage | **Jäger** | +10 % auf Läufe/Fahrten Z1–2 |
| Ausdauer · Intensiv | **Schurke** | +10 % auf Läufe/Fahrten Z3–4 |
| Sonder, automatisch | **Mönch** | +10 % auf Alltags-EP; Einstieg wie heute, raus erst ab 8 Einheiten und Training ≥ 1,1 × Alltag |
| Sonder, wählbar | **Schamane** | wählbar, wenn Lauf-, Rad- und Kraft-EP je ≥ 20 % sind (raus unter 15 %); +6 % auf alle Einheiten in Wochen mit Lauf, Fahrt und Kraft |

Die Specs werden je Klassenfamilie vergeben: Ausdauer = Grundlage/Tempo/Last/Strecke/Rad, Kraft = Ober-/Unter-/Ganzkörper, Hybride wählen aus beiden. Die heutigen Spec-Labels („Druide · Ausdauer“, „Schurke · Tempo“, „Todesritter · Last“) kollidieren mit den neuen Klassen und bekommen neutrale Namen.

## Deine Klasse heute
x = 0,643, y = 0,28 (Laufen 2,6 % der Minuten hart bei HFmax 190; Kraft 64 % der Sätze RPE ≥ 9,5).
- Roh, ohne Band, liegst du in **Druide** (Hybrid · Grundlage).
- Mit Hysterese bleibst du **Jäger**: seit 04.10. über 0,68, raus erst unter 0,62.
- Die alte Regel zeigt Paladin.
- **Schamane** wäre wählbar (Lauf 42 %, Rad 22 %, Kraft 36 %; Rad knapp, seit 3 Wochen keine Fahrt).

Geschätzter Bonus der letzten 90 Tage je Wahl (Näherung aus EP-Summen × Anteilen):

| Wahl | Bonus |
|---|---|
| Jäger | ≈ +500 EP |
| Druide | ≈ +360 EP |
| Schamane | ≈ +280 EP |
| Paladin | ≈ +120 EP |
| Todesritter | ≈ +180 EP |
| Krieger | ≈ +100 EP |
| Schurke | ≈ +20 EP |

## Wahl & Umskillen
- **Natürliche Affinität** (Daten + Hysterese) ist immer sichtbar: als ◆ auf der Karte und als Leiste „Passung“ (Anteil passender Trainings-EP, 28 T).
- **Gewählte Klasse** bestimmt Porträt, Farbe und Bonus. Standard ist „Der Natur folgen“ (wie heute, ohne Bonus).
- **Deckel „Rolle“:** Klasse + Fokus zusammen höchstens +15 % je Einheit; die Ausrüstung bleibt separat bei 10 %. Messwerte ändern sich nie.
- **Resonanz** (Wahl = Affinität): 15 % Chance auf +1 Qualität für Slot 1 der Wochentruhe. Das ist reine Beute, keine EP.
- **Historie:** `hero_state.class_history = [{from, value}]` wie `spec_history`. Der Bonus gilt ab dem Tag der Wahl, vergangene EP bleiben unverändert.
- **Umskillen:** Die erste Wahl ist frei, 7 Tage lang ist die Rücknahme gratis. Danach 28 Tage Abklingzeit und Gold: 10 → 20 → 50 g; nach 90 Tagen ohne Wechsel sinkt der Preis eine Stufe. „Der Natur folgen“ ist kostenlos, setzt aber die Abklingzeit.
- **Abweichung:** Es gibt keinen Malus. Liegt die Passung 3 Wochen unter 40 %, gibt Meister Gorm einen Hinweis und schlägt einen Klassenauftrag oder einen Wechsel vor.

## Klassenaufträge, Meisterschaft
- **Klassenaufträge:** ein 4. Wochenauftrag „Klasse“ (150 EP, zählt zur Auftragsbeute), geseedet aus dem Topf der gewählten Klasse und erst ab dem Montag nach der Einführung. Beispiele: Jäger „3 × Z1–2 à ≥ 40 min“, Schurke „20 min Z3–4“, Krieger „30 Sätze RPE 7–9“, Schamane „Lauf, Fahrt und Kraft in einer Woche“.
- **Meisterschaft:** Meisterschafts-EP = passende Trainings-EP der gewählten Klasse. Es gibt 10 Ränge (2k … 65k). Ränge 3/6/10 bringen Titel, Rahmen und Aura bzw. Reittier, alles rein kosmetisch. Der Fortschritt bleibt beim Wechsel erhalten.
- **Mehrklassen:** nein. Hybride und Schamane decken das ab.

## Bauplan
| # | Paket | Aufwand |
|---|---|---|
| 1 | Achsen + Hysterese in `classify`/`class_history`, Tests (Grenzfall 64,3 %) | M |
| 2 | Klassenkarte in `ClassBreakdown` | S |
| 3 | Wahl + Bonus: `POST /hero/class`, `Mods.class_pct`, Rollen-Deckel, EP-Quelle `klasse`, Gold | M |
| 4 | Klassenaufträge in `hero_quests` | M |
| 5 | Specs je Familie + Umbenennung | S |
| 6 | Meisterschaft + Kosmetik (4 Porträts ≈ 0,40 $) | M |
| 7 | Coach/MCP/Gorm-Texte | S |

## Offene Entscheidungen (mit Empfehlung)
1. **Bonushöhe:** 10 % (rein) / 6 % (Hybrid, Schamane), Rollen-Deckel 15 %. Empfehlung: so.
2. **Angezeigte Klasse:** die gewählte, mit ◆-Marker für die Affinität. Empfehlung: so.
3. **Umskill-Kosten:** 28 T + 10/20/50 g, 7 T Reue. Empfehlung: so.
4. **Spec-Namen:** neutral umbenennen. Empfehlung: ja.
5. **Kraft-Intensität:** Referenz RPE ≥ 9,5. Der Todesritter wirkt damit faktisch auf Isolationsübungen, weil die Grundübungen laut Plan nie ans Versagen gehen. Empfehlung: so lassen.
6. **Hybrid-Bonus nur in Doppelwochen:** Empfehlung: ja.
7. **Schamane-Band:** 20 % rein / 15 % raus. Empfehlung: so.
8. **Mehrklassen:** Empfehlung: nein.
9. **Start:** ab dem Einführungstag, kein rückwirkender Bonus, Aufträge ab dem folgenden Montag. Empfehlung: so.

Ungeprüft: Die Bonuswerte der letzten 90 Tage sind Näherungen und nicht im Ledger nachgerechnet. Der y-Verlauf früherer Wochen ist nicht berechnet; die Karte zeigt den Verlauf nur für x.

## Entschieden (User, 2026-12-14)
- **Anzeige:** die **gewählte** Klasse steht im Einheitenrahmen; die berechnete Neigung erscheint als Marker ◆ auf der Klassenkarte und im Tooltip.
- **Bonus:** +10 % EP auf passende Einheiten, Hybride (Druide/Paladin) und Schamane +6 %; Klasse + Fokus zusammen höchstens +15 %, Ausrüstung behält ihren eigenen 10-%-Deckel.
- **Umskillen:** 7 Tage gratis zurücknehmbar, danach 28 Tage Abklingzeit und 10/20/50 Gold.
- Übrige offene Punkte gelten mit den Empfehlungen dieses Dokuments (neutrale Spec-Namen, RPE-Referenz 9,5, Hysterese ±3 Pkt./±0,05 + 2 Wochen, Start ohne Rückwirkung).
