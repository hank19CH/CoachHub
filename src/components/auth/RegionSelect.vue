<script setup lang="ts">
/** "Where do you live?" The list, and which places we don't serve, come from the `regions` table. */
import { computed, onMounted, ref, watch } from 'vue'
import { fetchRegions, type Region } from '@/services/eligibility'

/** existing: they already have an account, so the page itself says what happens to it */
defineProps<{ existing?: boolean }>()
const code = defineModel<string>({ required: true })
const blocked = defineModel<boolean>('blocked', { default: false })

const regions = ref<Region[]>([])
const failed = ref(false)
const picked = computed(() => regions.value.find(r => r.code === code.value))
watch(picked, r => { blocked.value = !!r?.blocked })

async function load() {
  failed.value = false
  try {
    regions.value = await fetchRegions()
  } catch (e) {
    console.error('Error loading regions:', e)
    failed.value = true
  }
}
onMounted(load)
</script>

<template>
  <div>
    <label for="region" class="label">Where do you live?</label>
    <select id="region" v-model="code" class="input" required aria-describedby="region-help">
      <option value="" disabled>Choose your US state, or outside the US</option>
      <option v-for="r in regions" :key="r.code" :value="r.code">{{ r.name }}</option>
    </select>
    <p v-if="failed" role="alert" class="error-text">
      The list didn't load. <button type="button" class="underline" @click="load">Try again</button>
    </p>
    <p v-else-if="blocked && !existing" id="region-help" role="alert" class="mt-2 p-3 bg-peak-50 border border-peak-200 rounded-xl text-sm text-gray-800">
      Sorry, CoachHub isn't available to people who live in {{ picked?.name }}. No account is made, and nothing you enter here is kept.
    </p>
    <p v-else id="region-help" class="helper-text">Where your home is, even if you're away right now. It isn't shown to anyone.</p>
  </div>
</template>
