# Bughaus

[Bughaus](https://bugha.us) is a website for playing bughouse, which is chess for two teams of two or three. Each team has one player on every board, and its colours alternate from board to board. When you capture a piece, your partner gets it and can place it on their own board instead of moving.

![A 3v3 game on a computer. Your board is on the left. Your teammates' boards, the chat and the buttons are on the right.](docs/desktop.webp)

## Playing

- **Play with strangers** puts you in a public room with the time control you choose. You can play 2v2 or 3v3. The game starts when every seat is taken.
- **Play with friends** opens a room and gives you a four-letter code to send to friends. The room is private unless you list it on the home page.
- The first person in a room is its host. The host sets the rules and can make someone else the host. A game starts when every player is ready.
- Anyone in a room can watch instead of playing. If a player leaves during a game or loses their connection, someone who is watching can take over their seat, clock and pieces.
- When a room has more people than seats, the others wait in line. The host decides whether players take turns or the winners stay.

Teams change after every game, unless the host turns that off. Before a game, partners can swap colours by pressing theirs, and the host can drag any player to another place.

The host can choose a variant (Fischer random, Double random, No castling, King of the Hill or Three-check). They can also change the time control, how drops and promotions work, whether a drop may give check or checkmate, how the match is scored, and who may chat.

On a phone, your board is at the bottom and your partner's is above it.

<img src="docs/phone.webp" width="300" alt="A game on a phone. The partner's board is at the top with the chat beside it. The player's own board is below.">

Nobody needs an account to play. With one, a player's name, character and finished games are the same on all their devices, and nobody else can take the name for an account. People sign in with a passkey, which is their face, their fingerprint or their screen lock. The site stores no passwords or email addresses.

## Running it on your computer

You need Node.js 22.19 or later.

```sh
npm install
npm run dev
```

Open http://localhost:5173. The game server runs on port 8787. To try a game alone, open the home page with `?test` at the end of its address and press Play with friends. Test players take the free seats and play simple moves. They only join private rooms that you host. `?test=5` brings five of them. `npm test` runs the tests, one of which plays games with random events and checks after each event that the room is still valid. `node scripts/audit-layout.mjs` checks every screen for layout faults at 12 window sizes.

## Hosting

Bughaus runs on Cloudflare Workers and fits in the free plan. It is two Workers: `bughaus` serves the site and `bughaus-games` runs the games. Deploying a Worker restarts the games in it, so with two of them the site can be updated while people play. Change the addresses under `routes` in `wrangler.jsonc` and `src/games/wrangler.jsonc` to your own domain, or remove them. Run `npx wrangler login` and `npx wrangler d1 create bughaus`, and put the ID of your new database in both files. Then run `npm run deploy`, which sets up the database and deploys the games first, because the site needs them.

To deploy whenever you push, connect the repository to both Workers in the Cloudflare dashboard. This does not set up the database, so run `npx wrangler d1 migrations apply bughaus --remote` whenever there is a new file in `migrations`. The deploy command of `bughaus-games` is `npx wrangler deploy -c src/games/wrangler.jsonc`. Under its build watch paths, include `src/games/*`, `src/shared/*` and `package-lock.json`, so that it is only deployed when the games change.

Rooms are spread over up to 20 Durable Objects, called halls. A hall keeps the clocks and connections of its rooms, saves a changed game within a few seconds and loads it again after a restart. Moves made after the last save are sent again by the players. Another Durable Object, the lobby, serves the home page, shows who is online and sends each new room to the first hall with space. A hall opens no more rooms once it has 1,000 people. Finished games go to a D1 database. A hall keeps each one until the database has it. The letters of a room code add up to the number of its hall, so players connect to the hall directly.

The halls are filled one at a time because Cloudflare bills an object for the time it is awake. The free plan allows 13,000 GB-s of Durable Object time and 100,000 requests a day, and one object that is awake all day uses about 10,800 GB-s. Loading the site does not count as a request. When a limit is reached, the game server stops until the next day and nothing is billed.

One network can open 60 rooms and make 180 other requests in a minute. The limits are in `src/games/wrangler.jsonc`.

`scripts/load-test.mts` fills a local server with simulated games and measures how long moves take. The commands are at the top of the file.

## Code

| Path | Contents |
| --- | --- |
| `src/shared` | The rules, clocks, matches and rooms. The server and the browser run the same code. |
| `src/games` | The Worker that runs the games: the HTTP API, the halls that hold the rooms, and the lobby. |
| `src/site` | The Worker that serves the site, with a title and a description for each room's link. It also has the accounts. |
| `migrations` | The tables of the database, for accounts and finished games. |
| `src/client/session.ts` | One player's connection to a room. It shows your move immediately, and the server then confirms or corrects it. |
| `src/client/scene` | The layout, the perspective, dragging, and the animations between boards. |
| `src/client/board` | The drawing of one board on a canvas. |
| `src/client/engine` | Fairy-Stockfish in a Web Worker. It rates moves. |
| `engine` | The changes to Fairy-Stockfish and the script that compiles it. |

The server checks every move and keeps the clocks.

### Move ratings

Each browser compares the engine's two best lines before a move. A move is great (!) when it is the engine's first choice and clearly better than the second. It is brilliant (!!) when it also gives up material. Every browser searches the same number of positions from an empty cache, so all four players see the same ratings.

After a great or brilliant move, the board lights the squares along the piece's attacks and marks what it checks, forks, pins or uncovers. `src/client/reason.ts` finds these from the position alone. It does not use the engine's next moves, because showing them would help a player during the game.

### Theme

The page is yellow. White is for whatever is pressed or read. Black is for text, icons, the running clock and what is selected. Red marks the main action of a screen, half of the logo, and a clock that is nearly out. The colours, the corner radius and the button edge are set once, at the top of `src/client/styles/base.css`.

`art/make.py` draws the characters, the buttons, the icons and the heading font. `art/share.mjs` makes `public/share.png`, the picture that shows where a link to the site is posted.

## Licence

Bughaus is licensed under AGPL-3.0-or-later. It includes work by others:

- [Fairy-Stockfish](https://github.com/fairy-stockfish/Fairy-Stockfish), GPL-3.0, with the changes in `engine/`
- [chessops](https://github.com/niklasf/chessops), GPL-3.0-or-later
- Pieces from [Lichess](https://github.com/lichess-org/lila): cburnett (Colin M.L. Burnett, GPL-2.0+), merida (Armando Hernandez Marroquin, GPL-2.0+), chessnut (Alexis Luengas, Apache-2.0), mpchess (Maxime Chupin, GPL-3.0+), fantasy (Maurizio Monge, MIT), rhosgfx (RhosGFX, CC0)
- Wood, maple and marble boards from Lichess (the lila authors and pirouetti, AGPL-3.0+)
- Piece sounds by [Enigmahack](https://github.com/Enigmahack), from [Lichess](https://github.com/lichess-org/lila), AGPL-3.0-or-later
- Marimba from [VSCO 2 Community Edition](https://github.com/sgossner/VSCO-2-CE), CC0
- Icons drawn from [Lucide](https://github.com/lucide-icons/lucide), ISC
- [TikTok Sans](https://github.com/tiktok/TikTokSans), OFL-1.1, for the words in emotes
- [Archivo](https://github.com/Omnibus-Type/Archivo), OFL-1.1, from which `art/make.py` makes the font of the headings
