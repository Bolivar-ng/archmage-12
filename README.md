# Archmage 12

An online card game for **2 to 12 players**, each on their own phone. Guess exactly how many tricks you will win, then try to be right.

*[Deutsche Version](README.de.md)*

![Start screen, bidding, playing a card and scores](docs/screens.png)

## Why

Trick-prediction card games usually stop at six players. Our family is bigger than that, and we wanted to play together on New Year's Eve. So this version has a larger deck, eight suits and a table made for twelve people on a small screen. After the first test games, small groups wanted to play too, so it now starts at two.

## Play

1. Open the link, enter your name, choose **Create a table**.
2. Send the invite link, or let the others scan the QR code.
3. Choose the number of rounds, then **Start the game**. Only the people at the table play, unless you add bots.

Everyone at the table can invite others, not only the host.

Nothing to install, no account. The game speaks English, French and German. You can also practise alone against bots.

Everyone has a red **Fahh** button: the whole table hears the family's own recording and sees it in huge letters, with the name of the culprit. Guests wait 5 seconds between two. The host can keep it to themselves in the menu.

At the end there is a podium, and nicknames: the winner is **the Seer**, the best single round makes **the King of Fahh**, the most over-optimistic player is **the Dreamer**, and last place is **the Rare Lion**.

## Rules

- In round 1 everyone gets one card, in round 2 two cards, and so on.
- **Bids are simultaneous and secret.** They are revealed together when the last player has bid.
- Follow the suit that was led if you can. The highest card of that suit wins (2 is lowest, Ace highest); trump beats it. No suit is stronger than another.
- **Wizard (blue W):** always wins (the first one played, if there are several). **Fool:** always loses. Both may be played at any time.
- **Trump** is the suit of the card turned up after dealing. Fool: no trump. Wizard: the dealer chooses. No card left: no trump.
- **Points:** exact bid, 20 + 10 per trick. Otherwise, −10 per trick of difference.
- There is no turn timer. The table waits for everyone.

| Players | Suits (2–A) | Wizards | Fools | Cards | Most rounds |
|---|---|---|---|---|---|
| 2–5 | 4 | 4 | 4 | 60 | 12 |
| 6 | 4 | 4 | 4 | 60 | 10 |
| 7 | 5 | 5 | 5 | 75 | 10 |
| 8 | 6 | 6 | 6 | 90 | 11 |
| 9 | 7 | 7 | 7 | 105 | 11 |
| 10 | 7 | 7 | 7 | 105 | 10 |
| 11–12 | 8 | 8 | 8 | 120 | 10 |

Optional for 11–12 players: two trump suits. The higher number wins; with equal numbers, the card played first.

## Run and deploy

You need [Node.js](https://nodejs.org) 22 or later and a free [Cloudflare](https://dash.cloudflare.com/sign-up) account.

```sh
npm install
npm run dev        # local game on http://localhost:8787
npm test           # rules and table tests
npx wrangler login # once
npm run deploy     # prints the public link
```

A new deployment interrupts running games for a moment. Phones reconnect by themselves, but avoid deploying during a party.

## How it works

One Cloudflare Worker serves the page and the game. Each table is a Durable Object, which is the only place where that game is decided. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

- Phones only receive what their player may see: no other hands, no hidden bids.
- The state is saved after every action, so a closed browser can come back to the same hand.
- Plain JavaScript modules, no framework and no build step.

## Made by a human and an AI

**Bolivar Nouaze Nguegoh** had the idea, set the rules and the look of the table, made the product decisions and runs the project. **Claude** (Anthropic) proposed the architecture, wrote the code, tests and documentation from that brief.

## Licence

[MIT](LICENSE). The fonts Outfit and Grenze Gotisch are under the SIL Open Font License 1.1. The QR code generator is by Kazuhiko Arase (MIT).

Archmage 12 is an independent, non-commercial family project with its own name and artwork. It is not affiliated with any publisher of similar card games.
