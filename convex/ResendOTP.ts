import ResendProvider from '@auth/core/providers/resend'
import { generateRandomString } from '@oslojs/crypto/random'
import type { RandomReader } from '@oslojs/crypto/random'
import { ConvexError } from 'convex/values'
import { internal } from './_generated/api'
import { buildMagicLinkEmail } from './lib/emails'
import {
	AUTH_EMAIL_SEND_LIMIT,
	AUTH_EMAIL_SEND_WINDOW_MS,
	authEmailRateLimitKey,
} from './lib/emailRateLimit'

declare const process: {
	env: {
		AUTH_RESEND_KEY?: string
		AUTH_EMAIL_FROM?: string
	}
}

type ResendOTPOptions = {
	id: string
	buildEmail: (token: string) => { subject: string, text: string, html?: string }
}

type SendResendEmailArgs = {
	to: string
	subject: string
	text: string
	html?: string
}

type RateLimitActionCtx = {
	runMutation: (
		mutation: typeof internal.emailRateLimit.consumeSendSlot,
		args: { key: string, limit: number, windowMs: number },
	) => Promise<unknown>
}

/** Auth email verification / password-reset codes expire after 15 minutes. */
export const AUTH_EMAIL_MAX_AGE_SECONDS = 15 * 60

const OTP_ALPHABET = '0123456789ABCDEFGHJKLMNPQRSTUVWXYZ'

function requireFrom() {
	const from = process.env.AUTH_EMAIL_FROM?.trim()
	if (!from) {
		throw new Error('Missing AUTH_EMAIL_FROM')
	}
	return from
}

function createRandomReader(): RandomReader {
	return {
		read(bytes) {
			const randomBytes = crypto.getRandomValues(new Uint8Array(bytes.length))
			bytes.set(randomBytes)
		},
	}
}

export async function consumeAuthEmailSendSlot(ctx: RateLimitActionCtx, email: string) {
	await ctx.runMutation(internal.emailRateLimit.consumeSendSlot, {
		key: authEmailRateLimitKey(email),
		limit: AUTH_EMAIL_SEND_LIMIT,
		windowMs: AUTH_EMAIL_SEND_WINDOW_MS,
	})
}

export async function sendResendEmail(args: SendResendEmailArgs) {
	const apiKey = process.env.AUTH_RESEND_KEY
	if (!apiKey) throw new Error('Missing AUTH_RESEND_KEY')

	const response = await fetch('https://api.resend.com/emails', {
		method: 'POST',
		headers: {
			Authorization: `Bearer ${apiKey}`,
			'Content-Type': 'application/json',
		},
		body: JSON.stringify({
			from: requireFrom(),
			to: [args.to],
			subject: args.subject,
			text: args.text,
			...(args.html ? { html: args.html } : {}),
		}),
		signal: AbortSignal.timeout(12_000),
	})

	if (!response.ok) {
		const body = await response.text()
		throw new Error(`Resend email failed: ${response.status} ${body}`)
	}

	return await response.json() as { id?: string }
}

export function createResendOTPProvider(options: ResendOTPOptions) {
	return ResendProvider({
		id: options.id,
		apiKey: process.env.AUTH_RESEND_KEY,
		from: process.env.AUTH_EMAIL_FROM?.trim() || 'AdvancedZeugnis <noreply@localhost>',
		maxAge: AUTH_EMAIL_MAX_AGE_SECONDS,
		async generateVerificationToken() {
			return generateRandomString(createRandomReader(), OTP_ALPHABET, 10)
		},
		async sendVerificationRequest({ identifier: email, token }, ctx?: RateLimitActionCtx) {
			if (!ctx?.runMutation) {
				throw new ConvexError('Email rate limiting requires an auth action context')
			}
			await consumeAuthEmailSendSlot(ctx, email)
			const content = options.buildEmail(token)
			await sendResendEmail({
				to: email,
				subject: content.subject,
				text: content.text,
				html: content.html,
			})
		},
	})
}

type ResendMagicLinkOptions = {
	id: string
}

export function createResendMagicLinkProvider(options: ResendMagicLinkOptions) {
	return ResendProvider({
		id: options.id,
		apiKey: process.env.AUTH_RESEND_KEY,
		from: process.env.AUTH_EMAIL_FROM?.trim() || 'AdvancedZeugnis <noreply@localhost>',
		maxAge: AUTH_EMAIL_MAX_AGE_SECONDS,
		async sendVerificationRequest({ identifier: email, url }, ctx?: RateLimitActionCtx) {
			if (!ctx?.runMutation) {
				throw new ConvexError('Email rate limiting requires an auth action context')
			}
			await consumeAuthEmailSendSlot(ctx, email)
			const content = buildMagicLinkEmail(url)
			await sendResendEmail({
				to: email,
				subject: content.subject,
				text: content.text,
				html: content.html,
			})
		},
	})
}
