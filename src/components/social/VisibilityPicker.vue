<script setup lang="ts">
const visibility = defineModel<'public' | 'followers' | 'private'>({ required: true })

const OPTIONS = [
  { value: 'public', label: 'Everyone', icon: '🌍' },
  { value: 'followers', label: 'Followers', icon: '👥' },
  { value: 'private', label: 'Only me', icon: '🔒' },
] as const
</script>

<template>
  <fieldset>
    <legend class="block text-sm font-medium text-gray-700 mb-2">Who can see this?</legend>
    <div class="flex gap-2">
      <button
        v-for="opt in OPTIONS"
        :key="opt.value"
        type="button"
        :aria-pressed="visibility === opt.value"
        class="flex-1 py-2.5 px-3 rounded-lg text-sm font-medium text-center border transition-colors"
        :class="visibility === opt.value
          ? 'border-summit-500 bg-summit-50 text-summit-700'
          : 'border-gray-200 text-gray-600 hover:bg-gray-50'"
        @click="visibility = opt.value"
      >
        <span class="block text-lg mb-0.5">{{ opt.icon }}</span>
        {{ opt.label }}
      </button>
    </div>
  </fieldset>
</template>
