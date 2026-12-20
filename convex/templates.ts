import { ConvexError, v } from 'convex/values'
import { getAuthUserId } from '@convex-dev/auth/server'
import type { Id } from './_generated/dataModel'
import { internalMutation, mutation, query, type MutationCtx } from './_generated/server'
import { getActiveMembershipForUser, requireTemplateManagerOrAdmin, requireUser } from './lib/auth'
import { templateDataValidator } from './schema'
import {
	validateTemplateId,
	validateTemplateInput,
	validateTemplateSetLimit,
} from './lib/templateValidation'
import { migrateLegacyTemplateData } from './lib/templateMigration'
import {
	buildTemplateSubjectSummaries,
	canSeeHiddenTemplates,
	filterTemplateSetForRole,
	summarizeFromSubjectSummaries,
	type TemplateSetData,
} from './lib/templateVisibility'

async function getCurrentMembership(ctx: Parameters<typeof requireUser>[0]) {
	const userId = await getAuthUserId(ctx)
	if (!userId) return null
	return await getActiveMembershipForUser(ctx, userId)
}

async function upsertTemplateSummary(
	ctx: Pick<MutationCtx, 'db'>,
	args: {
		schoolId: Id<'schools'>
		templateId: string
		label: string
		data: TemplateSetData
		sortOrder: number
		updatedBy: Id<'users'>
		updatedAt: number
	},
) {
	const subjects = buildTemplateSubjectSummaries(args.data)
	const existing = await ctx.db
		.query('templateSetSummaries')
		.withIndex('by_school_template', (q) =>
			q.eq('schoolId', args.schoolId).eq('templateId', args.templateId),
		)
		.unique()

	const payload = {
		schoolId: args.schoolId,
		templateId: args.templateId,
		label: args.label,
		hidden: Boolean(args.data.hidden),
		sortOrder: args.sortOrder,
		updatedBy: args.updatedBy,
		updatedAt: args.updatedAt,
		subjects,
	}

	if (existing) {
		await ctx.db.patch(existing._id, payload)
		return
	}
	await ctx.db.insert('templateSetSummaries', payload)
}

async function deleteTemplateSummary(
	ctx: Pick<MutationCtx, 'db'>,
	schoolId: Id<'schools'>,
	templateId: string,
) {
	const existing = await ctx.db
		.query('templateSetSummaries')
		.withIndex('by_school_template', (q) => q.eq('schoolId', schoolId).eq('templateId', templateId))
		.unique()
	if (existing) await ctx.db.delete(existing._id)
}

export const listSummary = query({
	args: {},
	handler: async (ctx) => {
		const membership = await getCurrentMembership(ctx)
		if (!membership) return []

		const rows = await ctx.db
			.query('templateSetSummaries')
			.withIndex('by_school', (q) => q.eq('schoolId', membership.schoolId))
			.collect()

		const role = membership.role
		return rows
			.sort((a, b) => a.sortOrder - b.sortOrder || a.label.localeCompare(b.label, 'de', { sensitivity: 'base' }))
			.flatMap((row) => {
				const summary = summarizeFromSubjectSummaries(row.subjects, role, row.hidden)
				if (!summary) return []
				return [{
					id: row.templateId,
					label: row.label,
					sortOrder: row.sortOrder,
					updatedAt: row.updatedAt,
					updatedBy: row.updatedBy,
					...(canSeeHiddenTemplates(role) ? { hidden: row.hidden } : {}),
					...summary,
				}]
			})
	},
})

export const get = query({
	args: { templateId: v.string() },
	handler: async (ctx, args) => {
		const membership = await getCurrentMembership(ctx)
		if (!membership) return null
		validateTemplateId(args.templateId)
		const row = await ctx.db
			.query('templateSets')
			.withIndex('by_school_template', (q) => q.eq('schoolId', membership.schoolId).eq('templateId', args.templateId))
			.unique()
		if (!row) return null
		const filteredData = filterTemplateSetForRole(row.data as TemplateSetData, membership.role)
		if (!filteredData) return null
		return {
			id: row.templateId,
			label: row.label,
			data: filteredData,
			sortOrder: row.sortOrder,
			updatedAt: row.updatedAt,
			updatedBy: row.updatedBy,
		}
	},
})

function assertNoTemplateConflict(
	existing: { updatedAt: number },
	expectedUpdatedAt: number | undefined,
	force: boolean | undefined,
) {
	if (
		!force &&
		expectedUpdatedAt !== undefined &&
		existing.updatedAt !== expectedUpdatedAt
	) {
		throw new ConvexError('TEMPLATE_CONFLICT')
	}
}

export const upsert = mutation({
	args: {
		templateId: v.string(),
		label: v.string(),
		data: templateDataValidator,
		sortOrder: v.optional(v.number()),
		expectedUpdatedAt: v.optional(v.number()),
		force: v.optional(v.boolean()),
	},
	handler: async (ctx, args) => {
		const { userId, membership } = await requireTemplateManagerOrAdmin(ctx)
		validateTemplateInput(args)
		const existing = await ctx.db
			.query('templateSets')
			.withIndex('by_school_template', (q) => q.eq('schoolId', membership.schoolId).eq('templateId', args.templateId))
			.unique()

		const now = Date.now()
		const sortOrder = existing
			? (args.sortOrder ?? existing.sortOrder)
			: (args.sortOrder ?? (
				await ctx.db
					.query('templateSets')
					.withIndex('by_school', (q) => q.eq('schoolId', membership.schoolId))
					.collect()
			).length)

		if (existing) {
			assertNoTemplateConflict(existing, args.expectedUpdatedAt, args.force)
			await ctx.db.patch(existing._id, {
				label: args.label,
				data: args.data,
				sortOrder,
				updatedBy: userId,
				updatedAt: now,
			})
		} else {
			const current = await ctx.db
				.query('templateSets')
				.withIndex('by_school', (q) => q.eq('schoolId', membership.schoolId))
				.collect()
			validateTemplateSetLimit(current.length + 1)
			await ctx.db.insert('templateSets', {
				schoolId: membership.schoolId,
				templateId: args.templateId,
				label: args.label,
				data: args.data,
				sortOrder,
				updatedBy: userId,
				updatedAt: now,
			})
		}

		await upsertTemplateSummary(ctx, {
			schoolId: membership.schoolId,
			templateId: args.templateId,
			label: args.label,
			data: args.data as TemplateSetData,
			sortOrder,
			updatedBy: userId,
			updatedAt: now,
		})

		return {
			templateId: args.templateId,
			updatedAt: now,
			updatedBy: userId,
		}
	},
})

export const upsertMany = mutation({
	args: {
		sets: v.array(v.object({
			templateId: v.string(),
			label: v.string(),
			data: templateDataValidator,
			sortOrder: v.number(),
			expectedUpdatedAt: v.optional(v.number()),
		})),
		force: v.optional(v.boolean()),
	},
	handler: async (ctx, args) => {
		const { userId, membership } = await requireTemplateManagerOrAdmin(ctx)
		const now = Date.now()
		const templateIds = new Set<string>()
		for (const set of args.sets) {
			validateTemplateInput(set)
			if (templateIds.has(set.templateId)) throw new ConvexError('Duplicate templateId in bulk upsert')
			templateIds.add(set.templateId)
		}
		const current = await ctx.db
			.query('templateSets')
			.withIndex('by_school', (q) => q.eq('schoolId', membership.schoolId))
			.collect()
		const existingByTemplateId = new Map(current.map((row) => [row.templateId, row]))
		const newSetCount = args.sets.filter((set) => !existingByTemplateId.has(set.templateId)).length
		validateTemplateSetLimit(current.length + newSetCount)

		for (const set of args.sets) {
			const existing = existingByTemplateId.get(set.templateId)
			if (existing) {
				assertNoTemplateConflict(existing, set.expectedUpdatedAt, args.force)
				await ctx.db.patch(existing._id, {
					label: set.label,
					data: set.data,
					sortOrder: set.sortOrder,
					updatedBy: userId,
					updatedAt: now,
				})
			} else {
				await ctx.db.insert('templateSets', {
					schoolId: membership.schoolId,
					templateId: set.templateId,
					label: set.label,
					data: set.data,
					sortOrder: set.sortOrder,
					updatedBy: userId,
					updatedAt: now,
				})
			}
			await upsertTemplateSummary(ctx, {
				schoolId: membership.schoolId,
				templateId: set.templateId,
				label: set.label,
				data: set.data as TemplateSetData,
				sortOrder: set.sortOrder,
				updatedBy: userId,
				updatedAt: now,
			})
		}
		return args.sets.length
	},
})

export const repairLegacyData = mutation({
	args: {},
	handler: async (ctx) => {
		const { userId, membership } = await requireTemplateManagerOrAdmin(ctx)
		const rows = await ctx.db
			.query('templateSets')
			.withIndex('by_school', (q) => q.eq('schoolId', membership.schoolId))
			.collect()
		const usedTemplateIds = new Set<string>()
		let repaired = 0
		const now = Date.now()

		for (const row of rows) {
			let data = migrateLegacyTemplateData(row.data, row.templateId, row.label)
			if (!data) continue
			if (usedTemplateIds.has(data.id)) {
				data = { ...data, id: crypto.randomUUID() }
			}
			usedTemplateIds.add(data.id)
			validateTemplateInput({ templateId: data.id, label: data.label, data })

			const dataChanged = !(
				row.templateId === data.id &&
				row.label === data.label &&
				JSON.stringify(row.data) === JSON.stringify(data)
			)

			if (dataChanged) {
				await ctx.db.patch(row._id, {
					templateId: data.id,
					label: data.label,
					data,
					updatedBy: userId,
					updatedAt: now,
				})
				if (row.templateId !== data.id) {
					await deleteTemplateSummary(ctx, membership.schoolId, row.templateId)
				}
				repaired += 1
			}

			await upsertTemplateSummary(ctx, {
				schoolId: membership.schoolId,
				templateId: data.id,
				label: data.label,
				data: data as TemplateSetData,
				sortOrder: row.sortOrder,
				updatedBy: dataChanged ? userId : row.updatedBy,
				updatedAt: dataChanged ? now : row.updatedAt,
			})
		}
		return repaired
	},
})

/** Backfill lightweight summaries without rewriting template payloads. */
export const ensureSummaries = mutation({
	args: {},
	handler: async (ctx) => {
		const { userId } = await requireUser(ctx)
		const membership = await getActiveMembershipForUser(ctx, userId)
		if (!membership) return 0

		const rows = await ctx.db
			.query('templateSets')
			.withIndex('by_school', (q) => q.eq('schoolId', membership.schoolId))
			.collect()

		let written = 0
		for (const row of rows) {
			await upsertTemplateSummary(ctx, {
				schoolId: membership.schoolId,
				templateId: row.templateId,
				label: row.label,
				data: row.data as TemplateSetData,
				sortOrder: row.sortOrder,
				updatedBy: row.updatedBy,
				updatedAt: row.updatedAt,
			})
			written += 1
		}
		return written
	},
})

/** One-off/ops: backfill summaries for every school (`npx convex run templates:backfillAllSummaries`). */
export const backfillAllSummaries = internalMutation({
	args: {},
	handler: async (ctx) => {
		const rows = await ctx.db.query('templateSets').collect()
		for (const row of rows) {
			await upsertTemplateSummary(ctx, {
				schoolId: row.schoolId,
				templateId: row.templateId,
				label: row.label,
				data: row.data as TemplateSetData,
				sortOrder: row.sortOrder,
				updatedBy: row.updatedBy,
				updatedAt: row.updatedAt,
			})
		}
		return rows.length
	},
})

export const remove = mutation({
	args: { templateId: v.string() },
	handler: async (ctx, args) => {
		const { membership } = await requireTemplateManagerOrAdmin(ctx)
		validateTemplateId(args.templateId)
		const existing = await ctx.db
			.query('templateSets')
			.withIndex('by_school_template', (q) => q.eq('schoolId', membership.schoolId).eq('templateId', args.templateId))
			.unique()
		if (!existing) throw new ConvexError('Template set not found')
		await ctx.db.delete(existing._id)
		await deleteTemplateSummary(ctx, membership.schoolId, args.templateId)
	},
})

export const reorder = mutation({
	args: { orderedIds: v.array(v.string()) },
	handler: async (ctx, args) => {
		const { membership } = await requireTemplateManagerOrAdmin(ctx)
		const seen = new Set<string>()
		for (const templateId of args.orderedIds) {
			validateTemplateId(templateId)
			if (seen.has(templateId)) throw new ConvexError('Duplicate templateId in reorder')
			seen.add(templateId)
		}
		const rows = await ctx.db
			.query('templateSets')
			.withIndex('by_school', (q) => q.eq('schoolId', membership.schoolId))
			.collect()
		const byTemplateId = new Map(rows.map((row) => [row.templateId, row]))
		const summaryRows = await ctx.db
			.query('templateSetSummaries')
			.withIndex('by_school', (q) => q.eq('schoolId', membership.schoolId))
			.collect()
		const summaryByTemplateId = new Map(summaryRows.map((row) => [row.templateId, row]))

		for (const [index, templateId] of args.orderedIds.entries()) {
			const row = byTemplateId.get(templateId)
			if (!row) throw new ConvexError('Template set not found')
			await ctx.db.patch(row._id, { sortOrder: index })
			const summary = summaryByTemplateId.get(templateId)
			if (summary) await ctx.db.patch(summary._id, { sortOrder: index })
		}
	},
})
