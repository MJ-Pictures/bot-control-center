# Update 9.31.0 – Stream-Bingo (Teil 1)

## Neu
- **Modul „Stream-Bingo“** (Live-Zentrale → Stream-Bingo). Schalter unter Administration → Integrationen → Module, **standardmäßig aus**.
- Raster mit Ereignissen in **3×3, 4×4 oder 5×5**. Reihen sind nummeriert (1, 2, 3 …), Spalten haben Buchstaben (A, B, C …).
- **Chat-Befehle, solange das Bingo läuft:**
  - `!1a`, `!2c` … markiert ein Feld (Broadcaster und Mods, optional VIPs)
  - `!un1a` … hebt die Markierung auf (Broadcaster und Mods)
  - `!bingoreset` setzt alle Felder zurück (Broadcaster und Mods)
  - `!bingo` zeigt allen den Stand
  - Zuschauer ohne Recht werden still ignoriert. Solange das Bingo läuft, gehen diese Befehle eigenen Commands mit gleichem Namen vor.
- **Bingo-Erkennung** für Reihen, Spalten, Diagonalen und volles Board; Meldung im Chat wählbar (keine, nur bei Bingo, bei jeder Markierung).
- **Joker-Felder** sind von Anfang an markiert. Felder mischen, Board leeren, **Vorlagen** speichern und laden.
- **OBS-Browserquelle** `/bingo/overlay`: Größe in Prozent, Deckkraft, Farben, Titel, Feldnamen, Animation beim Markieren, „BINGO!“-Einblendung, optional der Name, wer markiert hat. Standardmäßig ausgeblendet, solange kein Bingo läuft.
- **Backup:** neuer Abschnitt „Stream-Bingo“ (Board, Vorlagen, Einstellungen; ohne Protokoll).
- Neues Recht **Stream-Bingo** (ansehen/bearbeiten) unter den Zugriffsrechten.

## Einspielen
- Keine Änderung an `compose.yaml` oder an der Datenbankstruktur (Zustand als Dokument `bingo`).
- Neu starten: **`bcc-web`**. Der Twitch-Bot muss nicht neu starten; er lädt die Befehlsliste alle 30 Sekunden neu.

## Prüfen
1. Modul einschalten, Live-Zentrale → Stream-Bingo öffnen.
2. Board 3×3 beschriften, ein Feld als Joker markieren, speichern, als Vorlage sichern.
3. Overlay-Adresse als Browserquelle in OBS einfügen, Bingo starten: Das Board erscheint, der Joker ist grün.
4. Nach etwa 30 Sekunden als Mod im Chat `!1a` schreiben: Feld wird grün. Als normaler Zuschauer `!1b`: nichts passiert.
5. Eine Reihe vollmachen: „BINGO!“ im Overlay, Meldung im Chat.
6. `!un1a` und `!bingoreset` prüfen, dann Bingo beenden: `!1a` wirkt nicht mehr.
