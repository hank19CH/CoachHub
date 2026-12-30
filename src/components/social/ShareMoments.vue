<script setup lang="ts">
/** Offers a ready-made post for a recent best or milestone. The athlete edits and posts it, or hides it. */
import { computed, onMounted, ref } from 'vue'
import { getShareMoments } from '@/services/moments'
import { momentTitle, type ShareMoment } from '@/utils/moments'

const HIDDEN_KEY = 'coachhub:hidden-moments'

const moments = ref<ShareMoment[]>([])
const hidden = ref<string[]>([])
const next = computed(() => moments.value.find(m => !hidden.value.includes(m.key)))

onMounted(async () => {
  try { hidden.value = JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? '[]') } catch { /* storage unavailable */ }
  try {
    moments.value = await getShareMoments()
  } catch (e) {
    console.error('Error loading moments to share:', e) // an extra, so the page carries on without it
  }
})

function hide(key: string) {
  hidden.value = [...hidden.value, key].slice(-50)
  try { localStorage.setItem(HIDDEN_KEY, JSON.stringify(hidden.value)) } catch { /* storage unavailable */ }
}
</script>

<template>
  <section v-if="next" class="bg-white border border-gray-200 rounded-2xl p-4">
    <p class="font-semibold text-gray-900">{{ momentTitle(next) }}</p>
    <p class="text-sm text-gray-600 mt-0.5">Want to share it? You can change the words first.</p>
    <div class="flex gap-3 mt-3">
      <router-link :to="{ path: '/create', query: { moment: next.key } }" class="btn-primary">Write a post</router-link>
      <button type="button" class="btn-ghost" @click="hide(next.key)">Not this one</button>
    </div>
  </section>
</template>
