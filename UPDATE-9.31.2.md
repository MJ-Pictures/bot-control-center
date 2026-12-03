# Update 9.31.2 – Stream-Bingo: Belohnung mit Punkten

Enthält alles aus 9.31.0 (Stream-Bingo) und 9.31.1 (Abstimmung, Vorschläge).

## Neu
- **Belohnung** unter Live-Zentrale → Stream-Bingo → Einstellungen, **standardmäßig aus**. Gutgeschrieben wird in der Punktewährung des Chat-Spiels.
- **Punkte pro Feld** (Standard 10): für alle, die ein Feld per Abstimmung grün gemacht haben, bzw. für den Vorschlagenden nach der Bestätigung.
- **Bonus pro Reihe/Spalte/Diagonale** (Standard 50): für alle, die zu einem Feld dieser Linie beigetragen haben.
- **Bonus volles Board** (Standard 100): für alle Beteiligten.
- **Obergrenze je Zuschauer und Bingo** (Standard 300), gilt bis zum nächsten Start.
- Mods, die direkt markieren, und der Modus „Nur Broadcaster und Mods“ bringen keine Punkte. Aufheben bucht nichts zurück.
- Gutschriften stehen in der Bingo-Meldung im Chat, im Bingo-Protokoll und beim Chat-Spiel unter den Buchungen („Stream-Bingo“).

## Einspielen
- Keine Änderung an `compose.yaml` oder an der Datenbankstruktur.
- Neu starten: **`bcc-web`**.

## Prüfen
1. Chat-Spiel muss an sein. Belohnung einschalten, Modus „Vorschlag“, Pause 0, Bingo 3×3 starten.
2. Zuschauer A schlägt `!1a` vor, Mod `!ok1a` → A hat 10 Punkte mehr (Konto beim Chat-Spiel prüfen, Buchung „Stream-Bingo“).
3. `!1b` als Mod direkt, `!1c` von Zuschauer B vorschlagen und bestätigen → Bingo-Meldung mit „🎁 …: B +60, A +50“.

## Prüfschritte aus 9.31.0/9.31.1 (falls noch nicht erledigt)
- Board anlegen, Overlay in OBS, Bingo starten, `!1a` als Mod, Reihe voll → „BINGO!“.
- Abstimmung: zwei Konten `!1a` → 1/2, dann grün. Vorschlag: `!1b` blinkt, `!ok1b` bzw. `!un1b`.
