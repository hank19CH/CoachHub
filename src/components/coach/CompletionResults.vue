<script setup lang="ts">
/** What the athlete actually did, beside what was prescribed: every time, weight, RPE and note. */
import { computed } from 'vue'
import { describePrescription, describeRows, formatSeconds, scaleLoad } from '@/utils/setResults'

const props = defineProps<{ results: any[]; loadModifier?: number | null }>()

const rows = computed(() =>
  [...props.results]
    .sort((a, b) => (a.exercise?.order_index ?? 0) - (b.exercise?.order_index ?? 0))
    .map(r => {
      const logged = describeRows(r.set_results)
      return {
        id: r.id,
        name: r.exercise?.name ?? 'Exercise',
        prescribed: r.exercise ? describePrescription(scaleLoad(r.exercise, props.loadModifier)) : '',
        // Sessions logged before per-set results only have the summary
        done: logged.length ? logged : [describePrescription({
          sets: r.sets_completed,
          reps: r.reps_completed,
          distance_meters: r.distance_meters,
          duration_seconds: r.duration_seconds,
          weight_kg: r.weight_used_kg,
        }) || 'Done'],
        best: r.set_results?.length > 1 && r.distance_meters && r.duration_seconds ? formatSeconds(r.duration_seconds) : '',
        distance: r.distance_meters && r.distance_meters !== r.exercise?.distance_meters ? r.distance_meters : null,
        rpe: r.rpe,
        notes: r.notes,
        isPb: r.is_pb,
      }
    }),
)
</script>

<template>
  <ul class="divide-y divide-gray-100 border border-gray-100 rounded-xl">
    <li v-for="row in rows" :key="row.id" class="p-3 text-sm">
      <div class="flex items-baseline justify-between gap-3">
        <p class="font-semibold text-gray-900 min-w-0 break-words">
          {{ row.name }}<span v-if="row.isPb" class="ml-1 text-peak-600">PB</span>
        </p>
        <p v-if="row.prescribed" class="text-xs text-gray-500 text-right flex-shrink-0">Plan: {{ row.prescribed }}</p>
      </div>
      <p class="mt-1 text-gray-800 break-words tabular-nums">{{ row.done.join(', ') }}</p>
      <p v-if="row.best || row.distance || row.rpe" class="mt-1 text-xs text-gray-600">
        <span v-if="row.best" class="mr-3">Best {{ row.best }}</span>
        <span v-if="row.distance" class="mr-3">Covered {{ row.distance }}m</span>
        <span v-if="row.rpe">RPE {{ row.rpe }}</span>
      </p>
      <p v-if="row.notes" class="mt-1 text-gray-600 break-words">{{ row.notes }}</p>
    </li>
  </ul>
</template>
