<script setup lang="ts">
import { TOPICS, TOPIC_GROUPS } from '@/config/topics'

const topic = defineModel<string | null>({ required: true })
</script>

<template>
  <label class="block text-sm font-medium text-gray-700">
    What is it about? <span class="font-normal text-gray-500">(optional)</span>
    <select v-model="topic" class="input w-full mt-2 text-base font-normal">
      <option :value="null">No topic</option>
      <optgroup v-for="group in TOPIC_GROUPS" :key="group" :label="group">
        <option v-for="t in TOPICS.filter(t => t.group === group)" :key="t.value" :value="t.value">{{ t.label }}</option>
      </optgroup>
    </select>
  </label>
</template>
