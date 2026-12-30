<script setup lang="ts">
/**
 * Spreadsheet import, matching step: the coach confirms what each column means.
 * Everything below is read by code from the file; the counts and warnings update as they choose.
 */
import { computed, ref, watch } from 'vue'
import type { ImportResult } from '@/types/import'
import type { Sheet } from '@/services/sheetImport/readSheets'
import {
  FIELD_GROUPS, FIELD_UNITS, applySavedMatch, duplicateFields, fieldLabel, layoutKey, looksSideBySide, matchSheet, saveMatch,
  type SheetColumn, type SheetField, type SheetMatch,
} from '@/services/sheetImport/matchColumns'
import { buildProgram, issueText, parseLabel, type ImportIssue } from '@/services/sheetImport/buildProgram'
import { mondayOf, nextMonday, parseIsoDate } from '@/utils/dates'

const props = defineProps<{
  sheets: Sheet[]
  /** Suggested name, from the file */
  programName: string
  /** Copied from a PDF, photo or messy sheet by AI, so it has no rows or tabs the coach would know */
  transcribed?: boolean
  /** AI imports left this month, or null if unknown */
  aiLeft: number | null
  aiBusy?: boolean
  coachId: string
  glossary: Record<string, string>
}>()
const emit = defineEmits<{
  confirm: [result: ImportResult, issues: ImportIssue[]]
  readWithAi: [tabs: Sheet[]]
  cancel: []
}>()

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const NOT_PROGRAM = /example|instruction|how to|tips|read ?me/i

const layouts = props.sheets.map(s => matchSheet(s))
const layoutOf = (i: number) => (layouts[i] ? layoutKey(layouts[i]!) : '')

const match = ref<SheetMatch | null>(null)
const remembered = ref(false)
const selected = ref<number[]>([])
const excluded = ref<string[]>([])
const dayMap = ref<Record<string, number>>({})
const typedName = ref<string | null>(null)
const startDate = ref('')

/** Tabs called "Week 2" or "Monday" are pieces of one program. Others may be separate programs. */
const isPiece = (name: string) => { const l = parseLabel(name); return !!(l?.week || l?.day) }

/** Start from one tab, together with the other weeks or days of the same program */
function useTab(i: number) {
  match.value = matchSheet(props.sheets[i]!)
  // Every AI import has the same headings, so a unit remembered from one says nothing about the next
  remembered.value = !props.transcribed && !!match.value && applySavedMatch(props.coachId, match.value)
  excluded.value = []
  dayMap.value = {}
  selected.value = props.sheets.flatMap((s, j) =>
    j === i || (isPiece(props.sheets[i]!.name) && isPiece(s.name) && layoutOf(i) && layoutOf(j) === layoutOf(i)) ? [j] : [])
}
const hasExercise = (i: number) => layouts[i]?.columns.some(c => c.field === 'exercise')
const firstTab = props.sheets.findIndex((s, i) => hasExercise(i) && !NOT_PROGRAM.test(s.name))
useTab(Math.max(0, firstTab))

/** Tabs without an exercise column (year maps, rules) are tucked away */
const showAllTabs = ref(false)
const programTabs = props.sheets.map((_, i) => i).filter(hasExercise)
const otherTabs = props.sheets.length - programTabs.length
const visibleTabs = computed(() => (showAllTabs.value || !programTabs.length ? props.sheets.map((_, i) => i) : programTabs))

const defaultName = computed(() => programTabs.length > 1 && selected.value.length === 1 && !isPiece(props.sheets[selected.value[0]!]!.name)
  ? props.sheets[selected.value[0]!]!.name
  : props.programName)
const name = computed({ get: () => typedName.value ?? defaultName.value, set: v => { typedName.value = v } })

function toggleTab(i: number) {
  if (selected.value.includes(i)) {
    if (selected.value.length > 1) selected.value = selected.value.filter(j => j !== i)
  } else if (layoutOf(i) && layoutOf(i) === layoutOf(selected.value[0]!)) {
    selected.value = [...selected.value, i].sort((a, b) => a - b)
  } else {
    useTab(i) // different columns: import it on its own
  }
}

function setHeaderRow(value: string) {
  const row = Number(value) - 1
  const next = Number.isInteger(row) && row >= 0 ? matchSheet(props.sheets[selected.value[0]!]!, row) : null
  if (next) match.value = next
}

function setField(col: SheetColumn, field: SheetField) {
  col.field = field
  if (!FIELD_UNITS[field]?.some(u => u.value === col.unit)) col.unit = undefined
  if (field === 'filter') excluded.value = []
}

const build = computed(() => match.value && buildProgram(selected.value.map(i => props.sheets[i]!), match.value, {
  programName: name.value.trim() || 'Imported program',
  dayMap: dayMap.value,
  excluded: match.value.columns.some(c => c.field === 'filter') ? excluded.value : [],
  glossary: props.glossary,
}))

const needsUnit = (col: SheetColumn) => build.value?.needUnit.includes(col.index) ?? false
const isPlan = computed(() => build.value?.result.detectedPlanType !== 'single_session')
const showDays = computed(() => isPlan.value && !!build.value?.dayLabels.length && build.value.dayLabels.length <= 14)

watch(() => build.value?.result.startDate, d => { startDate.value = d ?? nextMonday(new Date()) }, { immediate: true })
const startsOn = computed(() => startDate.value
  ? parseIsoDate(mondayOf(startDate.value)).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  : '')

/** What still stops the import, in the coach's words */
const blocker = computed(() => {
  if (!match.value) return 'This tab has no row of column names. Pick another tab, or use the CoachHub template.'
  if (!match.value.columns.some(c => c.field === 'exercise')) return 'Choose which column holds the exercise names.'
  const twice = duplicateFields(match.value.columns)
  if (twice.length) return `More than one column is set to ${twice.map(fieldLabel).join(' and ')}. Keep one, and set the other to Notes or Don't import.`
  if (build.value?.needUnit.length) return 'Choose the unit for the highlighted columns. The numbers in them have no unit.'
  if (!build.value?.exercises) return 'No exercises found yet. Fill in the Program tab, or pick another tab.'
  return ''
})

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`
const summary = computed(() => build.value
  ? [plural(build.value.result.durationWeeks, 'week'), plural(build.value.sessions, 'session'), plural(build.value.exercises, 'exercise')].join(', ')
  : '')

function confirm() {
  if (blocker.value || !match.value || !build.value) return
  if (!props.transcribed) saveMatch(props.coachId, match.value)
  emit('confirm', { ...build.value.result, startDate: startDate.value || undefined }, build.value.issues)
}

const inputClass = 'w-full text-sm px-3 py-2 border rounded-lg bg-white focus:outline-none focus:ring-1 focus:ring-summit-400 focus:border-summit-400'
</script>

<template>
  <div class="space-y-6">
    <div>
      <h2 class="text-lg font-bold text-gray-900">{{ transcribed ? 'Check what we read' : 'Match your columns' }}</h2>
      <p class="text-sm text-gray-600 mt-1">
        <template v-if="transcribed">Your file was copied into these columns. You'll see every session next, so compare it with your file before you save.</template>
        <template v-else>
          {{ remembered ? 'Set the way you matched this layout last time.' : 'Check what each column in your file means.' }}
          Values are copied exactly as you wrote them.
        </template>
      </p>
    </div>

    <!-- Tabs -->
    <div v-if="sheets.length > 1">
      <h3 class="text-sm font-semibold text-gray-900">Tabs to import</h3>
      <p class="text-xs text-gray-500 mb-2">Tap a tab to add or remove it. Tabs you choose together become one program.</p>
      <div class="flex flex-wrap gap-2">
        <button
          v-for="i in visibleTabs"
          :key="i"
          type="button"
          :aria-pressed="selected.includes(i)"
          class="text-sm px-3 py-2 rounded-lg border transition-colors"
          :class="selected.includes(i) ? 'border-summit-500 bg-summit-50 text-summit-700 font-medium' : 'border-gray-200 text-gray-600 hover:border-gray-300'"
          @click="toggleTab(i)"
        >{{ sheets[i]?.name }}</button>
        <button
          v-if="!showAllTabs && otherTabs && programTabs.length" type="button"
          class="text-sm px-3 py-2 text-summit-600 hover:text-summit-700" @click="showAllTabs = true"
        >Show {{ otherTabs }} other {{ otherTabs === 1 ? 'tab' : 'tabs' }}</button>
      </div>
    </div>

    <template v-if="match">
      <div v-if="looksSideBySide(match)" class="bg-amber-50 border border-amber-200 rounded-xl p-4 text-sm text-amber-800">
        This tab repeats columns such as Sets or Reps, which usually means weeks are laid out side by side.
        Column matching can only bring in one set. AI can read the whole layout.
      </div>

      <!-- Columns -->
      <div>
        <div class="flex items-center justify-between gap-3 mb-2">
          <h3 class="text-sm font-semibold text-gray-900">Columns</h3>
          <label v-if="!transcribed" class="flex items-center gap-2 text-xs text-gray-500">
            Column names are in row
            <input
              type="number" min="1" :value="match.headerRow + 1"
              class="w-16 text-sm px-2 py-1 border border-gray-200 rounded-lg"
              @change="setHeaderRow(($event.target as HTMLInputElement).value)"
            />
          </label>
        </div>
        <div class="border border-gray-200 rounded-xl divide-y divide-gray-100">
          <div
            v-for="col in match.columns"
            :key="col.index"
            class="p-3 sm:grid sm:grid-cols-2 sm:gap-4 sm:items-center space-y-2 sm:space-y-0"
            :class="needsUnit(col) ? 'bg-amber-50' : ''"
          >
            <div class="min-w-0">
              <p class="text-sm font-medium truncate" :class="col.field === 'skip' ? 'text-gray-400' : 'text-gray-900'">{{ col.header }}</p>
              <p class="text-xs text-gray-500 truncate">{{ col.samples.join(', ') || 'Empty' }}</p>
            </div>
            <div class="flex gap-2">
              <select
                :value="col.field"
                :aria-label="`What ${col.header} means`"
                :class="[inputClass, 'border-gray-200', col.field === 'skip' ? 'text-gray-500' : '']"
                @change="setField(col, ($event.target as HTMLSelectElement).value as SheetField)"
              >
                <optgroup v-for="group in FIELD_GROUPS" :key="group.label" :label="group.label">
                  <option v-for="f in group.fields" :key="f.value" :value="f.value">{{ f.label }}</option>
                </optgroup>
              </select>
              <select
                v-if="FIELD_UNITS[col.field] && (col.unit || needsUnit(col))"
                v-model="col.unit"
                :aria-label="`Unit for ${col.header}`"
                :class="[inputClass, needsUnit(col) ? 'border-amber-400' : 'border-gray-200']"
              >
                <option :value="undefined">Choose unit</option>
                <option v-for="u in FIELD_UNITS[col.field]" :key="u.value" :value="u.value">{{ u.label }}</option>
              </select>
            </div>
          </div>
        </div>
      </div>

      <!-- Which rows -->
      <div v-if="build?.filterValues.length">
        <h3 class="text-sm font-semibold text-gray-900">Rows to import</h3>
        <p class="text-xs text-gray-500 mb-2">Untick the versions you don't want in this plan.</p>
        <div class="flex flex-wrap gap-2">
          <label v-for="value in build.filterValues" :key="value" class="flex items-center gap-2 text-sm px-3 py-2 border border-gray-200 rounded-lg cursor-pointer">
            <input
              type="checkbox" class="accent-summit-600" :checked="!excluded.includes(value)"
              @change="excluded = excluded.includes(value) ? excluded.filter(v => v !== value) : [...excluded, value]"
            />
            {{ value }}
          </label>
        </div>
      </div>

      <!-- Days -->
      <div v-if="showDays">
        <h3 class="text-sm font-semibold text-gray-900">Training days</h3>
        <p class="text-xs text-gray-500 mb-2">Your file doesn't name the weekday for these. Choose one for each.</p>
        <div class="grid sm:grid-cols-2 gap-2">
          <label v-for="d in build!.dayLabels" :key="d.label" class="flex items-center gap-3 text-sm text-gray-700">
            <span class="flex-1 min-w-0 truncate">{{ /^\d+$/.test(d.label) ? `Day ${d.label}` : d.label || 'Session' }}</span>
            <select
              :value="d.weekday" :class="[inputClass, 'border-gray-200 !w-36']"
              @change="dayMap = { ...dayMap, [d.label]: Number(($event.target as HTMLSelectElement).value) }"
            >
              <option v-for="(name, i) in WEEKDAYS" :key="name" :value="i + 1">{{ name }}</option>
            </select>
          </label>
        </div>
      </div>

      <!-- Name and start -->
      <div class="grid sm:grid-cols-2 gap-4">
        <label class="block text-sm font-medium text-gray-700">
          Program name
          <input v-model="name" type="text" :class="[inputClass, 'mt-1 border-gray-200 font-normal']" />
        </label>
        <label v-if="isPlan" class="block text-sm font-medium text-gray-700">
          Week 1 starts
          <input v-model="startDate" type="date" :class="[inputClass, 'mt-1 border-gray-200 font-normal']" />
          <span class="block text-xs font-normal text-gray-500 mt-1">{{ startsOn }}</span>
        </label>
      </div>

      <!-- What will be imported -->
      <div v-if="build?.exercises" class="bg-summit-50 rounded-xl p-4">
        <p class="text-sm font-semibold text-summit-700">{{ summary }}</p>
        <ul v-if="build.issues.length" class="mt-2 space-y-1 text-xs text-gray-700">
          <li v-for="issue in build.issues" :key="issue.message">
            {{ issueText(issue) }}
          </li>
        </ul>
      </div>
    </template>

    <p v-if="blocker" role="status" class="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-4">{{ blocker }}</p>

    <div v-if="!transcribed" class="flex flex-wrap items-center justify-between gap-3 border-t border-gray-100 pt-4">
      <p class="text-sm text-gray-600 min-w-0">
        Doesn't fit in columns?
        <span class="block text-xs text-gray-500">
          {{ aiLeft === 0 ? "You've used your AI imports for this month." : `AI can read ${selected.length === 1 ? 'this tab' : 'these tabs'} instead. Uses 1 of ${aiLeft ?? 'your'}${aiLeft === null ? ' monthly imports' : ' left this month'}.` }}
        </span>
      </p>
      <button
        type="button" :disabled="aiLeft === 0 || aiBusy"
        class="text-sm font-medium px-4 py-2 rounded-lg border border-summit-200 text-summit-700 hover:bg-summit-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
        @click="emit('readWithAi', selected.map(i => sheets[i]!))"
      >{{ aiBusy ? 'Starting…' : 'Read with AI' }}</button>
    </div>

    <div class="flex gap-3">
      <button
        type="button" :disabled="!!blocker"
        class="flex-1 bg-summit-600 text-white px-6 py-3 rounded-xl font-medium hover:bg-summit-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
        @click="confirm"
      >Review program</button>
      <button type="button" class="px-6 py-3 border border-gray-300 rounded-xl font-medium hover:bg-gray-50 transition-colors" @click="emit('cancel')">Cancel</button>
    </div>
  </div>
</template>
