<script setup lang="ts">
/** "How old are you?" We keep only whether they are 18 or over. The database enforces it; see 20270120_adults_only.sql. */
import type { AgeAnswer } from '@/services/eligibility'

/** existing: they already have an account, so the page itself says what happens to it */
defineProps<{ existing?: boolean }>()
const age = defineModel<AgeAnswer>({ required: true })
</script>

<template>
  <div>
    <label for="age" class="label">How old are you?</label>
    <select id="age" v-model="age" class="input" required aria-describedby="age-help">
      <option value="" disabled>Choose one</option>
      <option value="under">Under 18</option>
      <option value="adult">18 or over</option>
    </select>
    <p v-if="age === 'under' && !existing" id="age-help" role="alert" class="mt-2 p-3 bg-peak-50 border border-peak-200 rounded-xl text-sm text-gray-800">
      Sorry, you need to be 18 or over to use CoachHub. No account is made, and nothing you enter here is kept.
    </p>
    <p v-else id="age-help" class="helper-text">We keep only whether you are 18 or over. It isn't shown to anyone.</p>
  </div>
</template>
