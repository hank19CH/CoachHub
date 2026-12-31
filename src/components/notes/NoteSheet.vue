<script setup lang="ts">
/** The form for a new training note. The slot says who will see it. */
import { ref } from 'vue'
import BottomSheet from '@/components/ui/BottomSheet.vue'
import { NOTE_MAX } from '@/services/notes'

defineProps<{ title: string; action: string; busy: boolean; error: string }>()
const emit = defineEmits<{ (e: 'save', body: string): void; (e: 'close'): void }>()
const body = ref('')
</script>

<template>
  <BottomSheet :title="title" @close="emit('close')">
    <form class="space-y-4" @submit.prevent="emit('save', body)">
      <div>
        <label for="note-body" class="label">Note</label>
        <textarea id="note-body" v-model="body" required rows="5" :maxlength="NOTE_MAX" class="input"></textarea>
      </div>
      <slot />
      <p v-if="error" role="alert" class="text-sm text-red-700">{{ error }}</p>
      <button type="submit" class="btn-primary w-full" :disabled="busy || !body.trim()">{{ busy ? 'Saving...' : action }}</button>
    </form>
  </BottomSheet>
</template>
