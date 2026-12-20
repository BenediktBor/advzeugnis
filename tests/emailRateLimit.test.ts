import { describe, expect, it } from 'vitest'
import {
	authEmailRateLimitKey,
	consumeEmailSendWindow,
	inviteEmailRateLimitKey,
	schoolInviteRateLimitKey,
} from '../convex/lib/emailRateLimit'

describe('emailRateLimit helpers', () => {
	it('builds stable keys', () => {
		expect(authEmailRateLimitKey('  User@Example.COM ')).toBe('auth:user@example.com')
		expect(inviteEmailRateLimitKey('school_1', 'A@b.c')).toBe('invite:school_1:a@b.c')
		expect(schoolInviteRateLimitKey('school_1')).toBe('invite-school:school_1')
	})

	it('allows first send and increments within the window', () => {
		const first = consumeEmailSendWindow(null, 1_000, 2, 60_000)
		expect(first).toEqual({
			allowed: true,
			next: { windowStartedAt: 1_000, count: 1 },
		})

		const second = consumeEmailSendWindow(first.next, 1_500, 2, 60_000)
		expect(second).toEqual({
			allowed: true,
			next: { windowStartedAt: 1_000, count: 2 },
		})
	})

	it('blocks when the limit is reached and reports retryAfterMs', () => {
		const blocked = consumeEmailSendWindow(
			{ windowStartedAt: 1_000, count: 2 },
			1_500,
			2,
			60_000,
		)
		expect(blocked.allowed).toBe(false)
		if (blocked.allowed) throw new Error('expected block')
		expect(blocked.retryAfterMs).toBe(59_500)
		expect(blocked.next).toEqual({ windowStartedAt: 1_000, count: 2 })
	})

	it('resets the window after it expires', () => {
		const reset = consumeEmailSendWindow(
			{ windowStartedAt: 1_000, count: 99 },
			61_000,
			2,
			60_000,
		)
		expect(reset).toEqual({
			allowed: true,
			next: { windowStartedAt: 61_000, count: 1 },
		})
	})
})
