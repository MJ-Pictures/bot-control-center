# Update 9.39.0 – Urlaubsmodus

Enthält auch 9.38.2 (Bild, Video und Ton im Kanalpunkte-Alert), 9.38.1, 9.38.0 und 9.37.0, falls noch nicht eingespielt. Einzelheiten dazu im Changelog.

## Neu
- **Discord → Kanalzeiten → Urlaubsmodus:** eigene Texte, Kanäle und Rollen, unabhängig vom Wartungsmodus.
- **Zurück am / Uhrzeit** (Zeitzone der Kanalzeiten): `{datum}` in den Texten wird ersetzt.
- **Zum Termin automatisch freigeben** (Standard: aus). Ist der Server dann ausgeschaltet, passiert das kurz nach dem nächsten Start.

## Einspielen
- Keine Änderung an `compose.yaml` oder Datenbankschema.
- Neu starten: **`bcc-web`** und **`bcc-discord`**.
- Wer 9.38.0 noch nicht eingespielt hat, startet zusätzlich **`bcc-twitch`** neu, schaltet unter Administration → Module **Kanalpunkte** ein und verbindet das Kanal-Konto neu.

## Vor dem Herunterfahren
1. Texte, Kanäle, Rollen und Termin eintragen, **Urlaubsmodus aktivieren**.
2. Warten, bis die Sperrmeldung im Kanal steht und die Karte keinen Fehler zeigt. Am besten mit einem Testkonto der gesperrten Rolle prüfen.
3. Erst dann die NAS herunterfahren.

## Gut zu wissen
- Bei ausgeschaltetem Server sind die Bots offline; nicht gesperrte Kanäle bleiben offen.
- Wird das Modul „Kanalzeiten“ ausgeschaltet, bleibt die Sperre bestehen und es gibt keine automatische Freigabe.
- Die Urlaubseinstellungen sind nicht Teil der Einstellungs-Sicherung.
