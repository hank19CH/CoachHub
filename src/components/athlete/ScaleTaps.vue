<script setup lang="ts">
/** One question answered with one tap on 1 to max. Tapping the chosen number again clears it. */
defineProps<{ label: string; max: 5 | 10; low: string; high: string }>()
const value = defineModel<number | null>({ required: true })
</script>

<template>
  <fieldset>
    <legend class="label">{{ label }}</legend>
    <div class="grid gap-1.5" :class="max === 10 ? 'grid-cols-5 sm:grid-cols-10' : 'grid-cols-5'">
      <button
        v-for="n in max"
        :key="n"
        type="button"
        class="h-11 rounded-lg border text-sm font-semibold"
        :class="value === n ? 'bg-summit-800 border-summit-800 text-white' : 'bg-white border-gray-300 text-gray-800 hover:bg-gray-50'"
        :aria-pressed="value === n"
        :aria-label="`${n} of ${max}`"
        @click="value = value === n ? null : n"
      >
        {{ n }}
      </button>
    </div>
    <div v-if="low || high" class="mt-1 flex justify-between text-xs text-gray-600"><span>1: {{ low }}</span><span>{{ max }}: {{ high }}</span></div>
  </fieldset>
</template>
