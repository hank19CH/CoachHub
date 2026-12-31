<script setup lang="ts">
/** Asks why before suspending, and says what it does. */
import { ref } from 'vue'
import BottomSheet from '@/components/ui/BottomSheet.vue'

defineProps<{ name: string; busy: boolean; error: string; /** Extra line, such as a running subscription */ warning?: string }>()
const emit = defineEmits<{ (e: 'close'): void; (e: 'confirm', reason: string): void }>()
const reason = ref('')
</script>

<template>
  <BottomSheet :title="`Suspend ${name}?`" @close="emit('close')">
    <form class="flex flex-col gap-4" @submit.prevent="emit('confirm', reason.trim())">
      <p class="text-sm text-gray-700">They’re signed out and can’t sign back in. Their profile, posts, comments and store disappear for everyone else. Nothing is deleted, so you can undo it from People.</p>
      <p v-if="warning" class="text-sm text-amber-900 bg-amber-50 rounded-lg px-3 py-2">{{ warning }}</p>
      <div>
        <label class="label" for="suspend-reason">Why (only admins see this)</label>
        <textarea id="suspend-reason" v-model="reason" rows="3" maxlength="500" required class="input" />
      </div>
      <p v-if="error" role="alert" class="text-sm text-red-700 bg-red-50 rounded-lg px-3 py-2">{{ error }}</p>
      <div class="flex gap-3">
        <button type="button" class="btn-secondary flex-1 min-h-[44px]" :disabled="busy" @click="emit('close')">Cancel</button>
        <button type="submit" class="btn flex-1 min-h-[44px] bg-red-700 text-white hover:bg-red-800" :disabled="busy || !reason.trim()">{{ busy ? 'Suspending…' : 'Suspend' }}</button>
      </div>
    </form>
  </BottomSheet>
</template>
