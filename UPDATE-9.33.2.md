# Update 9.33.2 – Programm: Punkte einfacher anlegen

## Behoben
- Programmpunkte ließen sich oft nicht speichern („Jeder Programmpunkt braucht eine Startzeit und einen Titel.“). Ursache: Das kombinierte Datums-Zeit-Feld war leer, solange Datum oder Uhrzeit fehlte; eine zusätzliche leere Zeile blockierte ebenfalls.
- **Datum**, **Beginn** und **Ende** sind jetzt getrennte Felder. Neue Zeilen übernehmen das Datum der Zeile davor (sonst heute). Ende vor Beginn = Folgetag.
- Leere Zeilen werden ignoriert; Fehlermeldungen nennen Zeile und Feld (z. B. „Punkt 3: Uhrzeit fehlt.“).

## Einspielen
- Keine Änderung an `compose.yaml` oder an der Datenbankstruktur.
- Neu starten: **`bcc-web`**.
- Mit 9.33.1 läuft der Wartungsmodus wieder normal: Dieses Update kannst du mit **„Freigeben und Installieren“** einspielen – gleich ein Test für die Freigabe-Meldung (Kanalzeiten → Ereignisprotokoll).

## Prüfen
1. Live-Zentrale → Programm → „Punkt hinzufügen“: Datum ist vorausgefüllt, Uhrzeit und Thema eintragen, „Programm speichern“.
2. Zweiten Punkt anlegen, eine weitere leere Zeile stehen lassen, speichern: klappt, die leere Zeile verschwindet.
3. Thema weglassen: Meldung „Punkt …: Thema fehlt.“
