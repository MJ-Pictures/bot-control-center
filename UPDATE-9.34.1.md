# Update 9.34.1 – Kanalzeiten: Sammelmeldung im Log

Enthält auch 9.34.0 (Programm im laufenden Event anpassen, eigenes Recht „Programm (Timetable)“, Twitch-Mods automatisch).

## Neu
- Wechseln mehrere Kanäle **zur selben Zeit**, kommt im Log-Kanal **eine** Nachricht statt einer pro Kanal:
  - `☀️ Kanalzeit: #talk, #memes, #zählen wieder geöffnet. Quelle: scheduler.`
  - `🌙 Kanalzeit: #talk, #memes geschlossen (Member). Quelle: scheduler.`
    `🌙 Kanalzeit: #zählen geschlossen (Member, Moderator). Quelle: scheduler.` (gleiche Nachricht, eigene Zeile wegen anderer Rollen)
- Andere Uhrzeiten, manuelle Aktionen und Fehler: weiter einzeln.
- Nachrichten in den Kanälen selbst bleiben unverändert.

## Einspielen
- Keine Änderung an `compose.yaml` oder an der Datenbankstruktur.
- Neu starten: **`bcc-discord`** (Sammelmeldung) und **`bcc-web`** (9.34.0, falls noch nicht eingespielt). Gern mit „Freigeben und Installieren“.

## Prüfen
- Am nächsten Morgen um 8:00 bzw. abends um 23:30 im Log-Kanal: eine Nachricht statt drei.
