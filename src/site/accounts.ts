import { ALGORITHMS, fromBase64, hashOf, toBase64, type Account, type GameSummary, type NewPasskey, type Proof } from '../shared/account'
import type { MatchConfig } from '../shared/config'
import { cleanName, isFace, isKey } from '../shared/protocol'
import type { Seat } from '../shared/seats'
import type { Env } from './env'

/** How long someone has to answer their device's question, in ms. */
const PATIENCE = 5 * 60_000
const BODY_MAX = 8192
/** Games in one page of the list. */
const PAGE = 30

/** A refusal, with a word the browser turns into a message. */
class Refusal extends Error { constructor(readonly word: string, readonly status = 400) { super(word) } }

const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } })
const nameKey = (name: string) => name.normalize('NFKC').toLowerCase().replace(/\s/g, '')

/**
 * Accounts, under /account. A browser says who it is with its own random key, the same one it plays with, and an account is a list of such
 * browsers. A passkey adds a browser to the list.
 */
export async function accounts(request: Request, env: Env, url: URL): Promise<Response> {
  try {
    const key = request.headers.get('authorization')?.replace(/^Bearer /, '') ?? ''
    if (!isKey(key)) throw new Refusal('key', 401)
    if (Number(request.headers.get('content-length') ?? 0) > BODY_MAX) throw new Refusal('too large', 413)
    const who = await hashOf(key), body = request.method === 'POST' ? await request.json<Record<string, unknown>>().catch(() => ({})) : {}
    return json(await answer(`${request.method} ${url.pathname.replace(/^\/account\/?/, '')}`.trim(), { db: env.DB, who, body, url }) ?? null)
  } catch (error) {
    if (error instanceof Refusal) return json({ error: error.word }, error.status)
    throw error
  }
}

interface Ask { db: D1Database; who: string; body: Record<string, unknown>; url: URL }

function answer(what: string, ask: Ask): Promise<unknown> {
  switch (what) {
    case 'GET': return mine(ask)
    case 'POST': return update(ask)
    case 'DELETE': return remove(ask)
    case 'POST challenge': return challenge(ask)
    case 'POST create': return create(ask)
    case 'POST enter': return enter(ask)
    case 'POST leave': return leave(ask)
    case 'GET games': return games(ask)
    default: throw new Refusal('not found', 404)
  }
}

/** The account this browser is signed in to. */
const accountOf = ({ db, who }: Ask) =>
  db.prepare('SELECT a.id, a.name, a.face FROM browsers b JOIN accounts a ON a.id = b.account WHERE b.key = ? AND b.active = 1').bind(who).first<Account & { id: string }>()

async function mine(ask: Ask): Promise<Account | null> {
  const found = await accountOf(ask)
  return found && { name: found.name, face: found.face }
}

function profile({ name, face }: Record<string, unknown>): Account {
  const clean = cleanName(name)
  if (!clean || !nameKey(clean) || !isFace(face)) throw new Refusal('name')
  return { name: clean, face }
}

/** The unique index on names is what decides, so two people can't take one at the same moment. */
const taken = (error: unknown): never => { throw String(error).includes('accounts.name_key') ? new Refusal('taken', 409) : error }

async function update(ask: Ask): Promise<Account> {
  const { name, face } = profile(ask.body), found = await accountOf(ask)
  if (!found) throw new Refusal('signed out', 401)
  await ask.db.prepare('UPDATE accounts SET name = ?, name_key = ?, face = ? WHERE id = ?').bind(name, nameKey(name), face, found.id).run().catch(taken)
  return { name, face }
}

async function challenge({ db, who }: Ask) {
  const text = toBase64(crypto.getRandomValues(new Uint8Array(32)).buffer), now = Date.now()
  await db.batch([
    db.prepare('DELETE FROM challenges WHERE expires < ?').bind(now),
    db.prepare('INSERT INTO challenges (challenge, key, expires) VALUES (?, ?, ?)').bind(text, who, now + PATIENCE),
  ])
  return { challenge: text }
}

/** Checks that a device answered the question this browser was given, on this site, with someone there. Each question can be answered once. */
async function check({ db, who, url }: Ask, type: string, clientData: string, authenticator: string) {
  const said = JSON.parse(new TextDecoder().decode(fromBase64(clientData))) as { type: string; challenge: string; origin: string }
  const asked = await db.prepare('DELETE FROM challenges WHERE challenge = ? AND key = ? AND expires > ? RETURNING challenge').bind(said.challenge, who, Date.now()).first()
  const data = fromBase64(authenticator), site = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(url.hostname)))
  if (!asked || said.type !== type || new URL(said.origin).host !== url.host || data.length < 37 || site.some((byte, i) => byte !== data[i]) || !(data[32] & 1)) throw new Refusal('proof', 403)
}

const texts = <T extends object>(value: T, ...names: (keyof T)[]) => { if (names.some(name => typeof value?.[name] !== 'string' || !value[name])) throw new Refusal('proof', 403) }

async function create(ask: Ask): Promise<Account> {
  const { name, face } = profile(ask.body), passkey = ask.body.passkey as NewPasskey
  texts(passkey, 'id', 'clientData', 'authenticator', 'publicKey')
  if (!ALGORITHMS.includes(passkey.algorithm)) throw new Refusal('proof', 403)
  try { await check(ask, 'webauthn.create', passkey.clientData, passkey.authenticator); await keyFrom(passkey.publicKey, passkey.algorithm) } catch { throw new Refusal('proof', 403) }
  if (await accountOf(ask)) throw new Refusal('signed in', 409)
  const id = crypto.randomUUID(), now = Date.now(), { db } = ask
  await db.batch([
    db.prepare('INSERT INTO accounts (id, name, name_key, face, created) VALUES (?, ?, ?, ?, ?)').bind(id, name, nameKey(name), face, now),
    db.prepare('INSERT INTO passkeys (id, account, public_key, algorithm, created) VALUES (?, ?, ?, ?, ?)').bind(passkey.id, id, passkey.publicKey, passkey.algorithm, now),
    db.prepare('INSERT INTO browsers (key, account, active) VALUES (?, ?, 1)').bind(ask.who, id),
  ]).catch(taken)
  return { name, face }
}

async function enter(ask: Ask): Promise<Account> {
  const proof = ask.body as unknown as Proof, { db } = ask
  texts(proof, 'id', 'clientData', 'authenticator', 'signature')
  const found = await db.prepare('SELECT p.public_key, p.algorithm, a.id, a.name, a.face FROM passkeys p JOIN accounts a ON a.id = p.account WHERE p.id = ?').bind(proof.id)
    .first<Account & { id: string; public_key: string; algorithm: number }>()
  if (!found) throw new Refusal('unknown', 404)
  let good = false
  try {
    await check(ask, 'webauthn.get', proof.clientData, proof.authenticator)
    const signed = new Uint8Array([...fromBase64(proof.authenticator), ...new Uint8Array(await crypto.subtle.digest('SHA-256', fromBase64(proof.clientData)))])
    const signature = fromBase64(proof.signature), ecdsa = found.algorithm === ALGORITHMS[0]
    good = await crypto.subtle.verify(ecdsa ? { name: 'ECDSA', hash: 'SHA-256' } : 'RSASSA-PKCS1-v1_5', await keyFrom(found.public_key, found.algorithm), ecdsa ? fromDer(signature) : signature, signed)
  } catch { /* Not a proof. */ }
  if (!good) throw new Refusal('proof', 403)
  const other = await accountOf(ask)
  if (other && other.id !== found.id) throw new Refusal('signed in', 409)
  // What was played in this browser before belongs to the account from here on. A browser that has left an account gets a new key, so nobody else's games come along.
  const { changes } = (await db.prepare('INSERT INTO browsers (key, account, active) VALUES (?, ?, 1) ON CONFLICT (key) DO UPDATE SET active = 1 WHERE account = excluded.account').bind(ask.who, found.id).run()).meta
  if (!changes) throw new Refusal('signed in', 409)
  return { name: found.name, face: found.face }
}

async function leave({ db, who }: Ask) { await db.prepare('UPDATE browsers SET active = 0 WHERE key = ?').bind(who).run() }

/** Deletes an account. Its games stay for the others who played in them, without the name. */
async function remove(ask: Ask) {
  const found = await accountOf(ask), { db } = ask
  if (!found) throw new Refusal('signed out', 401)
  await db.batch([
    db.prepare("UPDATE players SET name = 'Deleted', key = '' WHERE key IN (SELECT key FROM browsers WHERE account = ?)").bind(found.id),
    ...['passkeys', 'browsers'].map(table => db.prepare(`DELETE FROM ${table} WHERE account = ?`).bind(found.id)),
    db.prepare('DELETE FROM accounts WHERE id = ?').bind(found.id),
  ])
}

/** The games of an account, from every browser it was played in, or those of this browser. The newest come first. */
async function games({ db, who, url }: Ask): Promise<GameSummary[]> {
  const before = Number(url.searchParams.get('before')) || Date.now() + PATIENCE
  const { results } = await db.prepare(`
    WITH own AS (SELECT ?1 AS key UNION SELECT key FROM browsers WHERE account = (SELECT account FROM browsers WHERE key = ?1 AND active = 1)),
    last AS (SELECT p.game, p.seat, p.ended FROM own JOIN players p ON p.key = own.key WHERE p.ended < ?2 ORDER BY p.ended DESC LIMIT ?3)
    SELECT last.game AS id, last.seat AS mine, last.ended, g.winner, g.reason, g.config, p.seat, p.name, p.face
    FROM last JOIN games g ON g.id = last.game JOIN players p ON p.game = last.game ORDER BY last.ended DESC, p.seat`)
    .bind(who, before, PAGE).all<{ id: string; mine: Seat; ended: number; winner: 0 | 1 | null; reason: GameSummary['reason']; config: string; seat: Seat; name: string; face: number }>()
  const list = new Map<string, GameSummary>()
  for (const { id, mine, ended, winner, reason, config, seat, name, face } of results) {
    if (!list.has(id)) {
      const { boards, time, increment, delay, variant } = JSON.parse(config) as MatchConfig
      list.set(id, { id, ended, winner, reason, seat: mine, config: { boards, time, increment, delay, variant }, players: [] })
    }
    list.get(id)!.players.push({ seat, name, face })
  }
  return [...list.values()]
}

const keyFrom = (publicKey: string, algorithm: number) =>
  crypto.subtle.importKey('spki', fromBase64(publicKey), algorithm === ALGORITHMS[0] ? { name: 'ECDSA', namedCurve: 'P-256' } : { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify'])

/** Passkeys sign with two numbers in DER, each as long as it needs to be. The browser's crypto wants both with 32 bytes. */
function fromDer(der: Uint8Array) {
  const raw = new Uint8Array(64)
  let at = 2
  for (const end of [32, 64]) {
    const number = der.slice(at + 2, at + 2 + der[at + 1]), digits = number.slice(Math.max(0, number.length - 32))
    raw.set(digits, end - digits.length)
    at += 2 + der[at + 1]
  }
  return raw
}
