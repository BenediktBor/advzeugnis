import { Password } from '@convex-dev/auth/providers/Password'
import { convexAuth, modifyAccountCredentials, retrieveAccount } from '@convex-dev/auth/server'
import { ConvexError } from 'convex/values'
import type { DataModel } from './_generated/dataModel'
import { buildEmailVerificationEmail, buildPasswordResetEmail } from './lib/emails'
import {
	hashPassword,
	isLegacyScryptHash,
	verifyLegacyScryptPassword,
	verifyPassword,
} from './lib/passwordHashing'
import { createResendMagicLinkProvider, createResendOTPProvider } from './ResendOTP'

function normalizeEmail(value: unknown) {
	if (typeof value !== 'string') throw new ConvexError('Email is required')
	const email = value.trim().toLowerCase()
	if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ConvexError('Invalid email address')
	return email
}

const emailVerificationProvider = createResendOTPProvider({
	id: 'resend-email-verification',
	buildEmail: buildEmailVerificationEmail,
})

const passwordResetProvider = createResendOTPProvider({
	id: 'resend-password-reset',
	buildEmail: buildPasswordResetEmail,
})

const passwordProvider = Password<DataModel>({
			verify: emailVerificationProvider,
			reset: passwordResetProvider,
			profile(params) {
				return {
					email: normalizeEmail(params.email),
				}
			},
			validatePasswordRequirements(password) {
				if (password.length < 8) {
					throw new ConvexError('Password must be at least 8 characters')
				}
			},
			// Convex Auth hashes/verifies inside a mutation (1s limit); the default
			// pure-JS Scrypt times out there, so use native PBKDF2 instead.
			crypto: {
				hashSecret: hashPassword,
				verifySecret: verifyPassword,
			},
		})

/**
 * Accounts created before the PBKDF2 switch still store a Scrypt hash. Verify
 * those here in the action (no 1s limit) and re-hash with PBKDF2 before handing
 * over to the regular sign-in flow, which then verifies quickly in the mutation.
 */
type PasswordAuthorize = NonNullable<typeof passwordProvider.authorize>
// `Password()` returns a stub `authorize`; Convex Auth merges the real config
// from the internal `options` field over it, so the wrapper must live there.
const passwordOptions = (passwordProvider as unknown as { options: { authorize: PasswordAuthorize } }).options
const passwordAuthorize = passwordOptions.authorize
passwordOptions.authorize = async (params, ctx) => {
	if (params.flow === 'signIn' && typeof params.password === 'string') {
		await migrateLegacyPasswordHash(ctx, normalizeEmail(params.email), params.password)
	}
	return await passwordAuthorize(params, ctx)
}

async function migrateLegacyPasswordHash(
	ctx: Parameters<PasswordAuthorize>[1],
	email: string,
	password: string,
) {
	let storedHash: string | undefined
	try {
		const { account } = await retrieveAccount(ctx, { provider: 'password', account: { id: email } })
		storedHash = typeof account.secret === 'string' ? account.secret : undefined
	} catch {
		// Unknown account: let the regular flow produce its usual error.
		return
	}
	if (!storedHash || !isLegacyScryptHash(storedHash)) return
	if (!(await verifyLegacyScryptPassword(password, storedHash))) {
		throw new Error('InvalidSecret')
	}
	await modifyAccountCredentials(ctx, {
		provider: 'password',
		account: { id: email, secret: password },
	})
}

export const { auth, signIn, signOut, store, isAuthenticated } = convexAuth({
	providers: [
		passwordProvider,
		createResendMagicLinkProvider({
			id: 'resend',
		}),
	],
})
