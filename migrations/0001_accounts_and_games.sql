-- Browsers and passkeys are how someone proves which account is theirs. There are no passwords.
CREATE TABLE accounts (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  -- The name as it is compared with others, so that "Ann" and "ann" are one name.
  name_key TEXT NOT NULL UNIQUE,
  face INTEGER NOT NULL,
  created INTEGER NOT NULL
);
CREATE TABLE passkeys (
  id TEXT PRIMARY KEY,
  account TEXT NOT NULL,
  public_key TEXT NOT NULL,
  algorithm INTEGER NOT NULL,
  created INTEGER NOT NULL
);
CREATE INDEX passkeys_account ON passkeys (account);
-- Browsers that are or were signed in, by the hash of their key. One that signed out keeps its row, because its games still belong to the account.
CREATE TABLE browsers (
  key TEXT PRIMARY KEY,
  account TEXT NOT NULL,
  active INTEGER NOT NULL
);
CREATE INDEX browsers_account ON browsers (account);
CREATE TABLE challenges (
  challenge TEXT PRIMARY KEY,
  key TEXT NOT NULL,
  expires INTEGER NOT NULL
);
CREATE TABLE games (
  id TEXT PRIMARY KEY,
  started INTEGER NOT NULL,
  ended INTEGER NOT NULL,
  boards INTEGER NOT NULL,
  -- 0 or 1, or null for a draw.
  winner INTEGER,
  reason TEXT NOT NULL,
  -- JSON: the rules, the starting position, and the moves in the order they were made.
  config TEXT NOT NULL,
  opening TEXT NOT NULL,
  moves TEXT NOT NULL
);
CREATE TABLE players (
  game TEXT NOT NULL,
  seat INTEGER NOT NULL,
  -- The hash of the key of the browser they played in.
  key TEXT NOT NULL,
  name TEXT NOT NULL,
  face INTEGER NOT NULL,
  ended INTEGER NOT NULL,
  PRIMARY KEY (game, seat)
) WITHOUT ROWID;
CREATE INDEX players_key ON players (key, ended);
