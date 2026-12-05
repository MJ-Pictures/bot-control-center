# Update 9.33.3 – Programm: Uhrzeiten schneller eintragen

Enthält auch 9.33.2 (getrennte Datum-/Uhrzeitfelder, leere Zeilen werden ignoriert, genaue Fehlermeldungen).

## Behoben / neu
- **Safari:** Die Uhrzeitfelder zeigten graue Scheinwerte, die nicht eingetragen waren („Uhrzeit fehlt“). Beginn und Ende sind jetzt Textfelder: „1235“, „12.35“, „12:35“ → 12:35; „9“ → 09:00. Ungültiges wird rot markiert.
- **Neuer Punkt** übernimmt Datum und beginnt mit dem **Ende des vorherigen** (ohne Ende: dessen Beginn). Cursor steht direkt im Thema.
- Zeilen ohne Thema und Untertitel werden beim Speichern ignoriert.

## Einspielen
- Keine Änderung an `compose.yaml` oder an der Datenbankstruktur.
- Neu starten: **`bcc-web`**. Gern mit „Freigeben und Installieren“ (Wartungsmodus) – Ergebnis unter Kanalzeiten → Ereignisprotokoll.

## Prüfen
1. Programm → „Punkt hinzufügen“, Beginn „1230“, Ende „1235“, Thema eintragen.
2. „Punkt hinzufügen“: Beginn steht schon auf 12:35, Cursor im Thema. Thema tippen, Ende „1250“.
3. „Programm speichern“ → gespeichert.
