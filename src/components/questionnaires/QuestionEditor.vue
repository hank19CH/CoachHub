<script setup lang="ts">
/** One question in the builder: its text, type, settings, and when to ask it. */
import { computed } from 'vue'
import { choices, newQuestion, QUESTION_TYPES, type Question, type QuestionType } from '@/utils/questionnaire'

const props = defineProps<{ index: number; before: Question[]; last: boolean }>()
const q = defineModel<Question>({ required: true })
const emit = defineEmits<{ move: [by: -1 | 1]; remove: []; retype: [oldId: string, newId: string] }>()

const patch = (p: Partial<Question>) => { q.value = { ...q.value, ...p } }
/** A new type is a new question: a new id keeps old answers from being read under it */
function retype(type: QuestionType) {
  const next = { ...newQuestion(type), text: q.value.text, show_if: q.value.show_if }
  if (next.options && q.value.options) next.options = q.value.options
  const old = q.value.id
  q.value = next
  emit('retype', old, next.id)
}
const setOption = (i: number, text: string) => patch({ options: q.value.options!.map((o, j) => (j === i ? text : o)) })

/** Earlier questions with answers to choose from */
const triggers = computed(() => props.before.filter(b => b.text.trim() && choices(b).length))
const trigger = computed(() => triggers.value.find(b => b.id === q.value.show_if?.id))
function follow(id: string) {
  const b = triggers.value.find(t => t.id === id)
  patch({ show_if: b ? { id, is: choices(b)[0]! } : undefined })
}
const n = computed(() => props.index + 1)
const val = (e: Event) => (e.target as HTMLInputElement).value
</script>

<template>
  <div class="card p-4 space-y-4" role="group" :aria-label="`Question ${n}`">
    <div class="flex items-center justify-between gap-2">
      <span class="font-semibold text-gray-900">Question {{ n }}</span>
      <span class="flex">
        <button type="button" class="min-h-[44px] px-2 text-sm font-medium text-gray-700 disabled:text-gray-300" :disabled="index === 0" :aria-label="`Move question ${n} up`" @click="emit('move', -1)">Up</button>
        <button type="button" class="min-h-[44px] px-2 text-sm font-medium text-gray-700 disabled:text-gray-300" :disabled="last" :aria-label="`Move question ${n} down`" @click="emit('move', 1)">Down</button>
        <button type="button" class="min-h-[44px] px-2 text-sm font-medium text-red-700" :aria-label="`Remove question ${n}`" @click="emit('remove')">Remove</button>
      </span>
    </div>
    <div>
      <label :for="`text-${q.id}`" class="label">Question</label>
      <input :id="`text-${q.id}`" :value="q.text" type="text" maxlength="300" class="input" @input="patch({ text: val($event) })" />
    </div>
    <div>
      <label :for="`type-${q.id}`" class="label">Answer type</label>
      <select :id="`type-${q.id}`" :value="q.type" class="input" @change="retype(val($event) as QuestionType)">
        <option v-for="(label, type) in QUESTION_TYPES" :key="type" :value="type">{{ label }}</option>
      </select>
    </div>

    <div v-if="q.type === 'scale'" class="grid grid-cols-2 gap-3">
      <div class="col-span-2">
        <label :for="`max-${q.id}`" class="label">Scale</label>
        <select :id="`max-${q.id}`" :value="q.max" class="input" @change="patch({ max: Number(val($event)) as 5 | 10 })"><option :value="5">1 to 5</option><option :value="10">1 to 10</option></select>
      </div>
      <div><label :for="`low-${q.id}`" class="label">1 means</label><input :id="`low-${q.id}`" :value="q.low" maxlength="40" class="input" @input="patch({ low: val($event) })" /></div>
      <div><label :for="`high-${q.id}`" class="label">{{ q.max }} means</label><input :id="`high-${q.id}`" :value="q.high" maxlength="40" class="input" @input="patch({ high: val($event) })" /></div>
    </div>
    <div v-else-if="q.options" class="space-y-2">
      <span class="label">Choices</span>
      <div v-for="(o, i) in q.options" :key="i" class="flex gap-2">
        <input :value="o" maxlength="120" class="input" :aria-label="`Choice ${i + 1}`" @input="setOption(i, val($event))" />
        <button v-if="q.options.length > 2" type="button" class="min-h-[44px] px-2 text-sm font-medium text-red-700" :aria-label="`Remove choice ${i + 1}`" @click="patch({ options: q.options!.filter((_, j) => j !== i) })">Remove</button>
      </div>
      <button v-if="q.options.length < 12" type="button" class="min-h-[44px] text-sm font-medium text-summit-700" @click="patch({ options: [...q.options!, ''] })">Add a choice</button>
    </div>
    <div v-else-if="q.type === 'number'">
      <label :for="`unit-${q.id}`" class="label">Unit, if it has one</label>
      <input :id="`unit-${q.id}`" :value="q.unit" maxlength="20" class="input" placeholder="days, kg, hours" @input="patch({ unit: val($event) })" />
    </div>

    <div v-if="triggers.length || q.show_if" class="space-y-3">
      <div>
        <label :for="`if-${q.id}`" class="label">Ask it</label>
        <select :id="`if-${q.id}`" :value="q.show_if?.id ?? ''" class="input" @change="follow(val($event))">
          <option value="">Always</option>
          <option v-if="q.show_if && !trigger" :value="q.show_if.id">After a question that is gone or moved</option>
          <option v-for="b in triggers" :key="b.id" :value="b.id">Depending on: {{ b.text }}</option>
        </select>
      </div>
      <div v-if="trigger">
        <label :for="`is-${q.id}`" class="label">When the answer is</label>
        <select :id="`is-${q.id}`" :value="q.show_if!.is" class="input" @change="patch({ show_if: { id: trigger!.id, is: val($event) } })">
          <option v-if="!choices(trigger).includes(q.show_if!.is)" :value="q.show_if!.is">{{ q.show_if!.is }} (no longer a choice)</option>
          <option v-for="c in choices(trigger)" :key="c" :value="c">{{ c }}</option>
        </select>
      </div>
    </div>
  </div>
</template>
