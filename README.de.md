# Archmage 12

Ein Online-Kartenspiel für **2 bis 12 Personen**, alle am eigenen Handy. Sage genau voraus, wie viele Stiche du machst, und versuche dann, recht zu behalten.

*[English version](README.md)*

![Startbildschirm, Ansage, Karte spielen und Punktestand](docs/screens.png)

## Warum

Bei Stich-Vorhersagespielen ist meist bei sechs Personen Schluss. Unsere Familie ist größer, und wir wollten an Silvester zusammen spielen. Deshalb hat diese Version mehr Karten, acht Farben und einen Tisch, an dem zwölf Leute auf einen kleinen Bildschirm passen. Nach den ersten Testspielen wollten auch kleine Gruppen spielen, deshalb geht es jetzt ab zwei Personen los.

## Spielen

1. Link öffnen, Namen eingeben, **Tisch eröffnen** wählen.
2. Einladungslink senden oder den QR-Code scannen lassen.
3. Anzahl der Runden wählen, dann **Spiel starten**. Es spielen nur die Personen am Tisch, außer man fügt Bots hinzu.

Alle am Tisch können andere einladen, nicht nur der Host.

Keine Installation, kein Konto. Das Spiel gibt es auf Englisch, Französisch und Deutsch. Allein kann man gegen Bots üben.

Alle haben einen roten Knopf **Fahh**: Der ganze Tisch hört die Aufnahme der Familie und sieht sie in riesigen Buchstaben, mit dem Namen der schuldigen Person. Gäste warten 5 Sekunden dazwischen. Der Host kann den Knopf im Menü für die anderen abschalten.

Am Ende gibt es ein Podium und Spitznamen: Platz eins ist **das Orakel**, die beste einzelne Runde macht **den König des Fahh**, wer am meisten zu viel ansagt, ist **der Träumer**, und der letzte Platz ist **der Rare Lion**.

## Regeln

- In Runde 1 bekommen alle eine Karte, in Runde 2 zwei Karten und so weiter.
- **Angesagt wird gleichzeitig und geheim.** Aufgedeckt wird, sobald die letzte Ansage da ist.
- Die geforderte Farbe muss bedient werden, wenn möglich. Die höchste Karte dieser Farbe gewinnt (2 ist die niedrigste, Ass die höchste), Trumpf schlägt sie. Keine Farbe ist stärker als eine andere.
- **Wizard (blaues W):** gewinnt immer (bei mehreren der zuerst gespielte). **Narr:** verliert immer. Beide dürfen jederzeit gespielt werden.
- **Trumpf** ist die Farbe der Karte, die nach dem Austeilen aufgedeckt wird. Narr: kein Trumpf. Wizard: Wer gegeben hat, wählt. Keine Karte übrig: kein Trumpf.
- **Punkte:** genau getroffen 20 + 10 pro Stich, sonst −10 pro Stich Abweichung.
- Es gibt keine Zeitbegrenzung. Der Tisch wartet auf alle.

| Personen | Farben (2–A) | Wizards | Narren | Karten | Höchstens Runden |
|---|---|---|---|---|---|
| 2–5 | 4 | 4 | 4 | 60 | 12 |
| 6 | 4 | 4 | 4 | 60 | 10 |
| 7 | 5 | 5 | 5 | 75 | 10 |
| 8 | 6 | 6 | 6 | 90 | 11 |
| 9 | 7 | 7 | 7 | 105 | 11 |
| 10 | 7 | 7 | 7 | 105 | 10 |
| 11–12 | 8 | 8 | 8 | 120 | 10 |

Optional für 11–12 Personen: zwei Trumpffarben. Die höhere Zahl gewinnt, bei gleicher Zahl die zuerst gespielte Karte.

## Starten und veröffentlichen

Nötig sind [Node.js](https://nodejs.org) ab Version 22 und ein kostenloses [Cloudflare](https://dash.cloudflare.com/sign-up)-Konto.

```sh
npm install
npm run dev        # lokales Spiel auf http://localhost:8787
npm test           # Tests für Regeln und Tisch
npx wrangler login # einmalig
npm run deploy     # zeigt den öffentlichen Link
```

Eine neue Veröffentlichung unterbricht laufende Spiele kurz. Die Handys verbinden sich von selbst wieder, aber besser nicht mitten in der Feier veröffentlichen.

## Aufbau

Ein Cloudflare Worker liefert die Seite und das Spiel aus. Jeder Tisch ist ein Durable Object; nur dort wird über das Spiel entschieden. Mehr dazu (auf Englisch): [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

- Handys erhalten nur, was die jeweilige Person sehen darf: keine fremden Karten, keine geheimen Ansagen.
- Der Stand wird nach jeder Aktion gespeichert. Wer den Browser schließt, bekommt dieselben Karten zurück.
- Reine JavaScript-Module, kein Framework, kein Build-Schritt.

## Von einem Menschen und einer KI

**Bolivar Nouaze Nguegoh** hatte die Idee, hat Regeln und Tischbild vorgegeben, die Produktentscheidungen getroffen und leitet das Projekt. **Claude** (Anthropic) hat die Architektur vorgeschlagen und nach diesen Vorgaben Code, Tests und Dokumentation geschrieben.

## Lizenz

[MIT](LICENSE). Die Schriften Outfit und Grenze Gotisch stehen unter der SIL Open Font License 1.1. Der QR-Code-Generator ist von Kazuhiko Arase (MIT).

Archmage 12 ist ein unabhängiges, nicht kommerzielles Familienprojekt mit eigenem Namen und eigenen Zeichnungen. Es steht in keiner Verbindung zu Verlagen ähnlicher Kartenspiele.
