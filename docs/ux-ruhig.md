# Ruhige Oberfläche — Regeln für Karten (2026-12-11)

Anlass: Viele kleine graue Zeilen (Stand, Messtage, Methode, Vorsicht) unter Titeln und Werten machen die Seiten unruhig, gelesen werden sie kaum. Mobil muss alles schnell erfassbar bleiben.

## Regeln
1. **Sichtbar:** Titel, Hauptwert + Einheit, Veränderung, Diagramm, nötige Legende, Urteil (z. B. `TrendBadge`), Warnungen, die etwas am Handeln ändern, Fehler-/Leer-/Ladezustände, Bedienelemente, Arbeitsdaten (Gewichte im Training, Watt im Rad-Plan).
2. **Ins ⓘ (`components/Info.tsx`):** Untertitel, „Stand …“, Zählungen wie „7/7 Messtage“, Methode, Vorbehalte, Quellenangaben, Fußnoten, Lesehilfen. Möglichst **ein** ⓘ je Karte, neben dem Titel. `CardTitle`/`Kpi`/`PageTitle` legen ihr `sub` automatisch dort ab.
3. **Nie nur ins ⓘ:** Zahlen, die man für eine Entscheidung braucht.

## Warum ein Toggletip statt Tooltip
Auf dem Handy gibt es kein Hover; ein reiner Tooltip ist dort unerreichbar oder bleibt hängen. `Info` öffnet am PC beim Drüberfahren, mobil per Tippen, schließt bei zweitem Tippen, Tippen daneben oder Esc (Muster „Toggletip“).

## Quellen
- NN/g, Tooltip Guidelines: Tooltips nicht für Infos, die zum Erledigen der Aufgabe nötig sind — https://www.nngroup.com/articles/tooltip-guidelines/
- Heydon Pickering, Inclusive Components: Tooltips & Toggletips — https://inclusive-components.design/tooltips-toggletips/
- Smashing Magazine, Tooltips für mobile Oberflächen — https://www.smashingmagazine.com/2021/02/designing-tooltips-mobile-user-interfaces/
- Esri, klare Dashboards (alles weg, was die Kernfrage nicht stützt; klare Hierarchie) — https://www.esri.com/arcgis-blog/products/ops-dashboard/real-time/advice-for-clear-and-effective-dashboard-design
- InfluxData, Dashboard-Praxis (Zusatzkontext per Tooltip statt Dauertext) — https://www.influxdata.com/blog/5-dashboard-design-best-practices/
