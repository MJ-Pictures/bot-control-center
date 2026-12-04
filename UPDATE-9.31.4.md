# Update 9.31.4 – Freigabe-Meldung nach der Wartung

## Behoben
- Nach dem Update auf 9.31.1 kam „Update abgeschlossen“, aber keine Meldung **„FREIGABE ERTEILT“**. Ursache: Nach dem Aufheben der Sperre gleicht der Discord-Bot die Kanalzeiten ab (z. B. Nachtruhe). Scheiterte dieser Schritt oder das Senden, galt die Wartung schon als beendet; der automatische zweite Versuch fand nichts mehr zu tun und schickte keine Meldung.
- Jetzt wird die Freigabe-Meldung **vorgemerkt**, bevor die Wartung als beendet gilt, und **vor** dem Kanalzeiten-Abgleich gesendet. Ein Fehler beim Abgleich bricht nichts mehr ab. Nicht belieferte Kanäle werden beim nächsten Versuch und nach einem Neustart erneut beliefert (höchstens dreimal). Fehler stehen unter Kanalzeiten → Wartungsmodus.

## Einspielen
- Keine Änderung an `compose.yaml` oder an der Datenbankstruktur.
- Neu starten: **`bcc-discord`** (und `bcc-web` für die Versionsanzeige).

## Prüfen
1. Kanalzeiten → Wartungsmodus einschalten: Sperr-Meldung erscheint.
2. Wartungsmodus ausschalten (gern während der Nachtruhe): **„FREIGABE ERTEILT“** erscheint in jedem Wartungskanal, danach greift die Nachtruhe wieder.
3. Beim nächsten Update über „Updates“ auf die Freigabe-Meldung achten.
