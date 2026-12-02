# Update 9.30.0 – Discord: Zählspiel mit Nachtruhe

## Neu: Zählspiel
- **Minigame → Zählspiel:** In einem festen Discord-Kanal wird reihum hochgezählt (1, 2, 3 …). Der Bot reagiert auf jede richtige Zahl mit ✅ und auf jeden Fehler mit ❌.
- Das Modul ist **standardmäßig aus**. Einschalten unter **Administration → Integrationen → Module → Zählspiel**, danach auf der Seite Zählspiel den Kanal wählen und „Zählspiel aktiv“ setzen.
- **Bei einem Fehler** (falsche Zahl, zweimal hintereinander, Text statt Zahl) zwei Möglichkeiten:
  - **Neustart:** Es geht wieder bei 1 los.
  - **Weiterzählen:** Nur ❌, die erwartete Zahl bleibt stehen.
- Text wird **nicht gelöscht**, nur mit ❌ markiert. Wortfilter und Moderation greifen wie überall; vom Filter gelöschte Nachrichten werden nicht gewertet.
- Wird die zuletzt gezählte Zahl gelöscht oder bearbeitet, nennt der Bot den richtigen Stand.
- Rekord, Verlauf, Zählstand korrigieren und Rekord zurücksetzen im Control Center. Keine XP.

## Nachtruhe
- Das Zählspiel hat **keine eigene Zeitsteuerung**. Den Zählkanal unter **Discord → Server → Kanalzeiten** als Profil eintragen (z. B. 22:00–06:00). Dann ist der Kanal nachts für die Freischaltrolle gesperrt.
- Solange der Zählkanal geschlossen ist (oder Wartungs-/Notfallmodus läuft), **wertet das Spiel nichts**, auch keine Nachrichten von Rollen, die weiter schreiben dürfen. Der Zählstand bleibt über Nacht stehen.
- Die Zählspiel-Seite zeigt, ob für den Kanal eine Nachtruhe eingerichtet ist.

## Einspielen
- Keine Änderung an `compose.yaml` oder an der Datenbankstruktur. Einstellungen und Zählstand werden als Dokumente `counting-config` und `counting-state` gespeichert.
- Neu starten: **`bcc-web`** und **`bcc-discord`**.
- Discord-Rechte des Bots im Zählkanal: Kanal ansehen, Nachrichten senden, Nachrichtenverlauf lesen, Reaktionen hinzufügen.

## Prüfen
1. Kanal anlegen (z. B. `#zählen`), Modul einschalten, Kanal wählen, speichern.
2. `1`, `2` mit zwei Konten: jeweils ✅. Dann eine falsche Zahl: ❌ und Meldung.
3. Unter Kanalzeiten ein Profil für den Zählkanal anlegen, „Jetzt schließen“: Eine Zahl vom Admin-Konto bekommt keine Reaktion. „Jetzt öffnen“: Es geht mit der nächsten Zahl weiter.
