<script setup lang="ts">
import { TOPICS, TOPIC_GROUPS } from '@/config/topics'

const chosen = defineModel<string[]>({ required: true })

function toggle(value: string) {
  chosen.value = chosen.value.includes(value) ? chosen.value.filter(t => t !== value) : [...chosen.value, value]
}
</script>

<template>
  <div class="space-y-5">
    <fieldset v-for="group in TOPIC_GROUPS" :key="group">
      <legend class="text-sm font-semibold text-gray-700 mb-2">{{ group }}</legend>
      <div class="flex flex-wrap gap-2">
        <button
          v-for="t in TOPICS.filter(t => t.group === group)"
          :key="t.value"
          type="button"
          :aria-pressed="chosen.includes(t.value)"
          class="min-h-[44px] px-4 rounded-full text-sm font-medium border transition-colors"
          :class="chosen.includes(t.value)
            ? 'bg-summit-800 border-summit-800 text-white'
            : 'bg-white border-gray-300 text-gray-700 hover:bg-gray-50'"
          @click="toggle(t.value)"
        >{{ t.label }}</button>
      </div>
    </fieldset>
  </div>
</template>
