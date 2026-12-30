<script setup lang="ts">
import { ref, shallowRef, computed, watch, nextTick, onUnmounted } from 'vue'
import type { ImportBlock, ImportResult, ImportWorkout, PlanType } from '@/types/import'
import { PLAN_TYPE_LABELS, PLAN_TYPE_DESCRIPTIONS } from '@/types/import'
import { useRouter } from 'vue-router'
import {
  getAiAllowance, getAiImports, getTranscript, saveImportedProgram, saveImportedWorkout, startAiImport,
  type AiAllowance, type AiImport,
} from '@/services/aiImport'
import { detectAbbreviationsFromCorrections, batchSaveAbbreviations, getAbbreviationMap } from '@/services/coachAbbreviations'
import { supabase } from '@/lib/supabase'
import { useAuthStore } from '@/stores/auth'
import { AI_CONFIG } from '@/config/ai'
import ImportQuestions from '@/components/planner/ImportQuestions.vue'
import SheetColumnMatcher from '@/components/planner/SheetColumnMatcher.vue'
import { isSheetFile, readSheets, type Sheet } from '@/services/sheetImport/readSheets'
import { findQuestions, sheetsToText, toSheet, type Transcript } from '@/services/sheetImport/transcript'
import { issueText, type ImportIssue } from '@/services/sheetImport/buildProgram'
import { prescriptionText } from '@/utils/prescription'

const router = useRouter()
const authStore = useAuthStore()

const files = ref<File[]>([])
const file = computed<File | undefined>(() => files.value[0])
const isStarting = ref(false)
const isSaving = ref(false)
const importResult = ref<ImportResult | null>(null)
const error = ref<string | null>(null)

const importStep = ref<'upload' | 'reading' | 'questions' | 'match_columns' | 'review'>('upload')
watch(importStep, async () => {
  await nextTick()
  window.scrollTo({ top: 0 })
})

// Spreadsheets are read by code: match columns → review → save. No AI call.
const sheets = shallowRef<Sheet[]>([])
const glossary = ref<Record<string, string>>({})
const sheetIssues = ref<ImportIssue[]>([])
const isSheet = computed(() => !!file.value && isSheetFile(file.value.name))
const showAllWeeks = ref(false)
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const workoutSummary = (w: ImportWorkout) => {
  const n = (w.exercises ?? []).filter(e => !e.is_section_header).length
  return [WEEKDAYS[w.dayOfWeek - 1], `${n} exercise${n === 1 ? '' : 's'}`].filter(Boolean).join(', ')
}

// PDFs, photos and irregular sheets are copied into rows by AI on the server, then follow the same
// steps as a spreadsheet: answer what was unclear → match columns → review → save.
const transcript = shallowRef<Transcript | null>(null)
const questions = computed(() => (transcript.value ? findQuestions(transcript.value) : []))
const programName = ref('')
const allowance = ref<AiAllowance | null>(null)
const aiLeft = computed(() => (allowance.value ? Math.max(0, allowance.value.limit - allowance.value.used) : null))
const aiImports = ref<AiImport[]>([])
/** The import this page is waiting for */
const waitingFor = ref<string | null>(null)

// Exercise review & abbreviation learning
const expandedWorkouts = ref<Set<string>>(new Set())
const originalExerciseNames = ref<Map<string, string>>(new Map()) // key: "blockIdx-weekIdx-workoutIdx-exerciseIdx" → original name

// Bulk exercise name review
interface UniqueExerciseEntry {
  rawName: string         // exercise name/abbreviation as coach wrote it (e.g. "PP", "HS", "BB RDL")
  aiName: string          // AI's human-readable interpretation (e.g. "Push Press", "High Start")
  coachOverride: string   // coach's manual correction (empty = accept AI)
  useRawName: boolean     // "keep original" — use coach's abbreviation in plan instead of AI name
  count: number           // how many times this exercise appears across the plan
  isFlagged: boolean      // heuristic thinks rawName is abbreviated/shorthand
}

const showAllExerciseNames = ref(false)
const showFormatTips = ref(false)
// Reactive map: rawName → { coachOverride, useRawName }
const bulkOverrides = ref<Map<string, { coachOverride: string; useRawName: boolean }>>(new Map())

function isLikelyAbbreviation(name: string): boolean {
  const trimmed = name.trim()
  if (!trimmed) return false
  // All uppercase and short (e.g. "PP", "BS", "RDL", "BB RDL")
  if (trimmed === trimmed.toUpperCase() && trimmed.replace(/\s+/g, '').length <= 8 && /[A-Z]/.test(trimmed)) return true
  // Single word 3 chars or less (e.g. "SL", "DB")
  if (!/\s/.test(trimmed) && trimmed.length <= 3 && /^[A-Za-z]+$/.test(trimmed)) return true
  // Contains "/" separator common in shorthand (e.g. "DB B/O Row")
  if (/\//.test(trimmed) && trimmed.length <= 20) return true
  // Matches "A1", "B2" style circuit markers
  if (/^[A-Z]\d+$/i.test(trimmed)) return true
  // No vowels and has at least 2 consonants (e.g. "RFSS", "SLR")
  const letters = trimmed.replace(/[^a-zA-Z]/g, '')
  if (letters.length >= 2 && !/[aeiouAEIOU]/.test(letters)) return true
  return false
}

/** Resolve what the display name should be for a given entry */
function resolvedName(entry: UniqueExerciseEntry): string {
  const override = bulkOverrides.value.get(entry.rawName)
  // Always return the full exercise name — never the raw abbreviation.
  // "Keep" now means "preserve shorthand as coach alias", not "use it as display name".
  // Athletes always see the full name; coach views show raw_name when present.
  if (override?.coachOverride?.trim()) return override.coachOverride.trim()
  return entry.aiName
}

const uniqueExerciseEntries = computed<UniqueExerciseEntry[]>(() => {
  if (!importResult.value) return []
  const blocks = previewBlocks.value

  // Group by raw_name (or name if raw_name not available from older imports)
  const entryMap = new Map<string, { rawName: string; aiName: string; count: number }>()
  for (let bi = 0; bi < blocks.length; bi++) {
    for (let wi = 0; wi < (blocks[bi].weeks ?? []).length; wi++) {
      const week = blocks[bi].weeks[wi]
      for (let woi = 0; woi < (week.workouts ?? []).length; woi++) {
        const workout = week.workouts[woi]
        for (let ei = 0; ei < (workout.exercises ?? []).length; ei++) {
          const ex = workout.exercises[ei]
          if (!ex || ex.is_section_header) continue
          const rawName = ex.raw_name || ex.name
          const aiName = ex.name
          const existing = entryMap.get(rawName)
          if (existing) {
            existing.count++
          } else {
            entryMap.set(rawName, { rawName, aiName, count: 1 })
          }
        }
      }
    }
  }

  const entries: UniqueExerciseEntry[] = []
  for (const [, { rawName, aiName, count }] of entryMap) {
    const override = bulkOverrides.value.get(rawName)
    entries.push({
      rawName,
      aiName,
      coachOverride: override?.coachOverride ?? '',
      useRawName: override?.useRawName ?? false,
      count,
      isFlagged: isLikelyAbbreviation(rawName),
    })
  }

  // Sort: flagged first, then by count descending
  entries.sort((a, b) => {
    if (a.isFlagged !== b.isFlagged) return a.isFlagged ? -1 : 1
    return b.count - a.count
  })

  return entries
})

const flaggedEntries = computed(() => uniqueExerciseEntries.value.filter(e => e.isFlagged))
const unflaggedEntries = computed(() => uniqueExerciseEntries.value.filter(e => !e.isFlagged))
const bulkCorrectionCount = computed(() => {
  let count = 0
  for (const entry of uniqueExerciseEntries.value) {
    const override = bulkOverrides.value.get(entry.rawName)
    if (override?.coachOverride?.trim() || override?.useRawName) count++
  }
  return count
})

/** Set the coach override text for a raw_name and apply to all matching exercises */
function setCoachOverride(rawName: string, text: string) {
  const existing = bulkOverrides.value.get(rawName) ?? { coachOverride: '', useRawName: false }
  existing.coachOverride = text
  bulkOverrides.value = new Map(bulkOverrides.value.set(rawName, existing))
  applyBulkToExercises(rawName)
}

/** Toggle "keep original" for a raw_name and apply to all matching exercises */
function toggleUseRawName(rawName: string) {
  const existing = bulkOverrides.value.get(rawName) ?? { coachOverride: '', useRawName: false }
  existing.useRawName = !existing.useRawName
  bulkOverrides.value = new Map(bulkOverrides.value.set(rawName, existing))
  applyBulkToExercises(rawName)
}

/** Apply the resolved display name to all exercises matching this raw_name */
function applyBulkToExercises(rawName: string) {
  if (!importResult.value) return
  const blocks = previewBlocks.value
  // Find the entry to get resolved name
  const entry = uniqueExerciseEntries.value.find(e => e.rawName === rawName)
  if (!entry) return
  const displayName = resolvedName(entry)

  for (let bi = 0; bi < blocks.length; bi++) {
    for (let wi = 0; wi < (blocks[bi].weeks ?? []).length; wi++) {
      const week = blocks[bi].weeks[wi]
      for (let woi = 0; woi < (week.workouts ?? []).length; woi++) {
        const workout = week.workouts[woi]
        for (let ei = 0; ei < (workout.exercises ?? []).length; ei++) {
          const ex = workout.exercises[ei]
          const exRawName = ex.raw_name || ex.name
          if (exRawName === rawName) {
            ex.name = displayName
          }
        }
      }
    }
  }
}

// Plan type selector
const selectedPlanType = ref<PlanType>('block_plan')
const planTypeOverridden = ref(false) // true when coach manually picks a type

// Per-session library flags: "blockIdx-weekIdx-workoutIdx" keys
const libraryFlags = ref<Set<string>>(new Set())

const selectPlanType = (type: PlanType) => {
  selectedPlanType.value = type
  planTypeOverridden.value = true

  // Reset library defaults when type changes
  applyDefaultLibraryFlags()
}

// Set default library flags based on plan type
const applyDefaultLibraryFlags = () => {
  const flags = new Set<string>()
  if (!importResult.value) {
    libraryFlags.value = flags
    return
  }
  const blocks = previewBlocks.value
  // single_session: default ON (only 1 session, user likely wants it in library)
  // others: default OFF
  if (selectedPlanType.value === 'single_session') {
    for (let bi = 0; bi < blocks.length; bi++) {
      for (let wi = 0; wi < (blocks[bi].weeks ?? []).length; wi++) {
        for (let woi = 0; woi < (blocks[bi].weeks[wi].workouts ?? []).length; woi++) {
          flags.add(`${bi}-${wi}-${woi}`)
        }
      }
    }
  }
  libraryFlags.value = flags
}

const toggleLibraryFlag = (key: string) => {
  const flags = new Set(libraryFlags.value)
  if (flags.has(key)) flags.delete(key)
  else flags.add(key)
  libraryFlags.value = flags
}

const libraryFlagCount = computed(() => libraryFlags.value.size)

// Toggle a workout's exercise list expanded/collapsed
const toggleWorkout = (key: string) => {
  const s = new Set(expandedWorkouts.value)
  if (s.has(key)) s.delete(key)
  else s.add(key)
  expandedWorkouts.value = s
}

// Count how many exercise names were edited
const editCount = computed(() => {
  let count = 0
  for (const [key, original] of originalExerciseNames.value) {
    const [bi, wi, woi, ei] = key.split('-').map(Number)
    const block = previewBlocks.value[bi]
    const week = block?.weeks?.[wi]
    const workout = week?.workouts?.[woi]
    const exercise = workout?.exercises?.[ei]
    if (exercise && exercise.name !== original) count++
  }
  return count
})

// Snapshot all exercise names when importResult changes (for tracking edits)
// Also selects the plan type that fits the file
watch(() => importResult.value, (result) => {
  if (!result) {
    originalExerciseNames.value = new Map()
    expandedWorkouts.value = new Set()
    planTypeOverridden.value = false
    selectedPlanType.value = 'block_plan'
    libraryFlags.value = new Set()
    bulkOverrides.value = new Map()
    showAllExerciseNames.value = false
    return
  }

  if (!planTypeOverridden.value && result.detectedPlanType) selectedPlanType.value = result.detectedPlanType

  const map = new Map<string, string>()
  const blocks = result.blocks
  for (let bi = 0; bi < blocks.length; bi++) {
    for (let wi = 0; wi < (blocks[bi].weeks ?? []).length; wi++) {
      const week = blocks[bi].weeks[wi]
      for (let woi = 0; woi < (week.workouts ?? []).length; woi++) {
        const workout = week.workouts[woi]
        for (let ei = 0; ei < (workout.exercises ?? []).length; ei++) {
          map.set(`${bi}-${wi}-${woi}-${ei}`, workout.exercises[ei].name)
        }
      }
    }
  }
  originalExerciseNames.value = map

  // Apply default library flags after plan type is set
  applyDefaultLibraryFlags()
}, { immediate: true })

// Collect corrections and save as abbreviations (non-blocking, after plan save)
// Glossary learns rawName → interpretation regardless of "keep original" display choice.
// If coach typed an override, that's the interpretation. Otherwise AI's name is confirmed.
const saveCorrectionsAsAbbreviations = async () => {
  const coachId = authStore.user?.id
  if (!coachId) return

  const corrections: Array<{ original: string; corrected: string }> = []

  for (const entry of uniqueExerciseEntries.value) {
    // Only learn when raw and AI differ (abbreviation exists)
    if (entry.rawName === entry.aiName && !entry.coachOverride?.trim()) continue

    // Determine the "correct" full name for the glossary
    const interpretation = entry.coachOverride?.trim() || entry.aiName
    if (interpretation === entry.rawName) continue // nothing to learn

    corrections.push({ original: entry.rawName, corrected: interpretation })
  }

  if (corrections.length === 0) {
    console.log('[SmartImport] No abbreviation patterns to save')
    return
  }

  const detected = detectAbbreviationsFromCorrections(corrections)
  if (detected.length === 0) {
    console.log('[SmartImport] No abbreviation patterns detected from corrections')
    return
  }

  try {
    const saved = await batchSaveAbbreviations(coachId, detected)
    console.log(`[SmartImport] Auto-saved ${saved} abbreviations from corrections`)
  } catch (err) {
    // Non-critical — log but don't block save
    console.warn('[SmartImport] Failed to save abbreviation corrections:', err)
  }
}

// ── AI imports: the list, and waiting for one to finish ──
const POLL_MS = 4000
let pollTimer: ReturnType<typeof setTimeout> | undefined
let left = false

async function refreshAiImports() {
  clearTimeout(pollTimer)
  try {
    ;[aiImports.value, allowance.value] = await Promise.all([getAiImports(), getAiAllowance()])
    const mine = aiImports.value.find(r => r.id === waitingFor.value)
    if (mine?.status === 'done') await openAiImport(mine)
    else if (mine?.status === 'failed') {
      waitingFor.value = null
      importStep.value = 'upload'
      error.value = mine.error
    }
  } catch (err) {
    console.error('[SmartImport] Could not check imports:', err) // offline for a moment: try again below
  }
  if (!left && (waitingFor.value || aiImports.value.some(r => r.status === 'reading'))) pollTimer = setTimeout(refreshAiImports, POLL_MS)
}
refreshAiImports()
onUnmounted(() => { left = true; clearTimeout(pollTimer) })

async function readWithAi(source: Parameters<typeof startAiImport>[0]) {
  if (isStarting.value) return
  isStarting.value = true
  error.value = null
  try {
    waitingFor.value = (await startAiImport(source)).id
    importStep.value = 'reading'
  } catch (err) {
    importStep.value = 'upload'
    error.value = err instanceof Error ? err.message : 'The import could not be started.'
  } finally {
    isStarting.value = false
    refreshAiImports()
  }
}

async function openAiImport(record: AiImport) {
  waitingFor.value = null
  error.value = null
  try {
    const read = await getTranscript(record.id)
    await loadGlossary()
    transcript.value = read
    programName.value = read.program_name || record.file_name.replace(/\.[^.]+$/, '')
    if (questions.value.length) importStep.value = 'questions'
    else handleAnswers({})
  } catch (err) {
    importStep.value = 'upload'
    error.value = err instanceof Error ? err.message : 'This import could not be opened.'
  }
}

/** The coach has settled everything unclear: carry on as a spreadsheet */
function handleAnswers(answers: Record<string, string>) {
  sheets.value = [toSheet(transcript.value!, answers)]
  importStep.value = 'match_columns'
}

const fileTypeLabel = computed(() => {
  if (!file.value) return ''
  if (files.value.length > 1) return `${files.value.length} photos`
  if (isSheet.value) return 'Spreadsheet'
  return /\.pdf$/i.test(file.value.name) ? 'PDF' : 'Photo'
})

const previewBlocks = computed<ImportBlock[]>(() => importResult.value?.blocks ?? [])

const totalPreviewWeeks = computed(() =>
  previewBlocks.value.reduce((sum, b) => sum + (b.weeks?.length ?? 0), 0)
)

function chooseFiles(list: FileList | null | undefined) {
  const chosen = [...(list ?? [])]
  if (!chosen.length) return
  error.value = null
  importResult.value = null
  const extension = (f: File) => '.' + f.name.split('.').pop()!.toLowerCase()
  if (!chosen.every(f => AI_CONFIG.import.supportedExtensions.includes(extension(f)))) {
    error.value = 'Choose an Excel, CSV, PDF, JPG or PNG file.'
  } else if (chosen.length > 1 && !chosen.every(f => /\.(jpe?g|png)$/i.test(f.name))) {
    error.value = 'Choose one file at a time. Only photos can be added together.'
  } else if (chosen.length > AI_CONFIG.import.maxPhotos) {
    error.value = `Choose up to ${AI_CONFIG.import.maxPhotos} photos.`
  } else {
    files.value = chosen
  }
}

const handleFileChange = (event: Event) => {
  const input = event.target as HTMLInputElement
  chooseFiles(input.files)
  input.value = '' // so the same file can be chosen again
}

const handleDrop = (event: DragEvent) => {
  event.preventDefault()
  isDragging.value = false
  chooseFiles(event.dataTransfer?.files)
}

const isDragging = ref(false)

async function loadGlossary() {
  glossary.value = authStore.user?.id ? await getAbbreviationMap(authStore.user.id) : {}
}

/** Spreadsheet step 1: read the file and let the coach match its columns */
const openSheet = async (f: File) => {
  error.value = null
  if (f.size > AI_CONFIG.import.maxFileSize) {
    error.value = `This file is over ${AI_CONFIG.import.maxFileSize / 1024 / 1024}MB.`
    return
  }
  try {
    const read = readSheets(await f.arrayBuffer(), f.name)
    if (!read.length) throw new Error('empty')
    await loadGlossary()
    transcript.value = null
    programName.value = f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim()
    sheets.value = read
    importStep.value = 'match_columns'
  } catch (err) {
    console.error('[SheetImport] Could not read file:', err)
    error.value = 'This spreadsheet is empty or could not be opened. If it has a password, remove it and try again.'
  }
}

/** Spreadsheet step 2: columns matched → the same review screen as every other import */
const handleSheetConfirm = (result: ImportResult, issues: ImportIssue[]) => {
  sheetIssues.value = issues
  importResult.value = result
  importStep.value = 'review'
}

const handleImport = () => {
  if (!file.value) return
  return isSheet.value ? openSheet(file.value) : readWithAi({ files: files.value })
}

/** The coach chose AI for a sheet whose layout can't be matched column by column */
const readSheetWithAi = (tabs: Sheet[]) => readWithAi({ fileName: file.value?.name ?? 'Spreadsheet', sheetText: sheetsToText(tabs) })

const handleConfirmImport = async () => {
  if (!importResult.value) return

  isSaving.value = true
  error.value = null
  try {
    // Refresh session before save to prevent token expiry during long review
    await supabase.auth.refreshSession()

    // Override the plan type in the import result with the user's selection
    importResult.value.detectedPlanType = selectedPlanType.value

    // Non-blocking: save exercise name corrections as abbreviations
    // Learns from bulk review card (rawName → interpretation) + any inline edits
    saveCorrectionsAsAbbreviations().catch(() => {})

    if (selectedPlanType.value === 'single_session') {
      // Single session → save directly as a workout (no plan structure)
      const { id: workoutId } = await saveImportedWorkout(importResult.value)
      router.push(`/coach/workouts/${workoutId}/edit`)
    } else {
      // All other plan types → save as plan with blocks/weeks/sessions
      const planId = await saveImportedProgram(
        importResult.value,
        libraryFlags.value.size > 0 ? libraryFlags.value : undefined,
      )
      router.push(`/coach/planner/${planId}`)
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Failed to save program'
    console.error('Save error:', err)
  } finally {
    isSaving.value = false
  }
}

const handleCancel = () => {
  files.value = []
  importResult.value = null
  transcript.value = null
  waitingFor.value = null // an AI read carries on, and stays in the list below
  importStep.value = 'upload'
  sheets.value = []
  sheetIssues.value = []
  showAllWeeks.value = false
  error.value = null
  selectedPlanType.value = 'block_plan'
  planTypeOverridden.value = false
  libraryFlags.value = new Set()
  bulkOverrides.value = new Map()
  showAllExerciseNames.value = false
}

const formatFileSize = (bytes: number) => {
  if (bytes < 1024) return bytes + ' B'
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB'
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB'
}

const formatDate = (dateStr: string) => {
  return new Date(dateStr).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  })
}
</script>

<template>
  <div class="min-h-screen bg-gray-50 pb-20">
    <!-- Header -->
    <div class="bg-white border-b border-gray-200 sticky top-14 z-10">
      <div class="max-w-5xl mx-auto px-4 py-4">
        <div class="flex items-center gap-3">
          <button @click="router.back()" class="text-gray-500 hover:text-gray-700">
            <svg class="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
              <path stroke-linecap="round" stroke-linejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <div>
            <h1 class="text-xl font-bold text-gray-900">Smart Import</h1>
            <p class="text-sm text-gray-500">Bring your training programs into CoachHub</p>
          </div>
        </div>
      </div>
    </div>

    <div class="max-w-5xl mx-auto px-4 md:px-6 py-6 space-y-6">
      <!-- Import Card -->
      <div class="bg-white rounded-xl border border-gray-200 overflow-hidden">
        <!-- Spreadsheet: match columns -->
        <div v-if="importStep === 'match_columns'" class="p-4 sm:p-6">
          <SheetColumnMatcher
            :sheets="sheets"
            :program-name="programName"
            :transcribed="!!transcript"
            :ai-left="aiLeft"
            :ai-busy="isStarting"
            :coach-id="authStore.user?.id ?? ''"
            :glossary="glossary"
            @confirm="handleSheetConfirm"
            @read-with-ai="readSheetWithAi"
            @cancel="handleCancel"
          />
        </div>

        <!-- AI is reading the file -->
        <div v-else-if="importStep === 'reading'" class="p-6 text-center" role="status">
          <svg class="animate-spin h-8 w-8 mx-auto text-summit-500" fill="none" viewBox="0 0 24 24" aria-hidden="true">
            <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
            <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"></path>
          </svg>
          <h2 class="mt-4 text-lg font-bold text-gray-900">Reading your program</h2>
          <p class="mt-1 text-sm text-gray-600 max-w-sm mx-auto">A long program can take a few minutes. You can leave this page: it will be waiting under Recent AI imports.</p>
          <button type="button" class="mt-5 px-6 py-3 border border-gray-300 rounded-xl font-medium hover:bg-gray-50 transition-colors" @click="handleCancel">Import something else</button>
        </div>

        <!-- What the AI couldn't read for certain -->
        <div v-else-if="importStep === 'questions'" class="p-4 sm:p-6">
          <ImportQuestions :questions="questions" @confirm="handleAnswers" @cancel="handleCancel" />
        </div>

        <!-- File Upload (pre-import state) -->
        <div v-else-if="!importResult" class="p-6 space-y-5">
          <!-- Drop Zone -->
          <div
            v-if="!file"
            class="border-2 border-dashed rounded-xl p-8 text-center transition-colors cursor-pointer"
            :class="isDragging ? 'border-summit-500 bg-summit-50' : 'border-gray-300 hover:border-summit-400 hover:bg-gray-50'"
            @dragover.prevent="isDragging = true"
            @dragleave="isDragging = false"
            @drop="handleDrop"
            @click="($refs.fileInput as HTMLInputElement)?.click()"
          >
            <div class="w-16 h-16 mx-auto mb-4 rounded-full bg-summit-100 flex items-center justify-center">
              <svg class="w-8 h-8 text-summit-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                <path stroke-linecap="round" stroke-linejoin="round" d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
              </svg>
            </div>
            <p class="text-lg font-medium text-gray-700 mb-1">Drop your file here or click to browse</p>
            <p class="text-sm text-gray-500 mb-3">
              Excel, CSV, PDF or photos (max {{ AI_CONFIG.import.maxFileSize / 1024 / 1024 }}MB)
            </p>

            <a
              href="/templates/import-template.xlsx"
              download="CoachHub-Import-Template.xlsx"
              class="inline-flex items-center gap-1.5 mb-4 text-sm font-medium text-summit-600 hover:text-summit-700 bg-summit-50 px-4 py-2 rounded-lg hover:bg-summit-100 transition-colors"
              @click.stop
            >Download the template</a>

            <!-- How Smart Import Works (collapsible) -->
            <div class="text-left max-w-md mx-auto">
              <button
                @click.stop="showFormatTips = !showFormatTips"
                class="flex items-center gap-1.5 text-xs font-medium text-summit-600 hover:text-summit-700 mx-auto transition-colors"
              >
                <svg class="w-3.5 h-3.5 transition-transform" :class="showFormatTips ? 'rotate-180' : ''" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M19 9l-7 7-7-7" />
                </svg>
                How Smart Import works
              </button>
              <div v-if="showFormatTips" class="mt-3 text-left text-xs text-gray-600 space-y-3 bg-gray-50 rounded-lg p-4" @click.stop>
                <!-- What imports well -->
                <div>
                  <p class="font-semibold text-gray-700 mb-1.5">What imports well</p>
                  <ul class="list-disc list-inside space-y-1 text-gray-500">
                    <li>Any spreadsheet with <strong>one exercise per row</strong>: you tell us what each column means, and we remember it</li>
                    <li>The CoachHub template, which needs no matching</li>
                    <li>PDFs, photos and unusual spreadsheets, read by AI (up to {{ allowance?.limit ?? 5 }} a month). Add up to {{ AI_CONFIG.import.maxPhotos }} photos of one program together</li>
                    <li>Block plans, season plans, and single session formats</li>
                  </ul>
                </div>

                <!-- Abbreviation & Glossary -->
                <div>
                  <p class="font-semibold text-gray-700 mb-1.5">Abbreviations &amp; Glossary</p>
                  <ul class="list-disc list-inside space-y-1 text-gray-500">
                    <li>Write programs in shorthand, then give the full names after import</li>
                    <li>Check <strong>"Keep"</strong> to preserve your shorthand as a coach alias &mdash; athletes always see the full exercise name</li>
                    <li>Your corrections are saved to a <strong>personal glossary</strong> that improves every future import</li>
                  </ul>
                </div>

                <!-- Actions -->
                <div class="pt-1 flex items-center gap-3 flex-wrap">
<router-link to="/coach/philosophy" class="text-xs text-gray-500 hover:text-summit-600 font-medium transition-colors">
                    Manage glossary &rarr;
                  </router-link>
                </div>
              </div>
            </div>
            <input
              ref="fileInput"
              type="file"
              multiple
              :accept="AI_CONFIG.import.supportedExtensions.join(',')"
              @change="handleFileChange"
              class="hidden"
            />
          </div>

          <!-- File Preview -->
          <div v-if="file" class="border border-gray-200 rounded-xl p-4 bg-gray-50">
            <div class="flex items-center justify-between">
              <div class="flex items-center gap-3">
                <div class="w-12 h-12 bg-summit-100 rounded-lg flex items-center justify-center">
                  <svg class="w-6 h-6 text-summit-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                    <path stroke-linecap="round" stroke-linejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                  </svg>
                </div>
                <div>
                  <p class="font-medium text-gray-900">{{ file.name }}</p>
                  <p class="text-sm text-gray-500">
                    {{ fileTypeLabel }} &middot; {{ formatFileSize(files.reduce((n, f) => n + f.size, 0)) }}
                  </p>
                </div>
              </div>
              <button
                @click="files = []"
                aria-label="Remove file"
                class="p-1 text-gray-400 hover:text-gray-600 rounded-full hover:bg-gray-200"
              >
                <svg class="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
          </div>

          <p v-if="file && !isSheet && aiLeft !== null" class="text-sm text-gray-600">
            {{ aiLeft
              ? `AI reads PDFs and photos. This uses 1 of the ${aiLeft} you have left this month. You check everything before it's saved.`
              : `You've used your ${allowance?.limit} AI imports this month. Spreadsheets and the template still import without a limit.` }}
          </p>

          <!-- Error -->
          <div v-if="error" class="bg-red-50 border border-red-200 rounded-xl p-4">
            <div class="flex items-start gap-3">
              <svg class="w-5 h-5 text-red-500 mt-0.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                <path stroke-linecap="round" stroke-linejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.964-.833-2.732 0L3.732 16.5c-.77.833.192 2.5 1.732 2.5z" />
              </svg>
              <div>
                <p class="font-medium text-red-800">Import failed</p>
                <p class="text-sm text-red-700 mt-1">{{ error }}</p>
              </div>
            </div>
          </div>

          <!-- Actions -->
          <div class="flex gap-3">
            <button
              @click="handleImport"
              :disabled="!file || isStarting || (!isSheet && aiLeft === 0)"
              class="flex-1 bg-summit-600 text-white px-6 py-3 rounded-xl font-medium
                hover:bg-summit-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              {{ isStarting ? 'Uploading…' : isSheet ? 'Match columns' : 'Read program' }}
            </button>
            <button
              v-if="file"
              @click="handleCancel"
              :disabled="isStarting"
              class="px-6 py-3 border border-gray-300 rounded-xl font-medium
                hover:bg-gray-50 disabled:opacity-50 transition-colors"
            >
              Cancel
            </button>
          </div>
        </div>

        <!-- Import Preview -->
        <div v-else class="p-6">
        <div class="md:grid md:grid-cols-[1fr_340px] md:gap-6">
          <!-- Left: Preview Content -->
          <div class="space-y-5">
          <!-- Success Header -->
          <div class="flex items-center gap-3 pb-5 border-b border-gray-200">
            <div class="w-12 h-12 bg-emerald-100 rounded-full flex items-center justify-center">
              <svg class="w-6 h-6 text-emerald-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                <path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7" />
              </svg>
            </div>
            <div>
              <h2 class="text-lg font-bold text-gray-900">Review your program</h2>
              <p class="text-sm text-gray-600">Nothing is saved until you confirm</p>
            </div>
          </div>

          <!-- Program Summary -->
          <div class="grid grid-cols-2 gap-3">
            <div class="bg-gray-50 rounded-lg p-3">
              <p class="text-xs text-gray-500 mb-1">Program Name</p>
              <p class="font-semibold text-gray-900 text-sm">{{ importResult.programName }}</p>
            </div>
            <div class="bg-gray-50 rounded-lg p-3">
              <p class="text-xs text-gray-500 mb-1">Duration</p>
              <p class="font-semibold text-gray-900 text-sm">{{ importResult.durationWeeks }} weeks</p>
            </div>
            <div v-if="importResult.periodization" class="bg-gray-50 rounded-lg p-3">
              <p class="text-xs text-gray-500 mb-1">Periodization</p>
              <p class="font-semibold text-gray-900 text-sm capitalize">{{ importResult.periodization }}</p>
            </div>
            <div v-if="importResult.sport" class="bg-gray-50 rounded-lg p-3">
              <p class="text-xs text-gray-500 mb-1">Sport</p>
              <p class="font-semibold text-gray-900 text-sm">{{ importResult.sport }}</p>
            </div>
          </div>

          <!-- Plan Type Selector -->
          <div class="space-y-3">
            <div class="flex items-center justify-between">
              <h3 class="font-semibold text-gray-900 text-sm">Plan Type</h3>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                v-for="ptype in (['single_session', 'evolving_session', 'block_plan', 'season_plan'] as PlanType[])"
                :key="ptype"
                @click="selectPlanType(ptype)"
                class="text-left p-3 rounded-lg border-2 transition-all"
                :class="selectedPlanType === ptype
                  ? 'border-summit-500 bg-summit-50 ring-1 ring-summit-500/30'
                  : 'border-gray-200 hover:border-gray-300 bg-white'"
              >
                <p class="text-sm font-semibold" :class="selectedPlanType === ptype ? 'text-summit-700' : 'text-gray-900'">
                  {{ PLAN_TYPE_LABELS[ptype] }}
                </p>
                <p class="text-xs mt-0.5" :class="selectedPlanType === ptype ? 'text-summit-600' : 'text-gray-500'">
                  {{ PLAN_TYPE_DESCRIPTIONS[ptype] }}
                </p>
              </button>
            </div>
          </div>

          <!-- Spreadsheet: what was repaired or left out -->
          <div v-if="sheetIssues.length" class="bg-amber-50 border border-amber-200 rounded-xl p-4">
            <p class="text-sm font-medium text-amber-800">Check these against your file</p>
            <ul class="mt-1 space-y-1 text-xs text-amber-800 list-disc list-inside">
              <li v-for="issue in sheetIssues" :key="issue.message">
                {{ issueText(issue, Infinity) }}
              </li>
            </ul>
          </div>

          <!-- Bulk Exercise Name Review -->
          <div v-if="uniqueExerciseEntries.length > 0" class="bg-white border border-gray-200 rounded-xl overflow-hidden">
            <!-- Header -->
            <div class="px-4 py-3 border-b border-gray-200">
              <div class="flex items-center gap-2 flex-wrap">
                <svg class="w-5 h-5 text-amber-600 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                </svg>
                <h3 class="font-semibold text-gray-900 text-sm">Review Exercise Names</h3>
                <span class="text-xs font-medium text-gray-500 bg-gray-100 px-2 py-0.5 rounded-full">
                  {{ uniqueExerciseEntries.length }} unique
                </span>
                <span v-if="bulkCorrectionCount > 0" class="text-xs font-medium text-amber-700 bg-amber-100 px-2 py-0.5 rounded-full">
                  {{ bulkCorrectionCount }} reviewed
                </span>
              </div>
              <p class="text-[11px] text-gray-500 mt-1.5 leading-tight">
                Athletes see the full name. Type a correction where it's wrong or still in shorthand, and we'll use it next time too. Tick "Keep" to keep your shorthand as an alias.
              </p>
            </div>

            <!-- Column headers (visible on sm+) -->
            <div class="hidden sm:grid sm:grid-cols-[minmax(80px,1fr)_minmax(100px,1.5fr)_minmax(100px,1.5fr)_36px] gap-2 px-4 py-2 bg-gray-50 border-b border-gray-100 text-[10px] font-semibold text-gray-500 uppercase tracking-wider">
              <span>Coach Name</span>
              <span>Full name</span>
              <span>Your Correction</span>
              <span class="text-center" title="Keep shorthand as alias (athletes see full name)">Keep</span>
            </div>

            <!-- Flagged exercises (likely abbreviations) — always visible -->
            <div v-if="flaggedEntries.length > 0" class="border-b border-gray-100">
              <div class="px-4 py-2 bg-amber-50/50">
                <p class="text-[11px] font-semibold text-amber-700 flex items-center gap-1">
                  <svg class="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                    <path stroke-linecap="round" stroke-linejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.964-.833-2.732 0L3.732 16.5c-.77.833.192 2.5 1.732 2.5z" />
                  </svg>
                  Likely abbreviations ({{ flaggedEntries.length }})
                </p>
              </div>
              <div class="divide-y divide-gray-50">
                <div
                  v-for="entry in flaggedEntries"
                  :key="'flag-' + entry.rawName"
                  class="px-4 py-2 sm:grid sm:grid-cols-[minmax(80px,1fr)_minmax(100px,1.5fr)_minmax(100px,1.5fr)_36px] sm:gap-2 sm:items-center space-y-1.5 sm:space-y-0 border-l-3 border-amber-400"
                >
                  <!-- As Written -->
                  <div class="flex items-center gap-1.5">
                    <code class="text-xs font-mono text-amber-800 bg-amber-50 px-1.5 py-0.5 rounded truncate">{{ entry.rawName }}</code>
                    <span class="text-[10px] text-gray-400 shrink-0">&times;{{ entry.count }}</span>
                  </div>
                  <!-- AI Interpretation -->
                  <div class="text-xs text-gray-600 truncate" :class="entry.rawName !== entry.aiName ? 'text-summit-700 font-medium' : 'text-gray-400 italic'">
                    {{ entry.rawName !== entry.aiName ? entry.aiName : '(same)' }}
                  </div>
                  <!-- Coach Override -->
                  <input
                    :value="entry.coachOverride"
                    @input="setCoachOverride(entry.rawName, ($event.target as HTMLInputElement).value)"
                    :placeholder="entry.aiName"
                    class="w-full text-xs px-2 py-1.5 border rounded-md focus:outline-none focus:ring-1 focus:ring-summit-400 transition-colors"
                    :class="entry.coachOverride?.trim()
                      ? 'bg-amber-50 border-amber-300 text-amber-900'
                      : 'border-gray-200 bg-white text-gray-500'"
                  />
                  <!-- Keep Original toggle -->
                  <div class="flex items-center justify-center">
                    <button
                      @click="toggleUseRawName(entry.rawName)"
                      class="w-5 h-5 rounded border-2 flex items-center justify-center transition-colors shrink-0"
                      :class="entry.useRawName
                        ? 'bg-summit-600 border-summit-600 text-white'
                        : 'border-gray-300 hover:border-summit-400'"
                      :title="entry.useRawName ? 'Alias saved — coach sees shorthand, athlete sees full name' : 'Keep shorthand as alias'"
                    >
                      <svg v-if="entry.useRawName" class="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="3">
                        <path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7" />
                      </svg>
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <!-- All other exercises (collapsed by default) -->
            <div class="px-4 py-2.5">
              <button
                @click="showAllExerciseNames = !showAllExerciseNames"
                class="flex items-center gap-2 text-xs font-medium text-gray-600 hover:text-gray-800 transition-colors w-full"
              >
                <svg
                  class="w-4 h-4 transition-transform shrink-0"
                  :class="showAllExerciseNames ? 'rotate-180' : ''"
                  fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"
                >
                  <path stroke-linecap="round" stroke-linejoin="round" d="M19 9l-7 7-7-7" />
                </svg>
                <span>All exercise names ({{ unflaggedEntries.length }})</span>
              </button>
              <div v-if="showAllExerciseNames" class="mt-2 divide-y divide-gray-50">
                <div
                  v-for="entry in unflaggedEntries"
                  :key="'all-' + entry.rawName"
                  class="py-2 sm:grid sm:grid-cols-[minmax(80px,1fr)_minmax(100px,1.5fr)_minmax(100px,1.5fr)_36px] sm:gap-2 sm:items-center space-y-1.5 sm:space-y-0"
                >
                  <!-- As Written -->
                  <div class="flex items-center gap-1.5">
                    <span class="text-xs text-gray-700 truncate">{{ entry.rawName }}</span>
                    <span class="text-[10px] text-gray-400 shrink-0">&times;{{ entry.count }}</span>
                  </div>
                  <!-- AI Interpretation -->
                  <div class="text-xs truncate" :class="entry.rawName !== entry.aiName ? 'text-summit-700 font-medium' : 'text-gray-400 italic'">
                    {{ entry.rawName !== entry.aiName ? entry.aiName : '(same)' }}
                  </div>
                  <!-- Coach Override -->
                  <input
                    :value="entry.coachOverride"
                    @input="setCoachOverride(entry.rawName, ($event.target as HTMLInputElement).value)"
                    :placeholder="entry.aiName"
                    class="w-full text-xs px-2 py-1.5 border rounded-md focus:outline-none focus:ring-1 focus:ring-summit-400 transition-colors"
                    :class="entry.coachOverride?.trim()
                      ? 'bg-amber-50 border-amber-300 text-amber-900'
                      : 'border-gray-200 bg-white text-gray-500'"
                  />
                  <!-- Keep Original toggle -->
                  <div class="flex items-center justify-center">
                    <button
                      @click="toggleUseRawName(entry.rawName)"
                      class="w-5 h-5 rounded border-2 flex items-center justify-center transition-colors shrink-0"
                      :class="entry.useRawName
                        ? 'bg-summit-600 border-summit-600 text-white'
                        : 'border-gray-300 hover:border-summit-400'"
                      :title="entry.useRawName ? 'Alias saved — coach sees shorthand, athlete sees full name' : 'Keep shorthand as alias'"
                    >
                      <svg v-if="entry.useRawName" class="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="3">
                        <path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7" />
                      </svg>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <!-- Edit Count Banner -->
          <div v-if="editCount > 0" class="bg-amber-50 border border-amber-200 rounded-xl p-4">
            <div class="flex items-center gap-3">
              <svg class="w-5 h-5 text-amber-600 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                <path stroke-linecap="round" stroke-linejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
              </svg>
              <p class="text-sm text-amber-800">
                <span class="font-semibold">{{ editCount }} exercise name{{ editCount > 1 ? 's' : '' }} corrected</span>
                — will be saved to your glossary for future imports
              </p>
            </div>
          </div>

          <!-- Adaptive Preview -->
          <div class="space-y-3">
            <div class="flex items-center justify-between">
              <h3 class="font-semibold text-gray-900 text-sm">
                <template v-if="selectedPlanType === 'single_session'">Session Preview</template>
                <template v-else-if="selectedPlanType === 'evolving_session'">Week-by-Week Progression</template>
                <template v-else>
                  Preview — {{ previewBlocks.length }} {{ previewBlocks.length === 1 ? 'block' : 'blocks' }}, {{ totalPreviewWeeks }} weeks
                </template>
              </h3>
              <p class="text-xs text-gray-500">Open a session to check it</p>
            </div>

            <!-- ===== SINGLE SESSION PREVIEW ===== -->
            <template v-if="selectedPlanType === 'single_session'">
              <div v-for="(block, bi) in previewBlocks" :key="bi">
                <div v-for="(week, wi) in (block.weeks ?? []).slice(0, 1)" :key="`${bi}-${wi}`">
                  <div v-for="(workout, woi) in (week.workouts ?? [])" :key="`${bi}-${wi}-${woi}`"
                    class="border border-gray-200 rounded-lg p-3 space-y-2">
                    <div class="flex items-center justify-between">
                      <p class="text-sm font-semibold text-gray-900">{{ workout.name }}</p>
                      <!-- Single sessions always go to library — show badge instead of toggle -->
                      <span class="flex items-center gap-1.5 text-xs font-medium px-2 py-1 rounded-lg bg-summit-100 text-summit-700">
                        <svg class="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 20 20">
                          <path d="M5 4a2 2 0 012-2h6a2 2 0 012 2v14l-5-2.5L5 18V4z" />
                        </svg>
                        Workout Library
                      </span>
                    </div>
                    <div class="space-y-1">
                      <div
                        v-for="(exercise, ei) in (workout.exercises ?? [])"
                        :key="`${bi}-${wi}-${woi}-${ei}`"
                        class="flex flex-wrap items-center gap-x-2 gap-y-1 sm:flex-nowrap"
                      >
                        <span class="text-[10px] text-gray-400 w-4 text-right shrink-0">{{ ei + 1 }}</span>
                        <input
                          v-model="exercise.name"
                          class="flex-1 min-w-0 text-xs px-2 py-1 border rounded-md focus:outline-none focus:ring-1 focus:ring-summit-400 transition-colors"
                          :class="originalExerciseNames.get(`${bi}-${wi}-${woi}-${ei}`) !== exercise.name
                            ? 'bg-amber-50 border-amber-300 text-amber-900'
                            : 'border-gray-200 bg-white text-gray-700'"
                        />
                        <span v-if="!exercise.is_section_header" class="w-full pl-6 text-[11px] text-gray-500 sm:w-auto sm:max-w-[50%] sm:pl-0 sm:text-right">{{ prescriptionText(exercise) }}</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </template>

            <!-- ===== EVOLVING SESSION PREVIEW (week-comparison table) ===== -->
            <template v-else-if="selectedPlanType === 'evolving_session'">
              <div class="border border-gray-200 rounded-lg overflow-hidden">
                <div class="overflow-x-auto">
                  <table class="w-full text-xs">
                    <thead class="bg-gray-50">
                      <tr>
                        <th class="text-left px-3 py-2 font-semibold text-gray-700 sticky left-0 bg-gray-50 min-w-[140px]">Exercise</th>
                        <th
                          v-for="(week, wi) in (previewBlocks[0]?.weeks ?? [])"
                          :key="wi"
                          class="text-center px-2 py-2 font-semibold text-gray-700 min-w-[64px]"
                        >
                          Wk {{ week.weekNumber }}
                        </th>
                      </tr>
                    </thead>
                    <tbody class="divide-y divide-gray-100">
                      <!-- Build rows from first workout of each week -->
                      <tr
                        v-for="(exercise, ei) in (previewBlocks[0]?.weeks?.[0]?.workouts?.[0]?.exercises ?? [])"
                        :key="ei"
                        class="hover:bg-gray-50"
                      >
                        <td class="px-3 py-1.5 sticky left-0 bg-white">
                          <input
                            v-model="exercise.name"
                            class="w-full text-xs px-1.5 py-0.5 border rounded focus:outline-none focus:ring-1 focus:ring-summit-400"
                            :class="originalExerciseNames.get(`0-0-0-${ei}`) !== exercise.name
                              ? 'bg-amber-50 border-amber-300 text-amber-900'
                              : 'border-gray-200 text-gray-700'"
                          />
                        </td>
                        <td
                          v-for="(week, wi) in (previewBlocks[0]?.weeks ?? [])"
                          :key="wi"
                          class="text-center px-2 py-1.5 text-gray-600"
                        >
                          <template v-if="week.workouts?.[0]?.exercises?.[ei]">
                            <span class="whitespace-nowrap">
                              {{ week.workouts[0].exercises[ei].sets ? week.workouts[0].exercises[ei].sets + '×' : '' }}{{ week.workouts[0].exercises[ei].reps || '--' }}
                            </span>
                          </template>
                          <template v-else>
                            <span class="text-gray-300">--</span>
                          </template>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
              <!-- Library toggle for the evolving session -->
              <div class="flex justify-end">
                <button
                  @click="toggleLibraryFlag('0-0-0')"
                  class="flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-lg transition-colors"
                  :class="libraryFlags.has('0-0-0')
                    ? 'bg-summit-100 text-summit-700 hover:bg-summit-200'
                    : 'bg-gray-100 text-gray-500 hover:bg-gray-200'"
                >
                  <svg class="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 20 20">
                    <path d="M5 4a2 2 0 012-2h6a2 2 0 012 2v14l-5-2.5L5 18V4z" />
                  </svg>
                  Add to Library
                </button>
              </div>
            </template>

            <!-- ===== BLOCK / SEASON PLAN PREVIEW (existing style) ===== -->
            <template v-else>
              <div v-for="(block, bi) in previewBlocks" :key="bi" class="space-y-2">
                <!-- Block header (only show if multiple blocks) -->
                <div v-if="previewBlocks.length > 1" class="flex items-center gap-2 mt-2">
                  <div class="w-1.5 h-1.5 rounded-full bg-summit-600"></div>
                  <p class="text-sm font-semibold text-summit-700">{{ block.name }}</p>
                  <span class="text-xs text-gray-400">{{ (block.weeks ?? []).length }} weeks</span>
                </div>
                <!-- Show first 2 weeks of each block -->
                <div v-for="(week, wi) in (block.weeks ?? []).slice(0, showAllWeeks ? undefined : 2)" :key="`${bi}-${week.weekNumber}`" class="border border-gray-200 rounded-lg p-3">
                  <p class="font-medium text-gray-900 text-sm mb-2">
                    Week {{ week.weekNumber }}{{ week.name ? ': ' + week.name : '' }}
                  </p>
                  <div class="space-y-1.5">
                    <div v-for="(workout, woi) in (week.workouts ?? [])" :key="`${bi}-${wi}-${woi}`">
                      <!-- Workout row: clickable to expand -->
                      <div
                        @click="toggleWorkout(`${bi}-${wi}-${woi}`)"
                        class="pl-3 border-l-2 border-summit-300 cursor-pointer hover:bg-gray-50 rounded-r-md py-1 pr-2 flex items-center justify-between group"
                      >
                        <div class="flex-1 min-w-0">
                          <p class="text-sm font-medium text-gray-700">{{ workout.name }}</p>
                          <p class="text-xs text-gray-500">{{ workoutSummary(workout) }}</p>
                        </div>
                        <!-- Library toggle -->
                        <button
                          @click.stop="toggleLibraryFlag(`${bi}-${wi}-${woi}`)"
                          class="mr-2 p-1 rounded transition-colors shrink-0"
                          :class="libraryFlags.has(`${bi}-${wi}-${woi}`)
                            ? 'text-summit-600 hover:text-summit-700'
                            : 'text-gray-300 hover:text-gray-400'"
                          :title="libraryFlags.has(`${bi}-${wi}-${woi}`) ? 'Remove from Library' : 'Add to Library'"
                        >
                          <svg class="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
                            <path d="M5 4a2 2 0 012-2h6a2 2 0 012 2v14l-5-2.5L5 18V4z" />
                          </svg>
                        </button>
                        <svg
                          class="w-4 h-4 text-gray-400 group-hover:text-gray-600 transition-transform shrink-0"
                          :class="expandedWorkouts.has(`${bi}-${wi}-${woi}`) ? 'rotate-180' : ''"
                          fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"
                        >
                          <path stroke-linecap="round" stroke-linejoin="round" d="M19 9l-7 7-7-7" />
                        </svg>
                      </div>
                      <!-- Expanded exercise list with inline editing -->
                      <div
                        v-if="expandedWorkouts.has(`${bi}-${wi}-${woi}`)"
                        class="ml-5 mt-1 mb-2 space-y-1"
                      >
                        <div
                          v-for="(exercise, ei) in (workout.exercises ?? [])"
                          :key="`${bi}-${wi}-${woi}-${ei}`"
                          class="flex flex-wrap items-center gap-x-2 gap-y-1 sm:flex-nowrap"
                        >
                          <span class="text-[10px] text-gray-400 w-4 text-right shrink-0">{{ ei + 1 }}</span>
                          <input
                            v-model="exercise.name"
                            class="flex-1 min-w-0 text-xs px-2 py-1 border rounded-md focus:outline-none focus:ring-1 focus:ring-summit-400 transition-colors"
                            :class="originalExerciseNames.get(`${bi}-${wi}-${woi}-${ei}`) !== exercise.name
                              ? 'bg-amber-50 border-amber-300 text-amber-900'
                              : 'border-gray-200 bg-white text-gray-700'"
                          />
                          <span v-if="!exercise.is_section_header" class="w-full pl-6 text-[11px] text-gray-500 sm:w-auto sm:max-w-[50%] sm:pl-0 sm:text-right">
                            {{ prescriptionText(exercise) }}
                            <span v-if="exercise.notes" class="block text-gray-400">{{ exercise.notes }}</span>
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
                <button
                  v-if="(block.weeks ?? []).length > 2 && !showAllWeeks"
                  type="button"
                  class="w-full py-2 text-xs font-medium text-summit-600 hover:text-summit-700"
                  @click="showAllWeeks = true"
                >
                  Show {{ (block.weeks ?? []).length - 2 }} more {{ block.weeks.length === 3 ? 'week' : 'weeks' }} in this block
                </button>
              </div>
            </template>
          </div>
          </div><!-- /Left column -->

          <!-- Right: Sidebar (sticky at md:) -->
          <div class="space-y-4 md:sticky md:top-4 md:self-start">
          <!-- Library Summary (not shown for single_session — always goes to library) -->
          <div v-if="libraryFlagCount > 0 && selectedPlanType !== 'single_session'" class="bg-summit-50 border border-summit-200 rounded-xl p-3">
            <div class="flex items-center gap-2">
              <svg class="w-4 h-4 text-summit-600 shrink-0" fill="currentColor" viewBox="0 0 20 20">
                <path d="M5 4a2 2 0 012-2h6a2 2 0 012 2v14l-5-2.5L5 18V4z" />
              </svg>
              <p class="text-xs text-summit-700">
                <span class="font-semibold">{{ libraryFlagCount }} session{{ libraryFlagCount > 1 ? 's' : '' }}</span>
                will be added to your Workout Library on save
              </p>
            </div>
          </div>

          <!-- Save Error -->
          <div v-if="error" class="bg-red-50 border border-red-200 rounded-xl p-4">
            <div class="flex items-start gap-3">
              <svg class="w-5 h-5 text-red-500 mt-0.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                <path stroke-linecap="round" stroke-linejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.964-.833-2.732 0L3.732 16.5c-.77.833.192 2.5 1.732 2.5z" />
              </svg>
              <div>
                <p class="font-medium text-red-800">Save Failed</p>
                <p class="text-sm text-red-700 mt-1">{{ error }}</p>
              </div>
            </div>
          </div>

          <!-- Actions -->
          <div class="flex md:flex-col gap-3 pt-4 border-t border-gray-200 md:border-t-0 md:pt-0">
            <button
              @click="handleConfirmImport"
              :disabled="isSaving"
              class="flex-1 md:flex-none bg-emerald-600 hover:bg-emerald-700 text-white px-6 py-3 rounded-xl font-medium text-sm
                disabled:opacity-50 transition-colors"
            >
              {{ isSaving ? 'Saving...' :
                 selectedPlanType === 'single_session'
                   ? (editCount + bulkCorrectionCount) > 0
                     ? `Save to Workout Library (${editCount + bulkCorrectionCount} corrections)`
                     : 'Save to Workout Library'
                   : (editCount + bulkCorrectionCount) > 0
                     ? `Save to Planner (${editCount + bulkCorrectionCount} corrections)`
                     : libraryFlagCount > 0
                       ? `Save to Planner (+${libraryFlagCount} to Library)`
                       : 'Save to Planner' }}
            </button>
            <button
              @click="handleCancel"
              :disabled="isSaving"
              class="px-6 py-3 border border-gray-300 rounded-xl font-medium text-sm hover:bg-gray-50 transition-colors"
            >
              Cancel
            </button>
          </div>
          </div><!-- /Right sidebar -->
        </div><!-- /md:grid -->
        </div><!-- /Import Preview (v-else p-6) -->
      </div>

      <!-- AI imports -->
      <div v-if="aiImports.length && importStep !== 'reading'" class="bg-white rounded-xl border border-gray-200 overflow-hidden">
        <div class="px-4 sm:px-6 py-4 border-b border-gray-200">
          <h2 class="font-bold text-gray-900">Recent AI imports</h2>
          <p v-if="allowance" class="text-xs text-gray-500 mt-0.5">{{ aiLeft }} of {{ allowance.limit }} left this month. Files that couldn't be read don't count.</p>
        </div>
        <ul class="divide-y divide-gray-100">
          <li v-for="record in aiImports" :key="record.id" class="flex items-center justify-between gap-3 px-4 sm:px-6 py-3">
            <div class="min-w-0">
              <p class="font-medium text-gray-900 text-sm truncate">{{ record.file_name }}</p>
              <p class="text-xs text-gray-500">{{ formatDate(record.created_at) }}</p>
              <p v-if="record.status === 'failed'" class="text-xs text-red-700">{{ record.error }}</p>
            </div>
            <span v-if="record.status === 'reading'" class="shrink-0 text-xs text-gray-500">Reading…</span>
            <button
              v-else-if="record.status === 'done'" type="button"
              class="shrink-0 px-4 py-2 text-sm font-medium bg-summit-50 text-summit-700 rounded-lg hover:bg-summit-100 transition-colors"
              @click="openAiImport(record)"
            >Open</button>
          </li>
        </ul>
      </div>
    </div>
  </div>
</template>
