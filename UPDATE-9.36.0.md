# Update 9.36.0 – Mitglieder-Karte für Discord

Enthält auch 9.35.0 (Chat-Karte), falls noch nicht eingespielt.

## Neu
- Modul **Mitglieder-Karte** (Discord → Mitglieder → Mitglieder-Karte, standardmäßig **aus**; einschalten unter Administration → Integrationen → Module).
- `/karte plz: 50968` – freiwillig eintragen bzw. Ort ändern (nur Deutschland). Auf der Karte steht nur der **Ort**, nicht die Postleitzahl.
- `/karte` – persönlicher Kartenlink (nur für dich sichtbar, Standard 24 Std. gültig).
- `/karte aktion: Austragen` – Eintrag löschen. Wer den Server verlässt, wird automatisch gelöscht.
- Kartenseite: verschieben, zoomen, zusammengefasste Profilbilder, Namen beim Darüberfahren, Ortsliste, eigener Eintrag hervorgehoben.
- **Hinweis-Banner** oben auf der Karte, dass die Teilnahme freiwillig ist (Laufband oder fest, Text einstellbar).

## Einspielen
- Keine Änderung an `compose.yaml` oder an der Datenbankstruktur.
- Neu starten: **`bcc-web`** und **`bcc-discord`** (für 9.35.0 zusätzlich `bcc-twitch`). Gern mit „Freigeben und Installieren“.
- Der Discord-Bot braucht Internetzugang zu `download.geonames.org` (Ortsdaten, einmalig, gespeichert unter `discord-data/member-map/`). Kartenkacheln laufen über den Zwischenspeicher der Weboberfläche.
- Die Kartenlinks brauchen eine öffentliche https-Adresse des Control Centers (wie beim `/admin`-Link).

## Prüfen
1. Modul einschalten: `/karte` erscheint in Discord (kann ein paar Sekunden dauern).
2. `/karte plz: 50968` → Antwort mit Ort, Freiwilligkeits-Hinweis und Link.
3. Link öffnen: Banner, Karte, eigener Eintrag hervorgehoben.
4. `/karte aktion: Austragen` → Eintrag verschwindet.
