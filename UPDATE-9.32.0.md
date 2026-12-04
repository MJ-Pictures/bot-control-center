# Update 9.32.0 – Abspann für das Outro

Enthält auch 9.31.4 (Freigabe-Meldung nach der Wartung, siehe unten).

## Neu
- **Modul „Abspann“** (Live-Zentrale → Abspann). Schalter unter Administration → Integrationen → Module, **standardmäßig aus**.
- **OBS-Browserquelle** `/credits/overlay` ohne Hintergrund – über dein Outro-Design legen (z. B. 600 × 1080 im Hochkant-Feld).
- **Inhalt des laufenden Streams:** neue Abos und Verlängerungen (auch Geschenk-Empfänger), Abo-Verschenker, neue Follower, Raids und Bits. Jeder steht einmal pro Abschnitt.
- **Neue Sammlung** automatisch beim Streamstart, nach einer Pause (Standard 16 Stunden) oder per Knopf. Namen von Hand ergänzen/entfernen, eigene Bots ausschließen.
- **Startet beim Einblenden in OBS** jedes Mal neu und lädt dabei die aktuellen Namen.
- Einstellbar: Texte (z. B. „DANKE FÜRS ZUSCHAUEN“, „!socials“), Abschnitte, Überschriften, Anzahlen, Geschwindigkeit, Spalten, Schriftgröße, Farben, Startverzögerung, Ende (stehen bleiben / durchrollen / Schleife).
- Vorschau mit Beispielnamen: `/credits/overlay?test=1`.

## Behoben (9.31.4)
- Nach einem Update kommt die Meldung **„FREIGABE ERTEILT“** jetzt zuverlässig. Sie wird vorgemerkt, bevor die Wartung als beendet gilt, und vor dem Kanalzeiten-Abgleich gesendet; nicht belieferte Kanäle werden nachgeholt (höchstens dreimal).

## Einspielen
- Keine Änderung an `compose.yaml` oder an der Datenbankstruktur.
- Neu starten: **`bcc-web`**, **`bcc-twitch`** (Twitch-Bot: meldet Abos/Bits auch ohne Chat-Overlay und den Streamstart) und **`bcc-discord`** (Freigabe-Meldung).

## Prüfen
1. Modul „Abspann“ einschalten, Vorschau öffnen: Beispielnamen rollen.
2. Browserquelle in die Outro-Szene legen, Szene wechseln: Abspann startet neu.
3. Im Stream: Follow/Sub abwarten (oder unter Abspann von Hand hinzufügen) → Name erscheint beim nächsten Einblenden.
4. Wartungsmodus aus- und einschalten: „FREIGABE ERTEILT“ erscheint.
