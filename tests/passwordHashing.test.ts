import { Scrypt } from 'lucia'
import { describe, expect, it } from 'vitest'
import {
	hashPassword,
	isLegacyScryptHash,
	verifyPassword,
} from '../convex/lib/passwordHashing'

describe('passwordHashing', () => {
	it('hashes with PBKDF2 and verifies', async () => {
		const hash = await hashPassword('correct horse')
		expect(hash.startsWith('pbkdf2-sha512$')).toBe(true)
		expect(isLegacyScryptHash(hash)).toBe(false)
		expect(await verifyPassword('correct horse', hash)).toBe(true)
		expect(await verifyPassword('wrong horse', hash)).toBe(false)
	})

	it('still verifies legacy Lucia Scrypt hashes', async () => {
		const legacy = await new Scrypt().hash('correct horse')
		expect(isLegacyScryptHash(legacy)).toBe(true)
		expect(await verifyPassword('correct horse', legacy)).toBe(true)
		expect(await verifyPassword('wrong horse', legacy)).toBe(false)
	})

	it('rejects malformed hashes', async () => {
		expect(await verifyPassword('x', '')).toBe(false)
		expect(await verifyPassword('x', 'pbkdf2-sha512$abc$zz$zz')).toBe(false)
	})
})
