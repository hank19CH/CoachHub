<script setup lang="ts">
/** Shown wherever an athlete joins a coach. A notice, not a choice: coaches can always write notes, and athletes see them all. */
defineProps<{ coachName?: string }>()
</script>

<template>
  <p class="text-sm text-gray-600">{{ coachName || 'Your coach' }} can write training notes about you. You see every one. They may mention how you feel or an injury.</p>
</template>
