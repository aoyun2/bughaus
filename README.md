# Bughaus

Bughaus is a website for playing bughouse, which is chess for two teams of two. Each team has one player on each of two boards, with opposite colours. When you capture a piece, your partner gets it and can place it on their own board instead of moving.

![A game on a computer. Your board is on the left. Your partner's board, the chat and the buttons are on the right.](docs/desktop.webp)

## Playing

- **Quick pairing** puts you in a public room with the time control you choose. The game starts when four people are seated.
- **Create a room** gives you a four-letter code to send to friends. The room is private unless you list it on the home page.
- The first person in a room is its host. The host sets the rules, starts the games, fills empty seats with bots, and can make someone else the host.
- When a room has more than four people, the others wait in line. The host decides whether players take turns or the winners stay.

The host can change the time control, the starting position, how drops and promotions work, whether a drop may give check or checkmate, how the match is scored, and who may chat.

On a phone, your board is at the bottom and your partner's is above it.

<img src="docs/phone.webp" width="300" alt="A game on a phone. The partner's board is at the top with the chat beside it. The player's own board is below.">

## Running it on your computer

You need Node.js 22.19 or later.

```sh
npm install
npm run dev
```

Open http://localhost:5173. The game server runs on port 8787. `npm test` runs the tests, and `node scripts/audit-layout.mjs` checks every screen for layout faults at 12 window sizes.

## Hosting

Bughaus runs on Cloudflare and fits in the free plan. It has two parts, and both are created in the Cloudflare dashboard from this repository.

1. The game server is a Worker. Import the repository as a Worker and keep the default settings, which come from `wrangler.jsonc`.
2. The site is a Pages project, because Pages gives it a short address such as `bughaus.pages.dev`. Import the repository as a Pages project with the build command `npm run build` and the output directory `dist`.

Two settings connect them. `SITE` in `wrangler.jsonc` is the address of the site, and the server accepts connections only from there. `VITE_SERVER` in `.env.production` is the address of the Worker. When `VITE_SERVER` is not set, the site expects the server at its own address, and the Worker can serve both.

One Durable Object holds every room, its clocks and its players' connections. The free plan allows 13,000 GB-s of Durable Object time a day, and an object that is always running uses about 10,800. Two objects would go over the limit, so all rooms share one. The object saves running games every 15 seconds and loads them again after a restart.

The free plan also allows 100,000 requests a day. Page loads do not count. When a limit is reached, requests fail until the next day and nothing is billed.

For more players than one object can handle, use a paid plan and assign rooms to several `Hall` objects by room code in `src/worker/index.ts`.

## Code

| Path | Contents |
| --- | --- |
| `src/shared` | The rules, clocks, matches and rooms. The server and the browser run the same code. |
| `src/worker` | The HTTP API and the Durable Object that holds the rooms. |
| `src/client/session.ts` | One player's connection to a room. It shows your move immediately, and the server then confirms or corrects it. |
| `src/client/scene` | The layout, the perspective, dragging, and the animations between boards. |
| `src/client/board` | The drawing of one board on a canvas. |
| `src/client/engine` | Fairy-Stockfish in a Web Worker. It plays for bots and rates moves. |
| `engine` | The changes to Fairy-Stockfish and the script that compiles it. |

The server checks every move and keeps the clocks. Bot moves are calculated in one player's browser, and the server checks them like any other move.

### Move ratings

Each browser compares the engine's two best lines before a move. A move is great (!) when it is the engine's first choice and clearly better than the second. It is brilliant (!!) when it also gives up material. Every browser searches the same number of positions from an empty cache, so all four players see the same ratings.

After a great or brilliant move, the board lights the squares along the piece's attacks and marks what it checks, forks, pins or uncovers. `src/shared/reason.ts` finds these from the position alone. It does not use the engine's next moves, because showing them would help a player during the game.

## Licence

Bughaus is licensed under AGPL-3.0-or-later. It includes work by others:

- [Fairy-Stockfish](https://github.com/fairy-stockfish/Fairy-Stockfish), GPL-3.0, with the changes in `engine/`
- [chessops](https://github.com/niklasf/chessops), GPL-3.0-or-later
- Pieces from [Lichess](https://github.com/lichess-org/lila): cburnett (Colin M.L. Burnett, GPL-2.0+), merida (Armando Hernandez Marroquin, GPL-2.0+), chessnut (Alexis Luengas, Apache-2.0), mpchess (Maxime Chupin, GPL-3.0+), fantasy (Maurizio Monge, MIT), rhosgfx (RhosGFX, CC0)
- Wood, maple and marble boards from Lichess (the lila authors and pirouetti, AGPL-3.0+)
- Piece sounds by [Enigmahack](https://github.com/Enigmahack), from [Lichess](https://github.com/lichess-org/lila), AGPL-3.0-or-later
- Marimba from [VSCO 2 Community Edition](https://github.com/sgossner/VSCO-2-CE), CC0
- [Archivo](https://github.com/Omnibus-Type/Archivo), OFL-1.1
