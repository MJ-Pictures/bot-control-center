# Update 9.31.1 – Stream-Bingo: Abstimmung und Vorschläge

Enthält auch alles aus 9.31.0 (Modul „Stream-Bingo“). Wer 9.31.0 noch nicht eingespielt hat, findet die Prüfschritte dazu am Ende.

## Neu
- **Wer darf markieren?** (Live-Zentrale → Stream-Bingo → Einstellungen) hat jetzt drei Modi:
  1. **Nur Broadcaster und Mods** (wie in 9.31.0).
  2. **Abstimmung durch die Zuschauer:** Ein Feld wird grün, sobald *N* verschiedene Zuschauer es innerhalb von *X* Sekunden nennen (Standard 3 Stimmen in 60 Sekunden). Das Overlay zeigt am Feld den Stand, z. B. **2/3**.
  3. **Vorschlag aus dem Chat, Mods bestätigen:** Der erste Zuschauer, der ein Feld nennt, schlägt es vor; das Feld **blinkt** im Overlay. Mods bestätigen mit `!ok1a` … oder lehnen mit `!un1a` … ab, beides geht auch im Control Center. Der Vorschlag verfällt nach einstellbarer Zeit (Standard 120 Sekunden).
- In allen Modi markieren Broadcaster und Mods (optional VIPs) sofort.
- **Pause pro Zuschauer** (Standard 10 Sekunden): Wer ein Feld genannt hat, wird so lange ignoriert.
- Im Control Center zeigt das Live-Board offene Stimmen und Vorschläge mit **Bestätigen**/**Ablehnen**; das Protokoll nennt die Beteiligten.

## Einspielen
- Keine Änderung an `compose.yaml` oder an der Datenbankstruktur.
- Neu starten: **`bcc-web`**.

## Prüfen
1. Modus „Abstimmung“, 2 Stimmen, 60 Sekunden, Pause 0. Bingo starten, etwa 30 Sekunden warten.
2. Zwei verschiedene Zuschauerkonten schreiben `!1a`: Nach der ersten Stimme zeigt das Overlay 1/2, nach der zweiten ist das Feld grün.
3. Modus „Vorschlag“: Ein Zuschauer schreibt `!1b` → Feld blinkt, Bot meldet den Vorschlag. Ein Mod schreibt `!ok1b` → Feld grün. Erneut mit `!1c` vorschlagen, Mod schreibt `!un1c` → Vorschlag weg.
4. Einen Vorschlag einfach verfallen lassen: Nach der eingestellten Zeit hört das Blinken auf.

## Prüfschritte aus 9.31.0
1. Modul einschalten, Board 3×3 beschriften, ein Feld als Joker, speichern, als Vorlage sichern.
2. Overlay-Adresse in OBS einfügen, Bingo starten: Board erscheint, Joker ist grün.
3. Als Mod `!1a` → Feld grün; eine Reihe vollmachen → „BINGO!“ im Overlay und im Chat.
4. `!un1a`, `!bingoreset`, Bingo beenden → `!1a` wirkt nicht mehr.
