<script setup lang="ts">
/** A session on a day other than the one being viewed: open it early or late, or move it. */
import { computed } from 'vue'
import type { Assignment } from '@/services/assignments'
import MoveSession from '@/components/athlete/MoveSession.vue'
import { parseIsoDate } from '@/utils/dates'

const props = defineProps<{ assignment: Assignment }>()
const emit = defineEmits<{ open: []; moved: [] }>()

const day = computed(() =>
  parseIsoDate(props.assignment.assigned_date).toLocaleDateString(undefined, {
    weekday: 'short', month: 'short', day: 'numeric',
  }),
)
</script>

<template>
  <div class="bg-white rounded-xl shadow-sm border border-gray-200 p-4">
    <div class="flex items-center justify-between gap-3">
      <div class="min-w-0">
        <p class="text-sm font-semibold text-summit-600">{{ day }}</p>
        <h3 class="font-semibold text-gray-900 break-words">{{ assignment.workout?.name ?? 'Workout' }}</h3>
      </div>
      <button class="btn-secondary btn-sm flex-shrink-0" @click="emit('open')">Open</button>
    </div>
    <MoveSession class="mt-1" :assignment="assignment" @moved="emit('moved')" />
  </div>
</template>
