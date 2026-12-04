# Update 9.33.1 – Wartungsmodus beim Update zuverlässiger

Enthält auch 9.33.0 (Modul „Programm“ / Timetable).

## Behoben
- **„Kanalrechte werden gerade verarbeitet“** bei „Freigeben und Installieren“: Lief gerade die minütliche Kanalzeiten-Prüfung, brach der Wartungsmodus sofort ab. Jetzt wartet der Discord-Bot bis zu 45 Sekunden; während des Umschaltens startet der Zeitplan keine eigene Runde.
- **Abbruch nach 5 Sekunden:** Die Weboberfläche gab dem Discord-Bot für jede Anfrage nur 5 Sekunden. Das Umschalten des Wartungsmodus dauert oft länger (Meldung und Rechte je Kanal und Rolle). Dann kam eine Fehlermeldung, obwohl der Bot im Hintergrund weiterarbeitete – vermutlich auch der Grund für die fehlende „FREIGABE ERTEILT“-Meldung. Für den Wartungsmodus gelten jetzt bis zu 120 Sekunden.
- **Zeitbegrenzung für Discord-Anfragen** (20 Sekunden), damit eine hängende Verbindung nichts blockiert.
- **Ereignisprotokoll (Kanalzeiten):** „Wartungsmodus“ statt „#null“; Fehler beim Umschalten und der Ausgang der Freigabe-Meldung stehen dauerhaft im Protokoll.

## Einspielen
- Keine Änderung an `compose.yaml` oder an der Datenbankstruktur.
- Neu starten: **`bcc-web`** und **`bcc-discord`**.
- Wichtig: Dieses Update selbst noch **„Freigeben ohne Wartungsmodus“** einspielen (der alte Stand hat die Fehler noch). Ab dem nächsten Update wieder normal mit Wartungsmodus.

## Prüfen
1. Kanalzeiten → Wartungsmodus von Hand ein- und ausschalten: Sperr- und Freigabe-Meldung erscheinen, im Ereignisprotokoll stehen „Wartungsmodus an“, „Wartungsmodus aus“ und „Freigabe-Meldung gesendet“.
2. Beim nächsten Update „Freigeben und Installieren“: kein Fehler, nach dem Update „FREIGABE ERTEILT“.
