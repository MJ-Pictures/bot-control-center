# Update 9.36.1 – Chat-Karte: Laufleiste

Enthält auch 9.36.0 (Mitglieder-Karte für Discord), falls noch nicht eingespielt.

## Neu
- Laufleiste unten im Chat-Karten-Overlay mit Anleitung und Datenschutz-Hinweis. Standardtext:
  „Trag dich auf der Karte ein: Ländercode und Postleitzahl in den Chat, z. B. DE50968. Freiwillig – gezeigt wird nur dein Profilbild und dein Postleitzahl-Gebiet, nach spätestens 16 Stunden ist alles gelöscht.“
- Einstellbar unter Live-Zentrale → Chat-Karte → Laufleiste: an/aus, Text, Geschwindigkeit, Schrift- und Hintergrundfarbe. Nach dem Update ist sie sofort mit dem Standardtext an.

## Einspielen
- Keine Änderung an `compose.yaml` oder Datenbank. Neu starten: **`bcc-web`** (für 9.36.0 zusätzlich `bcc-discord`).
- In OBS die Browserquelle der Chat-Karte einmal aktualisieren („Cache der aktuellen Seite aktualisieren“).
