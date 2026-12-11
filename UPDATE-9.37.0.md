# Update 9.37.0 – Gewinnspiel: frühere Gewinner nachrangig, Teilnehmende entfernen

Enthält auch 9.36.0 und 9.36.1 (Mitglieder-Karte, Laufleiste der Chat-Karte), falls noch nicht eingespielt.

## Neu
- **Ziehungsregeln** (Seite Gewinnspiel, unten): „Frühere Gewinner nachrangig ziehen“, standardmäßig **aus**.
  Wer in den letzten N Gewinnspielen gewonnen hat (einstellbar 1–20, Standard 3), bleibt im Lostopf, wird aber erst gezogen,
  wenn alle anderen schon gezogen wurden. Nach N weiteren Gewinnspielen zählt die Person wieder ganz normal.
  In der Teilnehmerliste sind diese Personen mit ↓ und gestrichelt markiert. Die Regel gilt sofort, auch für ein laufendes Gewinnspiel.
- **Teilnehmende entfernen** (Administration → Module → Gewinnspiel): Option „Teilnehmende per ✕ aus dem Lostopf entfernen erlauben“,
  standardmäßig **aus**. Eingeschaltet erscheint in der Teilnehmerliste ein kleines ✕ (nur mit dem Recht, Gewinnspiele zu bearbeiten),
  mit Bestätigung. Entfernte Personen können im selben Gewinnspiel nicht erneut teilnehmen und werden unter der Liste angezeigt;
  bereits gezogene Gewinner lassen sich nicht entfernen. Jede Entfernung steht im Protokoll.
- Hinweis in der Oberfläche: Gezogen wird gleichverteilt mit kryptografischem Zufall, jede Person ist genau einmal im Lostopf, VIPs haben keinen Bonus.

## Einspielen
- Keine Änderung an `compose.yaml` oder Datenbank (die Sperrliste liegt im vorhandenen Zusatzfeld des Gewinnspiels).
- Neu starten: **`bcc-web`** und **`bcc-twitch`** (für 9.36.0 zusätzlich `bcc-discord`).
- Nicht während eines laufenden Gewinnspiels einspielen.

## Prüfen
1. Gewinnspiel-Seite: Karte „Ziehungsregeln“ ist da, Haken aus.
2. Administration → Module → Gewinnspiel: Option „Teilnehmende per ✕ … erlauben“ ist aus; in der Teilnehmerliste kein ✕.
3. Option einschalten, Test-Gewinnspiel starten, eine Person per ✕ entfernen, Person schreibt das Keyword erneut → bleibt draußen.
4. Regel einschalten (N = 3), ziehen: Personen mit ↓ kommen erst dran, wenn alle anderen gezogen sind.
