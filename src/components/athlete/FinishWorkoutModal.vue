<script setup lang="ts">
/** Last step of a session: how hard it was and a note for the coach. Both optional, nothing prefilled. */
import ScaleTaps from '@/components/athlete/ScaleTaps.vue'

defineProps<{ openCount: number; saving: boolean; /** Nothing to rate when the session was only lessons */ askEffort: boolean }>()
const emit = defineEmits<{ finish: []; cancel: [] }>()
const effort = defineModel<number | null>('effort', { required: true })
const note = defineModel<string>('note', { required: true })
</script>

<template>
  <div class="fixed inset-0 bg-black/50 z-50 flex items-end sm:items-center justify-center sm:p-4" @click.self="!saving && emit('cancel')">
    <form
      role="dialog"
      aria-modal="true"
      aria-labelledby="finish-title"
      class="bg-white w-full max-w-md rounded-t-2xl sm:rounded-2xl p-6 max-h-[90vh] overflow-y-auto"
      @submit.prevent="emit('finish')"
    >
      <h2 id="finish-title" class="text-xl font-bold text-gray-900">Finish workout</h2>
      <p v-if="openCount" class="mt-1 text-sm text-gray-700">
        {{ openCount }} {{ openCount === 1 ? 'item is' : 'items are' }} not done and will be left out.
      </p>

      <ScaleTaps v-if="askEffort" v-model="effort" class="mt-5" label="How hard was the whole session?" :max="10" low="Very easy" high="All out" />

      <label for="finish-note" class="label mt-5">Note for your coach</label>
      <textarea id="finish-note" v-model="note" rows="3" maxlength="1000" class="input resize-none" placeholder="How it went, anything you changed"></textarea>
      <p class="helper-text">Optional. Your coach sees this note.</p>

      <div class="mt-5 flex gap-3">
        <button type="button" class="btn-secondary flex-1" :disabled="saving" @click="emit('cancel')">Go back</button>
        <button type="submit" class="btn-primary flex-1" :disabled="saving">{{ saving ? 'Saving...' : 'Finish' }}</button>
      </div>
    </form>
  </div>
</template>
