<script setup lang="ts">
/** The questions as an athlete answers them. Every one can be skipped. Coaches see the same thing as a preview. */
import { computed } from 'vue'
import ScaleTaps from '@/components/athlete/ScaleTaps.vue'
import { choices, visible, type Answers, type Question } from '@/utils/questionnaire'

const props = defineProps<{ questions: Question[] }>()
const answers = defineModel<Answers>({ required: true })
const shown = computed(() => visible(props.questions, answers.value))

function set(id: string, value: Answers[string] | null) {
  const next = { ...answers.value }
  if (value === null || value === '') delete next[id]
  else next[id] = value
  answers.value = next
}
const picked = (q: Question, o: string) => (q.type === 'many' ? ((answers.value[q.id] as string[]) ?? []).includes(o) : answers.value[q.id] === o)
function pick(q: Question, o: string) {
  if (q.type !== 'many') return set(q.id, picked(q, o) ? null : o)
  const now = (answers.value[q.id] as string[]) ?? []
  const next = now.includes(o) ? now.filter(x => x !== o) : [...now, o]
  set(q.id, next.length ? next : null)
}
function setNumber(id: string, e: Event) {
  const n = (e.target as HTMLInputElement).valueAsNumber
  set(id, Number.isFinite(n) ? n : null)
}
</script>

<template>
  <div class="space-y-6">
    <div v-for="q in shown" :key="q.id">
      <ScaleTaps v-if="q.type === 'scale'" :model-value="(answers[q.id] as number) ?? null" :label="q.text" :max="q.max ?? 10"
        :low="q.low ?? ''" :high="q.high ?? ''" @update:model-value="set(q.id, $event)" />
      <fieldset v-else-if="choices(q).length">
        <legend class="label">{{ q.text }}<span v-if="q.type === 'many'" class="font-normal text-gray-600"> Pick any that apply.</span></legend>
        <div class="grid gap-2" :class="q.type === 'yes_no' && 'grid-cols-2'">
          <button v-for="o in choices(q)" :key="o" type="button" :aria-pressed="picked(q, o)"
            class="min-h-[44px] px-3 py-2 rounded-lg border text-sm font-semibold break-words" :class="[q.type !== 'yes_no' && 'text-left', picked(q, o) ? 'bg-summit-800 border-summit-800 text-white' : 'bg-white border-gray-300 text-gray-800 hover:bg-gray-50']"
            @click="pick(q, o)">{{ o }}</button>
        </div>
      </fieldset>
      <template v-else>
        <label :for="`q-${q.id}`" class="label">{{ q.text }}</label>
        <textarea v-if="q.type === 'text'" :id="`q-${q.id}`" :value="(answers[q.id] as string) ?? ''" rows="3" maxlength="2000" class="input"
          @input="set(q.id, ($event.target as HTMLTextAreaElement).value)"></textarea>
        <input v-else-if="q.type === 'date'" :id="`q-${q.id}`" type="date" :value="answers[q.id] ?? ''" class="input"
          @input="set(q.id, ($event.target as HTMLInputElement).value)" />
        <div v-else class="flex items-center gap-2">
          <input :id="`q-${q.id}`" type="number" inputmode="decimal" step="any" :value="answers[q.id] ?? ''" class="input max-w-[9rem]" @input="setNumber(q.id, $event)" />
          <span v-if="q.unit" class="text-sm text-gray-600">{{ q.unit }}</span>
        </div>
      </template>
    </div>
  </div>
</template>
