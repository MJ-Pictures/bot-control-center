# Update 9.35.0 – Chat-Karte

Enthält auch 9.34.1 (Kanalzeiten: Sammelmeldung im Log) und 9.34.0 (Programm im laufenden Event anpassen), falls noch nicht eingespielt.

## Neu
- Modul **Chat-Karte** (Live-Zentrale → Chat-Karte, standardmäßig **aus**; einschalten unter Administration → Integrationen → Module).
- Zuschauer schreiben Ländercode + Postleitzahl in den Chat, allein oder im Satz: `DE50968`, `AT 1010`, `Moin aus DE44879`. Kleingeschrieben nur direkt angehängt (`de45770`) oder als ganze Nachricht.
- Sie erscheinen mit Twitch-Profilbild auf der Karte; nahe Punkte werden zu einem Kreis mit Zahl, dazu Statistik (Gesamt, Länder). Der Bot antwortet nicht im Chat.
- **Kamerafahrt:** Eintrag außerhalb des Ausschnitts (z. B. USA) → Karte fliegt hin und zurück zur Gesamtansicht; im Ausschnitt bei jedem 5. Eintrag Nahansicht der Region. Höchstens eine Fahrt alle 15 s. Einstellbar/abschaltbar.
- Länder: nur die angehakten zählen (Positivliste, 21 Länder wählbar). Nicht enthaltene Länder wie Ukraine oder Russland werden nie angenommen.
- OBS-Browserquelle: `/chat-map/overlay` (1920 × 1080), Vorschau mit Kamerafahrten: `/chat-map/overlay?test=1`.

## Datenschutz
- Jeder Stream beginnt mit leerer Karte (Streamstart), Einträge werden **spätestens nach 16 Stunden** gelöscht, auch ohne neuen Stream (Prüfung alle 5 Minuten).
- Öffentlich (Overlay) nur Profilbild und Lage des PLZ-Gebiets; Name und PLZ nur im Control Center. Einträge werden nicht ins Backup übernommen.

## Einspielen
- Keine Änderung an `compose.yaml` oder an der Datenbankstruktur.
- Neu starten: **`bcc-web`** und **`bcc-twitch`**. Gern mit „Freigeben und Installieren“.
- Die Weboberfläche braucht Internetzugang zu `download.geonames.org` (Postleitzahlen, einmal je Land) und `tile.openstreetmap.org` (Kartenkacheln, einmal je Kachel). Gespeichert wird unter `data/chat-map/`.

## Prüfen
1. Modul einschalten, Live-Zentrale → Chat-Karte → „Postleitzahlen jetzt laden“: DE, AT, CH … mit Anzahl.
2. Vorschau öffnen: Karte mit Beispielpunkten und Statistik.
3. Im Chat `DE50968` schreiben: Eintrag erscheint in der Liste und auf der Karte.
