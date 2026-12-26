import type { EndReason } from './match'
import type { MatchConfig } from './config'
import type { Seat, Team } from './seats'

export interface Account { name: string; face: number }

/** A passkey that was just made, as the browser hands it over. Everything binary is in base64url. */
export interface NewPasskey { id: string; clientData: string; authenticator: string; publicKey: string; algorithm: number }
/** The proof that someone has a passkey. */
export interface Proof { id: string; clientData: string; authenticator: string; signature: string }

/** A finished game as it is listed. */
export interface GameSummary {
  id: string
  ended: number
  winner: Team | null
  reason: EndReason
  config: Pick<MatchConfig, 'boards' | 'time' | 'increment' | 'delay' | 'variant'>
  /** The seat of the person who asked. */
  seat: Seat
  players: { seat: Seat; name: string; face: number }[]
}

/** The ways to sign that a passkey may use: ECDSA with P-256, and RSA. Every device has one of them. */
export const ALGORITHMS = [-7, -257]

export const toBase64 = (bytes: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '')
export const fromBase64 = (text: string) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))

/** What is stored in place of a browser's key. The key is random, so it can't be guessed from this. */
export const hashOf = async (key: string) => toBase64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key)))
