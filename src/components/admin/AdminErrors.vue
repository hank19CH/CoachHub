<script setup lang="ts">
/** What has gone wrong in people's browsers. Clear one when it's fixed: if it happens again it returns with a new alert. */
import { onMounted, ref } from 'vue'
import { formatDistanceToNow } from 'date-fns'
import ErrorState from '@/components/ui/ErrorState.vue'
import { adminError, clearError, listErrors, type AppErrorRow } from '@/services/admin'

const emit = defineEmits<{ (e: 'changed'): void }>()
const items = ref<AppErrorRow[]>([])
const loading = ref(true)
const failed = ref(false)
const busyId = ref<string | null>(null)
const error = ref('')

async function load() {
  loading.value = true
  failed.value = false
  try {
    items.value = await listErrors()
  } catch (e) {
    console.error('Error loading errors:', e)
    failed.value = true
  } finally {
    loading.value = false
  }
}
onMounted(load)

async function clear(id: string) {
  busyId.value = id
  error.value = ''
  try {
    await clearError(id)
    items.value = items.value.filter(x => x.id !== id)
    emit('changed')
  } catch (e) {
    error.value = adminError(e)
  } finally {
    busyId.value = null
  }
}
const ago = (at: string) => formatDistanceToNow(new Date(at), { addSuffix: true })
</script>

<template>
  <div class="flex flex-col gap-4">
    <p v-if="error" role="alert" class="text-sm text-red-700 bg-red-50 rounded-lg px-3 py-2">{{ error }}</p>
    <ErrorState v-if="failed" message="The list didn’t load." @retry="load" />
    <p v-else-if="loading" role="status" class="text-sm text-gray-600">Loading…</p>
    <p v-else-if="!items.length" class="text-sm text-gray-700">No errors. You get a notification when a new one appears.</p>
    <template v-else>
      <p class="text-sm text-gray-700">Clear an error once it’s fixed. If it happens again, it comes back and you get a new alert.</p>
      <ul class="bg-white rounded-2xl border border-gray-200 divide-y divide-gray-100">
        <li v-for="x in items" :key="x.id" class="p-4 flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
          <div class="min-w-0 text-sm">
            <p class="font-semibold text-gray-900 break-words">{{ x.message }}</p>
            <p v-if="x.place && x.place !== x.message" class="text-gray-700 break-words">{{ x.place }}</p>
            <p class="text-gray-600 break-words">{{ x.times }} {{ x.times === 1 ? 'time' : 'times' }} on {{ x.path }}, last {{ ago(x.last_seen) }}</p>
          </div>
          <button type="button" class="btn-secondary min-h-[44px] self-start flex-shrink-0" :disabled="busyId === x.id" @click="clear(x.id)">Clear</button>
        </li>
      </ul>
    </template>
  </div>
</template>
