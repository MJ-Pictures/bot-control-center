# Update 9.29.3 – Discord: Datum und Zahlen lösen keinen Link-Filter mehr aus

## Korrektur
- **Discord → Sicherheit → Moderation → Link-Whitelist:** Bisher wertete der Discord-Bot jede Folge mit Punkt als Link. Ein Datum wie `01.01.2027` wurde dabei als Adresse `1.1.7.235` gelesen und gelöscht. Dasselbe passierte bei Versionsnummern (`9.29.2`), Dezimalzahlen (`1.5`), Daten wie `24.12.` und bei Sätzen ohne Leerzeichen nach dem Punkt (`toll.Und`, `z.B.das`).
- Discord nutzt jetzt **dieselbe Link-Erkennung wie der Twitch-Chat**:
  - Was mit `http://`, `https://` oder `www.` beginnt, ist immer ein Link.
  - Ohne diese Anfänge zählt nur eine Adresse mit echter Domain-Endung (z. B. `beispiel.de`, `discord.gg/abc`).
  - Reine Zahlenfolgen sind kein Link mehr, auch eine IP-Adresse ohne `http://` nicht. Mit `http://` davor wird sie weiter erkannt.
- Discord-Schreibweisen werden sauber gelesen: maskierte Links `[Text](https://…)`, `<https://…>`, Spoiler `||…||` und Fettschrift.
- **Unverändert:** erlaubte Domains (mit allen Pfaden und Unterdomains), erlaubte spezifische Links, Ausnahmen für Administrator- und Moderatorrolle, Eskalation und Warntexte. „Protokoll & Test“ prüft mit derselben Erkennung.

## Einspielen
- Keine Änderung an `compose.yaml`, Datenbank oder Rechten.
- Neu starten: nur **`bcc-discord`**.

## Prüfen
1. In einem Kanal mit Link-Whitelist `01.01.2027` posten: Die Nachricht bleibt stehen.
2. Einen nicht freigegebenen Link posten (z. B. `https://example.com`): Er wird wie bisher gelöscht.
