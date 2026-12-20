import { Scrypt } from 'lucia'

/**
 * Password hashing for the Convex Auth Password provider.
 *
 * Convex Auth hashes and verifies passwords inside the `auth:store` mutation,
 * which has a 1s execution limit. Lucia's pure-JS Scrypt (the library default)
 * regularly exceeds that limit, so new hashes use native WebCrypto PBKDF2.
 *
 * Format: `pbkdf2-sha512$<iterations>$<saltHex>$<keyHex>`
 * Legacy Lucia Scrypt hashes (`<saltHex>:<keyHex>`) are still recognised and
 * get migrated on the next successful sign-in (see `auth.ts`).
 */

const PREFIX = 'pbkdf2-sha512'
const ITERATIONS = 210_000
const KEY_BITS = 512
const SALT_BYTES = 16

function toHex(bytes: Uint8Array) {
	return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

function fromHex(hex: string) {
	if (hex.length % 2 !== 0 || !/^[0-9a-f]*$/i.test(hex)) return null
	const out = new Uint8Array(hex.length / 2)
	for (let i = 0; i < out.length; i++) out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16)
	return out
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array) {
	if (a.length !== b.length) return false
	let diff = 0
	for (let i = 0; i < a.length; i++) diff |= a[i]! ^ b[i]!
	return diff === 0
}

async function derive(password: string, salt: Uint8Array, iterations: number, bits: number) {
	const key = await crypto.subtle.importKey(
		'raw',
		new TextEncoder().encode(password.normalize('NFKC')),
		'PBKDF2',
		false,
		['deriveBits'],
	)
	const derived = await crypto.subtle.deriveBits(
		{ name: 'PBKDF2', hash: 'SHA-512', salt: salt as BufferSource, iterations },
		key,
		bits,
	)
	return new Uint8Array(derived)
}

export function isLegacyScryptHash(hash: string) {
	return !hash.startsWith(`${PREFIX}$`) && hash.split(':').length === 2
}

export async function hashPassword(password: string) {
	const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES))
	const key = await derive(password, salt, ITERATIONS, KEY_BITS)
	return `${PREFIX}$${ITERATIONS}$${toHex(salt)}$${toHex(key)}`
}

export async function verifyPbkdf2Password(password: string, hash: string) {
	const parts = hash.split('$')
	if (parts.length !== 4 || parts[0] !== PREFIX) return false
	const iterations = Number(parts[1])
	const salt = fromHex(parts[2]!)
	const expected = fromHex(parts[3]!)
	if (!Number.isInteger(iterations) || iterations <= 0 || !salt || !expected || expected.length === 0) {
		return false
	}
	const actual = await derive(password, salt, iterations, expected.length * 8)
	return constantTimeEqual(actual, expected)
}

/** Slow (pure-JS Scrypt). Only call from an action, never from a mutation. */
export async function verifyLegacyScryptPassword(password: string, hash: string) {
	return await new Scrypt().verify(hash, password)
}

export async function verifyPassword(password: string, hash: string) {
	if (isLegacyScryptHash(hash)) return await verifyLegacyScryptPassword(password, hash)
	return await verifyPbkdf2Password(password, hash)
}
