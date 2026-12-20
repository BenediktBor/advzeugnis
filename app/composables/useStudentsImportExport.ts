import { AzStudentsExportPayloadSchema } from '~/schemas/student'
import { useStudentsStore } from '~/stores/students'
import {
	downloadJsonFile,
	readJsonFile,
} from '~/utils/templateFileTransfer'

export function useStudentsImportExport() {
	const studentsStore = useStudentsStore()
	const toast = useToast()
	const importDialog = useConfirmDialog()
	const importFileInput = ref<HTMLInputElement | null>(null)

	async function onExportStudents() {
		try {
			if (typeof window === 'undefined') return
			const payload = studentsStore.exportAllStudents()
			downloadJsonFile(payload, 'advanced-zeugnis-schueler.azstudents')
			toast.add({ title: 'Schülerdaten exportiert' })
		} catch (err) {
			console.error('[students] export failed:', err)
			toast.add({ title: 'Schülerdaten exportieren fehlgeschlagen', color: 'error' })
		}
	}

	function onClickImportStudents() {
		importFileInput.value?.click()
	}

	async function onImportStudentsFileChange(event: Event) {
		const input = event.target as HTMLInputElement | null
		const file = input?.files?.[0]
		if (!file) return
		if (input) input.value = ''

		try {
			const parsed = await readJsonFile(file, AzStudentsExportPayloadSchema)
			if (!parsed.ok) {
				toast.add({
					title: parsed.reason === 'invalid-json'
						? 'Import fehlgeschlagen'
						: 'Import fehlgeschlagen: Ungültiges Dateiformat',
					color: 'error',
				})
				return
			}

			const count = parsed.data.students.length
			importDialog.show({
				title: 'Schülerdaten importieren?',
				description:
					`Der Import ersetzt alle lokal gespeicherten Schülerdaten durch ${count} Datensatz/Datensätze aus der Datei. Dieser Vorgang kann nicht rückgängig gemacht werden.`,
				onConfirm: () => {
					studentsStore.replaceAllStudents(parsed.data.students)
					toast.add({ title: `${count} Schülerdatensatz/Datensätze importiert` })
				},
			})
		} catch (err) {
			console.error('[students] import failed:', err)
			toast.add({ title: 'Schülerdaten importieren fehlgeschlagen', color: 'error' })
		}
	}

	return {
		importDialog,
		importFileInput,
		onExportStudents,
		onClickImportStudents,
		onImportStudentsFileChange,
	}
}
