# Bughaus

Online bughouse: 2v2 chess where your partner plays the pieces you take.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/aoyun2/bughaus)

## Run it

```sh
npm install
npm run dev      # rooms on :8787, client with hot reload on :5173
npm test
npm run deploy   # needs `npx wrangler login` once
```

## Hosting

Bughaus runs as one Cloudflare Worker, which serves the site and the rooms. One Durable Object holds every room, its clocks and its players' WebSockets. It saves running games every 15 seconds and restores them after a restart.

The free plan includes 100,000 requests a day and 13,000 GB-s a day of Durable Object time. One object that never sleeps uses about 10,800 GB-s a day, which is why the rooms share one. When a free limit is reached, requests fail until the next day. Nothing is billed.

To grow past one object, send each room code to one of several `Hall` objects in `src/worker/index.ts` on a paid plan.

GitHub Pages can only serve files. The rooms need a server, so it cannot run Bughaus.

## How it fits together

| Path | What it does |
| --- | --- |
| `src/shared` | Rules, clocks, match and room. The server and every client run this same code. It has no timers or I/O. |
| `src/worker` | The HTTP API, and the Durable Object that holds all rooms and the public room list. |
| `src/client/session.ts` | Plays your moves immediately, then lets the server confirm or correct them. Runs bots and rates moves. |
| `src/client/scene` | The 3D stage: camera, layouts, input and effects. |
| `src/client/board` | One canvas per board. |
| `src/client/engine` | Fairy-Stockfish in a Web Worker, used for bots and for rating moves. |
| `engine` | Builds Fairy-Stockfish without threads, so it needs no special HTTP headers. |

The server decides every move and clock. Bots are computed by the host's browser and checked by the server like any other move.

The home page follows the public game with the most people in it. When there is none, it plays recorded engine games from `scripts/record-games.mts`.

The first person in a room is its host. The host chooses the rules, starts games, adds bots and can make someone else the host. When more than four people are there, the rest wait in line and `src/shared/line.ts` decides who plays next.

Move ratings compare the engine's two best lines before a move. A great move is the engine's first choice and clearly better than the second. A brilliant one also gives up material. Each device searches a fixed number of nodes with an empty hash, so everyone sees the same ratings.

## Licence and credits

AGPL-3.0-or-later. It includes:

- [Fairy-Stockfish](https://github.com/fairy-stockfish/Fairy-Stockfish), GPL-3.0, with the changes in `engine/`
- [chessops](https://github.com/niklasf/chessops), GPL-3.0-or-later
- Pieces from [Lichess](https://github.com/lichess-org/lila): cburnett (Colin M.L. Burnett, GPL-2.0+), merida (Armando Hernandez Marroquin, GPL-2.0+), chessnut (Alexis Luengas, Apache-2.0), mpchess (Maxime Chupin, GPL-3.0+), fantasy (Maurizio Monge, MIT), rhosgfx (RhosGFX, CC0)
- Wood, maple and marble boards from Lichess (the lila authors and pirouetti, AGPL-3.0+)
- Piece sounds by [Enigmahack](https://github.com/Enigmahack), from [Lichess](https://github.com/lichess-org/lila), AGPL-3.0-or-later
- Marimba from [VSCO 2 Community Edition](https://github.com/sgossner/VSCO-2-CE), CC0
- [Archivo](https://github.com/Omnibus-Type/Archivo), OFL-1.1
