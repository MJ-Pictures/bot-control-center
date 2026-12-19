# Update 9.38.0 – Kanalpunkte: Belohnungen im Control Center verwalten

Enthält auch 9.37.0 (Gewinnspiel: frühere Gewinner nachrangig, Teilnehmende entfernen), falls noch nicht eingespielt.

## Neu
- **Modul „Kanalpunkte“** (Administration → Module, standardmäßig **aus**) mit der Seite **Live-Zentrale → Kanalpunkte**.
  Belohnungen anlegen, Kosten festlegen, bearbeiten, ein- und ausschalten und löschen. Einstellbar: Titel, Kosten, Beschreibung, Farbe,
  Grenze je Stream, Grenze je Zuschauer, Pause zwischen zwei Einlösungen, Texteingabe verlangen, „sofort als erledigt markieren“.
- **Wichtig (Twitch-Regel):** Das Control Center kann nur Belohnungen ändern, die es **selbst angelegt** hat. Bei Twitch von Hand angelegte
  Belohnungen stehen unten nur zur Ansicht. Mit **„Hier neu anlegen“** werden ihre Werte ins Formular übernommen; die alte Belohnung
  schaltest du danach im Twitch-Dashboard aus. Die Kanalpunkte der Zuschauer bleiben dabei erhalten.
- Automatische Belohnungen wie **„Meine Nachricht hervorheben“** bleiben bei Twitch und werden nicht berührt.
- Neue Rechte **Kanalpunkte ansehen / bearbeiten** in der Zugriffsverwaltung.

## Einspielen
- Keine Änderung an `compose.yaml` oder Datenbank.
- Neu starten: **`bcc-web`** und **`bcc-twitch`**.
- Danach: Administration → Module → **Kanalpunkte** einschalten.
- Administration → Twitch-Verbindungen: **Kanal-Konto neu verbinden** (als Kanalinhaber) und das Recht „Kanalpunkte verwalten“ bestätigen.

## Prüfen
1. Live-Zentrale → Kanalpunkte: Vor dem Neuverbinden steht dort der Hinweis auf das fehlende Recht, danach erscheinen die Belohnungen.
2. Eine Test-Belohnung anlegen (z. B. 1 Punkt), bei Twitch prüfen, ausschalten, löschen.
3. Eine bestehende Belohnung mit „Hier neu anlegen“ übernehmen, speichern, danach die alte im Twitch-Dashboard ausschalten.

## Hinweise
- Kanalpunkte-Belohnungen gibt es bei Twitch nur für Affiliates und Partner; sonst meldet die Seite eine verständliche Fehlermeldung.
- Einlösungen löst dieses Release noch **nicht** automatisch aus (Alert im Overlay, Aufgabenliste mit „erledigt/ablehnen“): das folgt in 9.38.1.
