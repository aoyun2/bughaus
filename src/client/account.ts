import { signal } from '@preact/signals'
import { ALGORITHMS, fromBase64, toBase64, type Account, type GameSummary, type NewPasskey, type Proof } from '../shared/account'
import { changeKey, face, name, playerKey, rename, setFace } from './identity'
import { Refused } from './net/link'
import { readStored, writeStored } from './settings'

/** Whether this browser is signed in, as far as it knows. The server decides. */
const KEPT = 'bughaus.account'
export const signedIn = signal(readStored<boolean>(KEPT) === true)
const mark = (now: boolean) => { signedIn.value = now; writeStored(KEPT, now) }

const MESSAGES: Record<string, string> = {
  taken: 'That name is taken', unknown: 'There is no account for that passkey', proof: 'That didn’t work. Try again.', 'too many': 'Too many tries from your network. Wait a minute.',
  'signed in': 'This browser is already signed in', name: 'Choose another name',
}

async function ask<T>(method: string, path = '', body?: unknown): Promise<T> {
  const answer = await fetch(`${import.meta.env.BASE_URL}account${path && `/${path}`}`, { method, headers: { authorization: `Bearer ${playerKey()}` }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(8000) })
  if (answer.ok) return answer.json() as Promise<T>
  const { error } = await answer.json().catch(() => ({})) as { error?: string }
  if (error === 'signed out') mark(false)
  throw error && MESSAGES[error] ? new Refused(MESSAGES[error]) : new Error(`HTTP ${answer.status}`)
}

const take = (account: Account) => { rename(account.name); setFace(account.face); mark(true) }

/** Asks the device for a passkey. Closing its window is an answer, not a mistake, and gives null. */
async function passkey<T>(ask: () => Promise<Credential | null>, read: (credential: PublicKeyCredential) => T): Promise<T | null> {
  if (!window.PublicKeyCredential) throw new Refused('This browser has no passkeys. Open bugha.us in Safari or Chrome.')
  try {
    const credential = await ask()
    return credential && read(credential as PublicKeyCredential)
  } catch (error) {
    if (['NotAllowedError', 'AbortError'].includes((error as Error).name)) return null
    throw new Refused(MESSAGES.proof)
  }
}
const challenge = async () => fromBase64((await ask<{ challenge: string }>('POST', 'challenge')).challenge)

/** Makes an account with this browser's name, character and games. Returns whether there is one now. */
export async function createAccount() {
  const question = await challenge(), user = { id: crypto.getRandomValues(new Uint8Array(16)), name: name.value, displayName: name.value }
  const made = await passkey(() => navigator.credentials.create({ publicKey: {
    challenge: question, rp: { name: 'Bughaus' }, user, pubKeyCredParams: ALGORITHMS.map(alg => ({ type: 'public-key', alg })),
    authenticatorSelection: { residentKey: 'required', requireResidentKey: true, userVerification: 'preferred' },
  } }), ({ rawId, response }): NewPasskey => {
    const answer = response as AuthenticatorAttestationResponse
    return { id: toBase64(rawId), clientData: toBase64(answer.clientDataJSON), authenticator: toBase64(answer.getAuthenticatorData()), publicKey: toBase64(answer.getPublicKey()!), algorithm: answer.getPublicKeyAlgorithm() }
  })
  if (made) take(await ask<Account>('POST', 'create', { name: name.value, face: face.value, passkey: made }))
  return made !== null
}

/** Signs in to an account that was made before, here or on another device. */
export async function signIn() {
  const question = await challenge()
  const proof = await passkey(() => navigator.credentials.get({ publicKey: { challenge: question, userVerification: 'preferred' } }), ({ rawId, response }): Proof => {
    const answer = response as AuthenticatorAssertionResponse
    return { id: toBase64(rawId), clientData: toBase64(answer.clientDataJSON), authenticator: toBase64(answer.authenticatorData), signature: toBase64(answer.signature) }
  })
  if (proof) take(await ask<Account>('POST', 'enter', proof))
  return proof !== null
}

/** The browser gets a new key, because the old one belongs to the account. */
export async function signOut() { await ask('POST', 'leave'); mark(false); changeKey() }
export async function deleteAccount() { await ask('DELETE'); mark(false); changeKey() }

/** Changes the name and character everywhere. Without an account they are only kept here. */
export async function saveProfile(next: Account) {
  if (signedIn.value) await ask('POST', '', next)
  rename(next.name)
  setFace(next.face)
}

/** Takes over what was changed on another device. */
export async function refresh() {
  if (!signedIn.value) return
  const account = await ask<Account | null>('GET').catch(() => undefined)
  if (account) take(account)
  else if (account === null) mark(false)
}

export const gamesBefore = (before?: number) => ask<GameSummary[]>('GET', `games${before ? `?before=${before}` : ''}`)
