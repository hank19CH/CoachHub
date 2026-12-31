<script setup lang="ts">
/** One document, closed until tapped. The file is fetched on opening and dropped on closing. The slot holds what its reader can do with it. */
import { onUnmounted, ref } from 'vue'
import { documentDay, openFile, type AthleteDocument } from '@/services/documents'
import { reportError } from '@/utils/errorReporting'

const props = defineProps<{ doc: AthleteDocument }>()
const url = ref('')
const failed = ref(false)
let open = false

async function toggle(e: Event) {
  open = (e.target as HTMLDetailsElement).open
  if (!open) return drop()
  if (!props.doc.file_path || url.value) return
  failed.value = false
  try {
    const next = URL.createObjectURL(await openFile(props.doc))
    if (open && !url.value) url.value = next
    else URL.revokeObjectURL(next) // closed, or opened twice, while it loaded
  } catch (err) {
    reportError(err, 'DocumentCard')
    failed.value = true
  }
}
function drop() {
  if (url.value) URL.revokeObjectURL(url.value)
  url.value = ''
}
onUnmounted(() => { open = false; drop() })
</script>

<template>
  <details class="card p-4" @toggle="toggle">
    <summary class="cursor-pointer min-h-[28px]">
      <span class="font-medium text-gray-900 break-words">{{ doc.title }}</span>
      <span class="block text-sm text-gray-600">{{ documentDay(doc.dated) }}<slot name="status" /></span>
    </summary>
    <div class="mt-4 space-y-4">
      <template v-if="doc.file_path">
        <p v-if="failed" role="alert" class="text-sm text-red-700">The file could not be opened. Close this and try again.</p>
        <div v-else-if="!url" class="h-24 rounded-xl animate-pulse bg-gray-100"></div>
        <a v-else-if="doc.file_type === 'application/pdf'" :href="url" target="_blank" class="btn-secondary w-full block text-center">Open the PDF</a>
        <a v-else :href="url" target="_blank" :aria-label="`Open ${doc.title} full size`"><img :src="url" :alt="doc.title" class="w-full rounded-xl border border-gray-200" /></a>
      </template>
      <p v-if="doc.body" class="text-sm text-gray-800 whitespace-pre-line break-words">{{ doc.body }}</p>
      <slot />
    </div>
  </details>
</template>
