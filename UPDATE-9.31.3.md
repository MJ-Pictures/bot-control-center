# Update 9.31.3 – Discord-Zugriffsrechte: verständliche Änderungen und Kanalübersicht

Enthält alles aus 9.31.0 bis 9.31.2 (Stream-Bingo mit Abstimmung, Vorschlägen und Belohnung).

## Neu (Moderation & Sicherheit → Zugriffsrechte)
- **Geplante Änderungen:** Jede Zeile mit „Änderung“ zeigt, welches Recht sich wie ändern würde, z. B. „Reaktionen hinzufügen (Add Reactions): ❌ verboten → ✅ erlaubt“. Deutsche Bezeichnung, englischer Discord-Name in Klammern.
- **Ziele der Vorlage:** INFORMATIONEN, COMMUNITY, SOCIAL MEDIA, FUNKRAUM, INTERN, Warteraum und BwTalk lassen sich hier zuordnen oder auf „nicht verwenden“ stellen. „Vorbelegung“ nimmt wie bisher die ID aus der Installation. Meldekopf und Regelkanal werden weiter unter Freischaltung gewählt.
- **Fehlende Ziele sperren nicht mehr** die ganze Vorlage, sie werden übersprungen („bereit mit Lücken“).
- **Alle Kanäle:** jede Kategorie und jeder Kanal mit den wirksamen Rechten für @everyone und die Freischaltrolle, Synchronisierung mit der Kategorie, Abdeckung durch die Vorlage und alle Einträge (ausklappbar). Warnungen bei nicht synchronisierten Kanälen und bei Kanälen, die @everyone vor der Regelbestätigung sieht.

## Einspielen
- Keine Änderung an `compose.yaml` oder an der Datenbankstruktur.
- Neu starten: **`bcc-web`** und **`bcc-discord`**.

## Prüfen
1. Zugriffsrechte öffnen: Bei `regeln` / @everyone steht unter dem Grund, welches Recht abweicht.
2. Unter „Ziele der Vorlage“ beim Warteraum den Kanal **Warteraum (FUNKRAUM)** wählen, „Zuordnung speichern“: Status „gefunden“, technische Prüfung ohne Lücke, die Warteraum-Zeile erscheint in „Geplante Änderungen“.
3. „Alle Kanäle“: MINIGAME und `zählen` sind zu sehen; Hinweise prüfen.
4. Erst danach, wenn alles stimmt, „Zugriffsvorlage anwenden“.
