import { describe, expect, it } from 'vitest'
import { AzStudentsExportPayloadSchema } from '../app/schemas/student'

describe('AzStudentsExportPayloadSchema', () => {
	it('accepts a valid export payload', () => {
		const parsed = AzStudentsExportPayloadSchema.safeParse({
			schemaVersion: 1,
			exportedAt: Date.now(),
			students: [
				{
					id: 'student-1',
					name: 'Ada',
					surname: 'Lovelace',
					gender: 'female',
					templateSetId: 'set-1',
					reportSelection: { categories: {} },
				},
			],
		})
		expect(parsed.success).toBe(true)
	})

	it('rejects unknown schema versions', () => {
		const parsed = AzStudentsExportPayloadSchema.safeParse({
			schemaVersion: 2,
			exportedAt: Date.now(),
			students: [],
		})
		expect(parsed.success).toBe(false)
	})
})
