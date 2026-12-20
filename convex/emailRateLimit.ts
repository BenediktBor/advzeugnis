import { ConvexError, v } from 'convex/values'
import { internalMutation } from './_generated/server'
import { consumeEmailSendWindow } from './lib/emailRateLimit'

export const consumeSendSlot = internalMutation({
	args: {
		key: v.string(),
		limit: v.number(),
		windowMs: v.number(),
	},
	handler: async (ctx, args) => {
		const now = Date.now()
		const existing = await ctx.db
			.query('emailSendRateLimits')
			.withIndex('by_key', (q) => q.eq('key', args.key))
			.unique()

		const result = consumeEmailSendWindow(
			existing
				? { windowStartedAt: existing.windowStartedAt, count: existing.count }
				: null,
			now,
			args.limit,
			args.windowMs,
		)

		if (existing) {
			await ctx.db.patch(existing._id, result.next)
		} else {
			await ctx.db.insert('emailSendRateLimits', {
				key: args.key,
				windowStartedAt: result.next.windowStartedAt,
				count: result.next.count,
			})
		}

		if (!result.allowed) {
			throw new ConvexError('Too many emails sent. Please try again later.')
		}
	},
})
