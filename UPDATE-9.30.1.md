# Update 9.30.1 – Zählspiel im Backup

## Neu
- **Administration → Backup / Restore:** eigener Abschnitt **„Discord · Zählspiel“** mit Einstellungen (Kanal, Fehlermodus, Texte, Reaktionen), Zählstand, Rekord, Summen und Verlauf.
- **Wiederherstellen:**
  - Einstellungen, Rekord, Summen und Verlauf kommen aus dem Backup.
  - Der **Zählstand** nur, wenn er **höher** ist als der laufende. Ein älteres Backup wirft eine laufende Reihe nicht zurück.
  - Die letzte zählende Person wird zurückgesetzt, damit danach jeder weiterzählen darf. Im Kanal wird nichts gepostet.
  - Gibt es den gesicherten Kanal auf diesem Server nicht (gelöscht, anderer Server), wird das Zählspiel **ausgeschaltet** und nach dem Wiederherstellen ein Hinweis angezeigt. Dann unter Minigame → Zählspiel den Kanal neu wählen.
  - Der Modulschalter wird dabei nicht verändert.
- Ältere Backups ohne diesen Abschnitt lassen sich wie bisher wiederherstellen.

## Einspielen
- Keine Änderung an `compose.yaml` oder an der Datenbankstruktur.
- Neu starten: **`bcc-web`** und **`bcc-discord`**.

## Prüfen
1. Backup erstellen: Der Abschnitt „Zählspiel“ ist angehakt, die Vorschau zeigt Stand und Rekord.
2. Ein paar Zahlen weiterzählen, dann das Backup nur mit „Zählspiel“ wiederherstellen: Der laufende (höhere) Stand bleibt, der Verlauf zeigt „Aus Backup wiederhergestellt“.
