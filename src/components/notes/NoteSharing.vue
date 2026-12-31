<script setup lang="ts">
/** The athlete turns their training notes on or off, coach by coach. The same choice is in Settings. */
import { computed } from 'vue'
import type { MyCoach } from '@/services/account'
import { shareDay, type Share } from '@/services/sharing'

const props = defineProps<{ coaches: MyCoach[]; shares: Share[]; notice: string; busy: boolean }>()
const emit = defineEmits<{ (e: 'answer', coachId: string, share: boolean): void }>()
const open = (coachId: string) => props.shares.find(s => s.coach_id === coachId && !s.closed_at)
const status = computed(() => {
  const names = (state: Share['status']) => props.coaches.filter(c => open(c.id)?.status === state).map(c => c.display_name).join(' and ')
  if (names('requested')) return `${names('requested')} asked to read them`
  return names('approved') ? `Shared with ${names('approved')}` : 'Only you. A coach also reads the notes they wrote.'
})
</script>

<template>
  <details class="card p-4">
    <summary class="cursor-pointer flex items-center justify-between gap-3">
      <span class="min-w-0">
        <span class="block font-semibold text-gray-900">Who can read your notes</span>
        <span class="block text-sm text-gray-600 break-words">{{ status }}</span>
      </span>
      <svg class="w-4 h-4 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M19 9l-7 7-7-7" /></svg>
    </summary>
    <div class="mt-4 space-y-3">
      <p class="text-sm text-gray-600">{{ notice }}</p>
      <p class="text-sm text-gray-600">Your coaches can always write notes, and read the ones they wrote.</p>
      <div v-for="c in coaches" :key="c.id" class="pt-3 border-t border-gray-100 flex flex-wrap items-center justify-between gap-3">
        <span class="min-w-0">
          <span class="block font-medium text-gray-900 break-words">{{ c.display_name }}</span>
          <span class="block text-sm" :class="open(c.id)?.status === 'approved' ? 'font-medium text-green-800' : 'text-gray-600'">
            {{ open(c.id)?.status === 'approved' ? `Reads all your notes since ${shareDay(open(c.id)!.answered_at)}` : open(c.id) ? `Asked on ${shareDay(open(c.id)!.requested_at)}` : 'Not shared' }}
          </span>
        </span>
        <span class="flex gap-2">
          <button v-if="open(c.id)" class="btn-secondary btn-sm" :disabled="busy" :aria-label="`${open(c.id)!.status === 'approved' ? 'Stop sharing' : 'Don\'t share'} notes with ${c.display_name}`"
            @click="emit('answer', c.id, false)">{{ open(c.id)!.status === 'approved' ? 'Stop sharing' : "Don't share" }}</button>
          <button v-if="open(c.id)?.status !== 'approved'" class="btn-primary btn-sm" :disabled="busy" :aria-label="`Share notes with ${c.display_name}`" @click="emit('answer', c.id, true)">Share</button>
        </span>
      </div>
    </div>
  </details>
</template>
