import type { SchoolRole } from './auth'

export type TemplateSubjectData = {
	label: string
	hidden?: boolean
	categories: Array<{
		grades: Array<{
			variants: unknown[]
		}>
	}>
}

export type TemplateSetData = {
	id: string
	label: string
	hidden?: boolean
	subjects: TemplateSubjectData[]
	_schemaVersion?: number
}

export function canSeeHiddenTemplates(role: SchoolRole): boolean {
	return role === 'owner' || role === 'admin' || role === 'templateManager'
}

export function getVisibleSubjects(
	data: TemplateSetData,
	role: SchoolRole,
): TemplateSubjectData[] {
	if (canSeeHiddenTemplates(role)) return data.subjects
	return data.subjects.filter((subject) => !subject.hidden)
}

export function filterTemplateSetForRole(
	data: TemplateSetData,
	role: SchoolRole,
): TemplateSetData | null {
	if (!canSeeHiddenTemplates(role) && data.hidden) return null
	const subjects = getVisibleSubjects(data, role)
	return { ...data, subjects }
}

export function summarizeVisibleSubjects(
	data: TemplateSetData,
	role: SchoolRole,
) {
	const subjects = getVisibleSubjects(data, role)
	const subjectLabels = subjects.map((subject) => subject.label)
	const categoryCount = subjects.reduce(
		(total, subject) => total + subject.categories.length,
		0,
	)
	const gradeCount = subjects.reduce(
		(total, subject) =>
			total +
			subject.categories.reduce(
				(categoryTotal, category) => categoryTotal + category.grades.length,
				0,
			),
		0,
	)
	const variantCount = subjects.reduce(
		(total, subject) =>
			total +
			subject.categories.reduce(
				(categoryTotal, category) =>
					categoryTotal +
					category.grades.reduce(
						(gradeTotal, grade) => gradeTotal + grade.variants.length,
						0,
					),
				0,
			),
		0,
	)

	return {
		subjects: subjectLabels,
		subjectPreview: subjectLabels.slice(0, 4),
		remainingSubjectCount: Math.max(0, subjectLabels.length - 4),
		subjectCount: subjectLabels.length,
		categoryCount,
		gradeCount,
		variantCount,
	}
}

export type TemplateSubjectSummary = {
	label: string
	hidden: boolean
	categoryCount: number
	gradeCount: number
	variantCount: number
}

export function buildTemplateSubjectSummaries(
	data: TemplateSetData,
): TemplateSubjectSummary[] {
	return data.subjects.map((subject) => {
		const categoryCount = subject.categories.length
		const gradeCount = subject.categories.reduce(
			(total, category) => total + category.grades.length,
			0,
		)
		const variantCount = subject.categories.reduce(
			(total, category) =>
				total +
				category.grades.reduce(
					(gradeTotal, grade) => gradeTotal + grade.variants.length,
					0,
				),
			0,
		)
		return {
			label: subject.label,
			hidden: Boolean(subject.hidden),
			categoryCount,
			gradeCount,
			variantCount,
		}
	})
}

export function summarizeFromSubjectSummaries(
	subjects: TemplateSubjectSummary[],
	role: SchoolRole,
	setHidden: boolean,
) {
	if (!canSeeHiddenTemplates(role) && setHidden) {
		return null
	}
	const visible = canSeeHiddenTemplates(role)
		? subjects
		: subjects.filter((subject) => !subject.hidden)
	const subjectLabels = visible.map((subject) => subject.label)
	return {
		subjects: subjectLabels,
		subjectPreview: subjectLabels.slice(0, 4),
		remainingSubjectCount: Math.max(0, subjectLabels.length - 4),
		subjectCount: subjectLabels.length,
		categoryCount: visible.reduce((total, subject) => total + subject.categoryCount, 0),
		gradeCount: visible.reduce((total, subject) => total + subject.gradeCount, 0),
		variantCount: visible.reduce((total, subject) => total + subject.variantCount, 0),
	}
}
