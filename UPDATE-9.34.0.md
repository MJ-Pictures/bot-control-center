# Update 9.34.0 – Programm im laufenden Event anpassen

## Neu
- **Live-Zeile** unter jedem gespeicherten Programmpunkt, wirkt sofort:
  - **▲ / ▼** tauscht mit dem Punkt davor/danach (Zeitfenster und Pause wandern mit, alle anderen Punkte bleiben).
  - **−5 / +5 ab hier** verschiebt den Punkt und alle folgenden.
  - **Dauer −5 / +5** verlängert oder kürzt den Punkt, die folgenden rücken nach.
  - **⏱ Jetzt starten** (mit Rückfrage): Punkt beginnt jetzt, folgende rücken um dieselbe Zeit, manuelle Steuerung endet.
- **▶** heißt jetzt „Nur als Jetzt markieren“ (Zeiten bleiben).
- **Eigenes Recht „Programm (Timetable)“** unter Live-Betrieb. Twitch-Moderatoren bekommen es automatisch. Andere Nutzer ohne Admin brauchen das neue Recht (vorher genügte das Followathon-Recht).
- **Zwei Bearbeiter:** Speichern mit veraltetem Stand wird abgelehnt („… inzwischen von X geändert“), Knopf „Neu laden“. „Zuletzt geändert von …“ über der Liste.
- Bei ungespeicherten Änderungen sind die Live-Knöpfe gesperrt; Auto-Neuladen alle 15 s, nie während einer Eingabe.

## Einspielen
- Keine Änderung an `compose.yaml` oder an der Datenbankstruktur.
- Neu starten: **`bcc-web`**. Gern mit „Freigeben und Installieren“ (Wartungsmodus).

## Prüfen
1. Live-Zentrale → Programm: Unter jedem Punkt steht die Live-Zeile.
2. „+5 ab hier“ beim zweiten Punkt → er und alle folgenden beginnen 5 Min. später.
3. Eine Uhrzeit ändern, ohne zu speichern → Hinweis erscheint, Live-Knöpfe sind gesperrt.
4. Mit einem Mod-Konto anmelden → Programm ist sichtbar und bearbeitbar.
