# Update 9.33.0 – Programm (Timetable) für Events

## Neu
- **Modul „Programm“** (Live-Zentrale → Programm). Schalter unter Administration → Integrationen → Module, **standardmäßig aus**.
- **Programmpunkte** mit Startzeit, optional Ende und Untertitel/Gast. Ohne Ende läuft ein Punkt bis zum nächsten.
- **Automatisch nach Uhrzeit:** Jetzt / Als Nächstes. Per Knopf **Weiter/Zurück**, einzelnen Punkt als „Jetzt“ setzen, **Zurück zur Uhrzeit**. **Verspätung** in Minuten verschiebt alle Punkte, die noch nicht begonnen hatten.
- **Anzeigen** (OBS-Browserquellen, transparent, je eigene Adresse `/timetable/overlay?w=…`):
  - **Timetable** für den Pausenscreen: Uhrzeiten, Untertitel, JETZT/UP NEXT, vergangene Punkte, Event-Titel, Anzahl.
  - **Ecke** für die Szenen: Position (4 Ecken), Als Nächstes, Jetzt läuft, Uhrzeit, Countdown, Untertitel.
  - Beschriftungen, Schriftgröße, Farben, Kasten (Deckkraft bis 0 %) je Anzeige.
- Vorlage: zwei Anzeigen sind schon angelegt („Pausenscreen“ und „Ecke oben rechts“).
- Backup-Abschnitt „Programm (Timetable)“.

## Einspielen
- Keine Änderung an `compose.yaml` oder an der Datenbankstruktur.
- Neu starten: **`bcc-web`**.

## Prüfen
1. Modul einschalten, unter Programm zwei, drei Punkte um die aktuelle Uhrzeit anlegen, speichern.
2. Bei „Pausenscreen“ und „Ecke oben rechts“ jeweils „Vorschau öffnen“: Jetzt/Als Nächstes stimmen, Countdown zählt.
3. Adressen als Browserquellen (1920 × 1080) in Pausen- bzw. Live-Szene legen.
4. „Weiter ▶“ und „Verspätung 10 Min.“ ausprobieren: Die Anzeigen ändern sich sofort.
