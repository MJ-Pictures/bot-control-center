# Update 9.38.1 – Kanalpunkte: Alert-Overlay und Aufgabenliste

Enthält auch 9.38.0 (Kanalpunkte-Belohnungen verwalten) und 9.37.0 (Gewinnspiel: frühere Gewinner nachrangig, Teilnehmende entfernen), falls noch nicht eingespielt.

## Neu
- **Karte „Bei Einlösung“** (Live-Zentrale → Kanalpunkte): Je Belohnung wählst du **Alert** (Meldung im OBS-Overlay) und/oder **Aufgabe**
  (Eintrag in der Liste). Der Alert-Text ist anpassbar mit `{user}`, `{reward}` und `{cost}`. Ohne gespeicherte Einstellung zeigt eine Belohnung nur den Alert.
- **Alert-Overlay für OBS:** Browserquelle `/rewards/overlay` (empfohlen 1000 × 220, transparent). Meldungen laufen nacheinander, Anzeigedauer 5 bis 20 Sekunden, Test-Knopf auf der Seite.
- **Offene Aufgaben:** **Erledigt** meldet die Einlösung bei Twitch als erfüllt. **Ablehnen** meldet sie als abgelehnt, Twitch erstattet die Punkte zurück.
  **Entfernen** nimmt den Eintrag nur aus der Liste. **Mit Twitch abgleichen** holt verpasste Einlösungen nach und schließt solche, die du bei Twitch schon bearbeitet hast.
- Das Modul „Kanalpunkte“ lässt sich nicht ausschalten, solange Aufgaben offen sind.

## Einspielen
- Keine Änderung an `compose.yaml` oder Datenbank. Neue Datei im Datenordner: `reward-actions.json` (wird automatisch angelegt).
- Neu starten: **`bcc-web`** und **`bcc-twitch`**.
- Wer 9.38.0 noch nicht eingespielt hat: Administration → Module → **Kanalpunkte** einschalten und das **Kanal-Konto neu verbinden** (Recht „Kanalpunkte verwalten“).

## Prüfen
1. Belohnungen, bei denen nur eine Meldung im Stream nötig ist: **Alert** an, **Aufgabe** aus. Belohnungen, die du später ausführst (z. B. eine Aktion vor der Kamera): **Alert** und **Aufgabe** an. Je **Speichern**.
2. OBS: Browserquelle mit der Adresse unter „Alert-Overlay (OBS)“ anlegen, **Test-Alert senden**.
3. Beim Live-Gehen eine Belohnung mit 1 Punkt selbst einlösen: Alert erscheint, bei Aufgaben-Belohnungen steht ein Eintrag in „Offene Aufgaben“. **Erledigt** drücken und bei Twitch prüfen (Warteschlange der Belohnungen).
4. Eine Einlösung **ablehnen**: Die Punkte müssen zurückkommen.

## Hinweise
- Aufgaben gibt es nur bei Belohnungen, die das Control Center angelegt hat und bei denen **„Sofort als erledigt markieren“ aus** ist. Sonst führt Twitch die Einlösung nicht offen und kann sie nicht mehr bearbeiten lassen.
- Bis zum ersten echten Live-Test ist ungeprüft, wie Twitch auf „Erledigt“ und „Ablehnen“ antwortet; Fehler erscheinen als verständliche Meldung auf der Seite.
