export const AUTH_EMAIL_SEND_LIMIT = 5
export const AUTH_EMAIL_SEND_WINDOW_MS = 15 * 60 * 1000

export const INVITE_EMAIL_SEND_LIMIT = 5
export const INVITE_EMAIL_SEND_WINDOW_MS = 15 * 60 * 1000

export const SCHOOL_INVITE_SEND_LIMIT = 30
export const SCHOOL_INVITE_SEND_WINDOW_MS = 60 * 60 * 1000

export type EmailSendRateLimitState = {
	windowStartedAt: number
	count: number
}

export type EmailSendConsumeResult =
	| { allowed: true; next: EmailSendRateLimitState }
	| { allowed: false; retryAfterMs: number; next: EmailSendRateLimitState }

export function authEmailRateLimitKey(email: string) {
	return `auth:${email.trim().toLowerCase()}`
}

export function inviteEmailRateLimitKey(schoolId: string, email: string) {
	return `invite:${schoolId}:${email.trim().toLowerCase()}`
}

export function schoolInviteRateLimitKey(schoolId: string) {
	return `invite-school:${schoolId}`
}

export function consumeEmailSendWindow(
	existing: EmailSendRateLimitState | null,
	now: number,
	limit: number,
	windowMs: number,
): EmailSendConsumeResult {
	if (!existing || now - existing.windowStartedAt >= windowMs) {
		return {
			allowed: true,
			next: { windowStartedAt: now, count: 1 },
		}
	}

	if (existing.count >= limit) {
		return {
			allowed: false,
			retryAfterMs: Math.max(0, existing.windowStartedAt + windowMs - now),
			next: existing,
		}
	}

	return {
		allowed: true,
		next: {
			windowStartedAt: existing.windowStartedAt,
			count: existing.count + 1,
		},
	}
}
