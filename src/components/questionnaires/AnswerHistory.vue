<script setup lang="ts" generic="T extends AnswerSet">
/** Answers to one form: a line for each rating or number answered more than once, then every set, newest first. */
import { computed, ref } from 'vue'
import TrendChart from '@/components/progress/TrendChart.vue'
import { showAnswer, trends, visible, type AnswerSet } from '@/utils/questionnaire'
import { parseIsoDate } from '@/utils/dates'

const props = defineProps<{ history: T[] }>()
defineSlots<{ default(p: { set: T }): unknown }>()
const FEW = 5
const all = ref(false)
const lines = computed(() => trends(props.history))
const day = (d: string, year = false) => parseIsoDate(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: year ? 'numeric' : undefined })
</script>

<template>
  <div class="card divide-y divide-gray-100">
    <div class="p-4">
      <h3 class="font-semibold text-gray-900">{{ history[0]!.title }}</h3>
      <p class="text-sm text-gray-600">Asked by {{ history[0]!.asked_by }}</p>
    </div>
    <details v-if="lines.length" class="p-4">
      <summary class="cursor-pointer min-h-[28px] text-sm font-medium text-summit-700">Changes over time</summary>
      <div v-for="l in lines" :key="l.question.id + l.question.text" class="mt-4">
        <p class="text-sm text-gray-700 mb-2">{{ l.question.text }}<span class="text-gray-600">{{ l.question.type === 'scale' ? ` Out of ${l.question.max ?? 10}.` : l.question.unit ? ` In ${l.question.unit}.` : '' }}</span></p>
        <TrendChart type="line" :labels="l.points.map(p => day(p.day))" :values="l.points.map(p => p.value)"
          :min="l.question.type === 'scale' ? 0 : undefined" :max="l.question.type === 'scale' ? l.question.max ?? 10 : undefined"
          :summary="`${l.question.text} ${l.points.map(p => `${day(p.day)}, ${p.value}`).join('; ')}`" />
      </div>
    </details>
    <details v-for="(set, i) in all ? history : history.slice(0, FEW)" :key="set.id" class="p-4" :open="i === 0 && history.length === 1">
      <summary class="cursor-pointer min-h-[28px] font-medium text-gray-900">{{ day(set.answered_on, true) }}</summary>
      <dl class="mt-3 space-y-3 text-sm">
        <div v-for="q in visible(set.questions, set.answers)" :key="q.id">
          <dt class="text-gray-600">{{ q.text }}</dt>
          <dd class="whitespace-pre-line break-words" :class="set.answers[q.id] === undefined ? 'text-gray-500' : 'font-medium text-gray-900'">
            {{ showAnswer(q, set.answers[q.id]) }}<span v-if="q.type === 'scale' && set.answers[q.id] !== undefined && (q.low || q.high)" class="font-normal text-gray-600"> (1: {{ q.low }}, {{ q.max ?? 10 }}: {{ q.high }})</span>
          </dd>
        </div>
      </dl>
      <slot :set="set" />
    </details>
    <button v-if="history.length > FEW" class="w-full min-h-[44px] text-sm font-medium text-summit-700" @click="all = !all">{{ all ? 'Show fewer' : `Show all ${history.length}` }}</button>
  </div>
</template>
