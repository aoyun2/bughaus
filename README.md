# Silviant

Bughouse chess online, two against two. Pieces you capture go to your partner, who can drop them on their own board.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/aoyun2/silviant)

## Run it

```sh
npm install
npm run dev      # rooms on :8787, client with hot reload on :5173
npm test
npm run deploy   # needs `npx wrangler login` once
```

## Hosting

Silviant runs as one Cloudflare Worker, which serves the site and the rooms. Each room is a Durable Object that holds the match, the clocks and the players' WebSockets. It works on Cloudflare's free plan.

GitHub Pages can only serve files. Bot games run entirely in the browser and work there, but online rooms need the Worker.

## How it fits together

| Path | What it does |
| --- | --- |
| `src/shared` | Rules, clocks, match and room. The server and every client run this same code. It has no timers or I/O. |
| `src/worker` | The HTTP API, one Durable Object per room, and one for the public room list. |
| `src/client/session.ts` | Plays your moves immediately, then lets the server confirm or correct them. Runs bots and rates moves. |
| `src/client/scene` | The 3D stage: camera, layouts, input and effects. |
| `src/client/board` | One canvas per board. |
| `src/client/engine` | Fairy-Stockfish in a Web Worker, used for bots and for rating moves. |
| `engine` | Builds Fairy-Stockfish without threads, so it needs no special HTTP headers. |

The server decides every move and clock. Bots are computed by the host's browser and checked by the server like any other move.

Move ratings compare the engine's two best lines before a move. A great move is the engine's first choice and clearly better than the second. A brilliant one also gives up material. Each device searches a fixed number of nodes with an empty hash, so everyone sees the same ratings.

## Licence and credits

AGPL-3.0-or-later. It includes:

- [Fairy-Stockfish](https://github.com/fairy-stockfish/Fairy-Stockfish), GPL-3.0, with the changes in `engine/`
- [chessops](https://github.com/niklasf/chessops), GPL-3.0-or-later
- Pieces from [Lichess](https://github.com/lichess-org/lila): cburnett (Colin M.L. Burnett, GPL-2.0+), merida (Armando Hernandez Marroquin, GPL-2.0+), chessnut (Alexis Luengas, Apache-2.0), mpchess (Maxime Chupin, GPL-3.0+), fantasy (Maurizio Monge, MIT), rhosgfx (RhosGFX, CC0)
- Wood, maple and marble boards from Lichess (the lila authors and pirouetti, AGPL-3.0+)
- Sounds by [Kenney](https://kenney.nl), CC0
- [Bricolage Grotesque](https://github.com/ateliertriay/bricolage) and [Hanken Grotesk](https://github.com/marcologous/hanken-grotesk), OFL-1.1
- [Lucide](https://lucide.dev) icons, ISC
