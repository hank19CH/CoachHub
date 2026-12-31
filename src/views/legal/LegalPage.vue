<script setup lang="ts">
/** Shared frame for the terms and privacy pages: plain sections of a heading and paragraphs. */
import { legal, legalIsDraft } from '@/config/legal'

defineProps<{ title: string; sections: { heading: string; text: string[] }[] }>()
</script>

<template>
  <article class="bg-white rounded-2xl shadow-elevated p-6 sm:p-8 text-gray-800">
    <h2 class="font-display text-2xl font-bold text-gray-900">{{ title }}</h2>
    <p class="text-sm text-gray-600 mt-1"><template v-if="legal.operator">{{ legal.appName }} is run by {{ legal.operator }}. </template>Last updated {{ legal.updated }}</p>
    <p v-if="legalIsDraft" class="mt-4 rounded-lg bg-peak-50 border border-peak-200 p-3 text-sm">
      Draft for the test period. {{ legal.operator ? 'Contact details' : 'The operator\'s name and contact details' }} will be added before launch.
    </p>
    <section v-for="s in sections" :key="s.heading" class="mt-6">
      <h3 class="font-semibold text-gray-900">{{ s.heading }}</h3>
      <p v-for="t in s.text" :key="t" class="mt-2 leading-relaxed">{{ t }}</p>
    </section>
    <router-link to="/" class="btn-secondary mt-8">Back</router-link>
  </article>
</template>
