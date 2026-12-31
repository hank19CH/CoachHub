<script setup lang="ts">
/** The coach's private notebook: planning ideas and training theory, newest change first. */
import { computed, onMounted, ref } from 'vue'
import PageHeader from '@/components/ui/PageHeader.vue'
import { fetchNotebook, type NotebookNote } from '@/services/notebook'
import { shareDay } from '@/services/sharing'
import { reportError } from '@/utils/errorReporting'

const notes = ref<NotebookNote[]>([])
const search = ref('')
const loaded = ref(false)
const failed = ref(false)

onMounted(load)
async function load() {
  failed.value = false
  try {
    notes.value = await fetchNotebook()
    loaded.value = true
  } catch (e) {
    reportError(e, 'NotebookView')
    failed.value = true
  }
}
const found = computed(() => {
  const words = search.value.trim().toLowerCase()
  return notes.value.filter(n => `${n.title}\n${n.body}`.toLowerCase().includes(words))
})
</script>

<template>
  <div class="pb-20">
    <PageHeader title="Notebook" show-back back-to="/coach/hub" />
    <div class="max-w-2xl mx-auto p-4 space-y-4">
      <p class="text-sm text-gray-700">Your own notes on planning and training theory. No athlete or other coach can open them. Write anything about an athlete in their training notes, where they can see it.</p>
      <div v-if="failed" class="card p-4 flex items-center justify-between gap-3 text-sm text-gray-700">
        This could not be loaded. <button class="btn-secondary btn-sm" @click="load">Try again</button>
      </div>
      <div v-else-if="!loaded" class="card h-32 animate-pulse bg-gray-100"></div>
      <template v-else>
        <router-link to="/coach/notebook/new" class="btn-primary w-full block text-center">New note</router-link>
        <input v-if="notes.length > 1" v-model="search" type="search" class="input" placeholder="Search your notes" aria-label="Search your notes" />
        <ul v-if="found.length" class="card divide-y divide-gray-100">
          <li v-for="n in found" :key="n.id">
            <router-link :to="`/coach/notebook/${n.id}`" class="p-4 block hover:bg-gray-50">
              <span class="block font-medium text-gray-900 break-words">{{ n.title }}</span>
              <span v-if="n.body" class="block text-sm text-gray-700 line-clamp-2 break-words">{{ n.body }}</span>
              <span class="block text-sm text-gray-600">{{ shareDay(n.updated_at) }}</span>
            </router-link>
          </li>
        </ul>
        <p v-else class="text-sm text-gray-600">{{ notes.length ? 'No notes match.' : 'No notes yet.' }}</p>
      </template>
    </div>
  </div>
</template>
