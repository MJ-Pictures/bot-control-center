# Update 9.38.2 – Kanalpunkte: Bild, Video und Ton im Alert

Enthält auch 9.38.1 (Alert-Overlay und Aufgabenliste), 9.38.0 (Kanalpunkte-Belohnungen verwalten) und 9.37.0 (Gewinnspiel: frühere Gewinner nachrangig, Teilnehmende entfernen), falls noch nicht eingespielt.

## Neu
- **Datei je Belohnung** (Live-Zentrale → Kanalpunkte → „Bei Einlösung“, Spalte „Bild, Video oder Ton“): Der Alert spielt sie zusammen mit dem Text ab.
  - Bild oder GIF: PNG, JPG, GIF, WebP, bis 5 MB
  - Ton: MP3, OGG, WAV, bis 5 MB
  - Video (mit Ton): WebM oder MP4 mit H.264, bis 10 MB
  Videos und Töne laufen bis zum Ende (höchstens 60 Sekunden), Bilder so lange wie die eingestellte Anzeigedauer.
- **Test-Knopf je Belohnung:** zeigt den Alert mit gespeichertem Text und gespeicherter Datei.
- Dateien werden am Inhalt geprüft, nicht am Namen. SVG, HTML und Skripte werden abgelehnt.
- Lange Alert-Texte werden nicht mehr abgeschnitten.

## Einspielen
- Keine Änderung an `compose.yaml` oder Datenbank. Neuer Ordner im Datenordner: `alert-media` (wird automatisch angelegt).
- Neu starten: **`bcc-web`**.
- **Nicht in der Sicherung der Einstellungen:** Die Dateien liegen nur im Datenordner. Wer den Datenordner sichert (z. B. mit der NAS-Sicherung), hat sie mit. Wird nur aus der Einstellungs-Sicherung wiederhergestellt, stehen die Zuordnungen da, die Dateien fehlen (der Alert zeigt dann nur den Text); einfach neu hochladen.

## OBS einrichten
1. Browserquelle mit der Adresse unter „Alert-Overlay (OBS)“. Größe **1000 × 760**, wenn Bild oder Video vorkommen (nur Text: 1000 × 220). Hintergrund transparent.
2. Für den **Ton**: in den Eigenschaften der Browserquelle **„Audio über OBS steuern“** einschalten, sonst ist es stumm. Danach erscheint die Quelle im Audio-Mixer.
3. Die Quelle in der Szene dorthin schieben, wo der Alert im Bild stehen soll. Größere oder fremde Dateien vorher mit einem Konverter verkleinern (WebM VP9 oder MP4 H.264).

## Prüfen
1. Eine Belohnung wählen, eine kurze Datei (z. B. MP4 mit Ton, wenige Sekunden) auswählen. „Datei gespeichert“ erscheint.
2. **Test** bei dieser Belohnung drücken: Video und Ton laufen in OBS, der Text steht darunter.
3. Eine Datei im falschen Format (z. B. ein Textdokument, umbenannt in .mp4) wird mit einer Fehlermeldung abgelehnt.

## Hinweise
- Scheitert das Hochladen großer Dateien mit einem Fehler, begrenzt vermutlich ein vorgeschalteter Proxy (z. B. der Reverse-Proxy der NAS) die Größe der Anfrage; dort das Limit anheben oder eine kleinere Datei nehmen.
- Lädt eine Datei beim Abspielen nicht, zeigt der Alert nur den Text.
- Bis zum ersten echten Test in OBS ungeprüft: Ton über „Audio über OBS steuern“ und die Wiedergabe von MP4 (H.264) in der OBS-Browserquelle.
