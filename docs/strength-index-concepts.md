# Gesamtstärke-Index: Prüfung und Konzepte (2026-12-14)

Nur Analyse, kein Code-Umbau. Gerechnet auf einer Kopie von `data/tracker.db` (Stand 13.12.2026),
Prototyp mit allen Diagrammen: https://claude.ai/artifact/PmDVLokzLoAH1fH39uT7Lj (privat, teilbar).

## Kernbefund

| Rechenweg | Wert | 3 Monate | Urteil |
|---|---|---|---|
| Heutiger Index (`strength_index`) | 126 | +5,8 % | „steigt“ (Schwelle ±3 %, ohne Unsicherheit) |
| Gleicher Rechenweg, Übung = Hevy-Vorlage, Muskelgruppen korrigiert | 121 | +0,1 % | – |
| Modell auf Rohsätzen (Konzept D) | – | +1,7 % ± 4,9 % | kein belastbarer Trend |
| Modell, 6 Monate | – | +7,3 % ± 6,0 % | signifikant stärker |
| Modell, 12 Monate | – | +0,3 % ± 3,8 % | kein belastbarer Trend |

Die +5,8 % kommen fast ganz aus Buchhaltung, nicht aus dem Training. Belastbar ist: Rücken wird stärker
(3 Monate +11,7 % ± 5,7 %), über 6 Monate geht es insgesamt aufwärts.

## Schwächen des heutigen Index

1. **Übung = Name statt Hevy-Vorlage.** 102 Namen, 71 Vorlagen; 29 Vorlagen kommen deutsch und englisch vor.
   Im Oktober 2026 fielen dadurch 5 von 13 Übungen aus dem Monatsvergleich (Kohorte 8 statt 13).
2. **Muskelgruppen-Fehler in `_muscle_group`** (Teilstring-Suche):
   „Stirndrücken (Langhantel)“ (44 Trainingstage) und „Trizepsdrücken (Maschine/Kabel)“ → *Rücken*, weil
   „d**rücken**“ das Stichwort „rücken“ enthält; „Reverse Fliegende (Maschine)“ → *Brust*, weil „fliegende“ vor
   „reverse fly“ geprüft wird.
3. **Monatsmaximum, laufender Monat zählt voll.** Mehr Einheiten im Monat → mehr Chancen auf einen hohen
   Einzelwert. Der Dezember 2026 hat erst 7 Übungen aus 3 Gruppen und bestimmt trotzdem die 3-Monats-Zahl.
4. **Kette über 19 Monate.** Niveauverschiebungen bleiben dauerhaft (August/September 2026: nur 4 gemeinsame
   Übungen). ±25-%-Deckel griff bei 6 von 220 Übungsschritten.
5. **Gruppengewicht hängt an der Übungszahl des Monats.** Eine einzelne Trizeps-Übung wiegt so viel wie alle
   Rückenübungen zusammen.
6. **Epley über wechselnde Wdh.-Bereiche.** Seitheben 39 kg × 8 (Sep) → 30 kg × 12 (heute) = −15 %, obwohl der
   Zielbereich bewusst gewechselt wurde.
7. **RPE erst ab Okt 2025.** Zwei Maßstäbe (mit/ohne RIR). Das Modell schätzt den RPE-Effekt auf +5,7 % ± 10,5 % –
   kaum messbar.
8. **„Basis 100“ (Juni 2025)** ist abstrakt: keine heutige Übung gab es damals in dieser Form.
9. **Kein Urteil.** Die Wochenkurve ist Anzeige, „steigt“ ist eine feste ±3-%-Schwelle ohne Unsicherheit.

## Konzepte

Alle Urteile werden auf Rohzeilen (Übung × Trainingstag, bester Satz, e1RM wie heute) geprüft, nie auf
geglätteten Kurven. Basis: 1.282 Zeilen aus 44 Übungen mit ≥ 3 Trainingstagen.

### D · Modell mit Unsicherheit (Grundlage der Empfehlung)

```
log(e1RM[Übung, Tag]) = Niveau[Übung] + Faktor[Woche] + Δ·RPE-erfasst + Rauschen
Gewichte: jede Muskelgruppe zählt je Woche gleich
Urteil: log(e1RM) = Niveau[Übung] + γ·Tage auf den Rohzeilen des Fensters, 95-%-Intervall von γ
```

- Gut: jeder Trainingstag zählt, keine Kette, kein Deckel; neue Übungen/Geräte bekommen ein eigenes Niveau.
- Schlecht: einzelne Wochen schwanken stark (±9,3 % Woche zu Woche, OK/UK-Wechsel); braucht eine
  verständliche Oberfläche.
- Ergebnis: 1 M +8,9 % ± 6,8 % (signifikant, 13 Übungen) · 3 M +1,7 % ± 4,9 % · 6 M +7,3 % ± 6,0 % (sig.) ·
  12 M +0,3 % ± 3,8 %. Ohne Gruppengewichte Endwert 121 statt 117.

### A · Je Muskelgruppe

Modell D getrennt je Gruppe, Monatsfaktoren; Monate ohne Verbindung zum Rest (keine gemeinsame Übung) bleiben leer.

| Gruppe | 3 Monate | Urteil |
|---|---|---|
| Rücken | +11,7 % ± 5,7 % | wird stärker |
| Brust | −1,1 % ± 4,0 % | kein belastbarer Trend |
| Schultern | −7,3 % ± 19,2 % | kein belastbarer Trend |
| Beine | −0,3 % ± 10,5 % | kein belastbarer Trend |
| Bizeps, Trizeps | – | zu wenig Daten (seit Sommer 2026 fast monatlich neue Übungen) |

Am verständlichsten für „wo werde ich besser“. Sechs Tests gleichzeitig → nur als Hinweis lesen.

### B · Relativ zum Körpergewicht

`log(e1RM / Gewicht_7T)` im selben Modell; allometrisch mit Gewicht^0,67.
3 M +0,7 % ± 5,0 % · 12 M +4,4 % ± 3,7 % (signifikant; absolut nicht) · Gewicht 75,7 → 73,3 → 73,7 kg
(vor 12 M → vor 3 M → heute). Passt genau zur Cut-Frage „verliere ich Kraft oder nur Gewicht?“.

### C · Übungs-Ranking mit Konfidenz

Je aktueller Übung (≥ 5 Termine in 91 Tagen): Steigung in %/Monat ± 95 %.
Rudern sitzend +5,4 ± 4,2 · Iso-Lateral Front Lat Pulldown +3,1 ± 1,1 · MTS Incline +0,4 ± 1,7 ·
Fliegende −1,2 ± 2,7 · Seitheben −4,8 ± 3,6 (Wdh.-Wechsel) · Face Pull +58 ± 14 (neue Übung, Gewöhnung) ·
Beinpresse jedes Mal gleich. Direkt umsetzbar, aber nur 7 Übungen qualifizieren sich.

### E · Nah an der Bestform

Anteil aktiver Übungen, deren bestes e1RM der letzten 4 Wochen ≥ 97,5 % des Allzeit-Bests liegt:
aktuell 38 %. Bestleistungen je Monat: 18–27 (Sommer 2025) → 3/4 (Okt–Dez 2026); 5 in den letzten 4 Wochen.
Motivierend und robust gegen Gerätewechsel, sagt aber nicht „wie viel stärker“.

### F · Stärke je harter Satz

Harte Sätze/Woche gegen Monatsänderung aus D: r = 0,10, 95 % [−0,38; 0,55], n = 18. Kein Zusammenhang
messbar → nicht bauen.

### G · Alltagssprache

Bester Satz der letzten 4 Wochen gegen den besten Satz vor 3–4 Monaten, auf dieselbe Wdh.-Zahl umgerechnet:
Butterfly 89 kg × 10, damals ≈ 82 kg (+8 %) · Lat Pulldown 85 × 10, damals ≈ 81 (+4 %) · Rudern 61 × 10,
gleich · MTS 60 × 11, damals ≈ 66 (−9 %) · RDL 90 × 10, damals ≈ 93 (−4 %) · Seitheben −15 % und Beinstrecken
−17 % (beide Wdh.-Wechsel). Greifbar, aber zwei Einzelsätze, kein Urteil.

## Bewertung

| Konzept | Verständlich | Nah an Daten | Stabil | Ehrlich | Cut-tauglich |
|---|---|---|---|---|---|
| Heute (Kette) | ●●○ | ●○○ | ●●● | ●○○ | ●○○ |
| D Modell | ●●○ | ●●● | ●●○ | ●●● | ●●○ |
| A Muskelgruppen | ●●● | ●●● | ●●○ | ●●○ | ●●○ |
| B Relativ | ●●○ | ●●● | ●●○ | ●●● | ●●● |
| C Ranking | ●●● | ●●● | ●○○ | ●●● | ●●○ |
| E Bestform | ●●● | ●●○ | ●●○ | ●●○ | ●●● |
| F je Satz | ●○○ | ●●○ | ●○○ | ●○○ | ●○○ |
| G Alltagssprache | ●●● | ●●● | ●○○ | ●○○ | ●●○ |

## Empfehlung

1. **Buchhaltung reparieren** (gilt für jeden Weg): Übung = `exercise_template_id`, `_muscle_group` ohne
   Teilstring-Fehler („…drücken“, „Reverse Fliegende“).
2. **Kopfzeile aus D als Trend mit Spanne**: „Letzte 3 Monate: +1,7 % (± 4,9 %) – gleich geblieben“; Farbe
   und Wort nur bei Signifikanz (wie die Badges der Laufen-Seite). Keine „Basis 100“.
3. **Darunter A** (sechs kleine Kurven mit Badge), **G** als Übersetzung in Kilo je Planübung.
4. **B im Cut** als zweite Zeile („je kg Körpergewicht“); Ziel im Cut ist *halten*.
5. **C** auf die Übungs-Detailseiten, **E** als kleiner Motivationswert, **F** nicht bauen.

Warum nicht nur den heutigen Index reparieren: Auch repariert bleibt die Kette pfadabhängig, misst
Monatsmaxima statt aller Trainingstage und liefert kein Urteil.

## Offene Fragen

- Kopfzahl: Trend mit Spanne statt Indexzahl / Indexzahl behalten + Spanne / nur Muskelgruppen.
- Buchhaltungs-Fixes sofort (sichtbare Zahl 126 → ~121, 3 M +5,8 % → ~0 %) oder mit dem neuen Konzept.
- Gruppengewichtung: gleich je Gruppe / nach Satz-Anteil / nur Grundübungen.
- Wdh.-Bereichswechsel: Hinweis anzeigen / nur ähnliche Wdh. (±3) vergleichen / so lassen.
- Cut-Ansicht B: automatisch in einer Cut-Phase / Umschalter / gar nicht.
