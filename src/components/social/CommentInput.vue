<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useAuthStore } from '@/stores/auth'
import type { CommentWithAuthor } from '@/components/social/CommentsList.vue'

const props = defineProps<{
  loading?: boolean
  replyingTo?: CommentWithAuthor | null
}>()

const emit = defineEmits<{
  (e: 'submit', content: string): void
  (e: 'cancel-reply'): void
}>()

const authStore = useAuthStore()
const content = ref('')
const input = ref<HTMLInputElement>()
const replyName = computed(() => props.replyingTo?.author.username || props.replyingTo?.author.display_name)

watch(() => props.replyingTo, comment => { if (comment) input.value?.focus() })

function handleSubmit() {
  const trimmed = content.value.trim()
  if (!trimmed) return
  emit('submit', trimmed)
  content.value = ''
}

const initials = authStore.profile?.display_name
  ?.split(' ')
  .map((n: string) => n[0])
  .join('')
  .toUpperCase()
  .slice(0, 2) ?? '?'
</script>

<template>
  <p v-if="replyingTo" class="flex items-center justify-between px-4 pt-2 text-sm text-gray-600">
    <span>Replying to {{ replyName }}</span>
    <button type="button" class="font-medium text-gray-500 min-h-[32px]" @click="emit('cancel-reply')">Cancel</button>
  </p>
  <div class="flex items-start gap-3 px-4 py-3 border-t border-gray-100">
    <!-- User avatar -->
    <img
      v-if="authStore.avatarUrl"
      :src="authStore.avatarUrl"
      class="w-8 h-8 rounded-full object-cover flex-shrink-0"
      alt="You"
    />
    <div
      v-else
      class="w-8 h-8 rounded-full bg-gradient-to-br from-summit-600 to-summit-800 flex items-center justify-center text-white font-semibold text-xs flex-shrink-0"
    >
      {{ initials }}
    </div>

    <!-- Input -->
    <form @submit.prevent="handleSubmit" class="flex-1 flex items-center gap-2">
      <input
        ref="input"
        v-model="content"
        type="text"
        :placeholder="replyingTo ? 'Write a reply...' : 'Add a comment...'"
        aria-label="Comment"
        class="flex-1 bg-transparent text-sm text-gray-900 placeholder-gray-400 outline-none"
        :disabled="loading"
        maxlength="500"
      />
      <button
        type="submit"
        class="text-sm font-semibold text-summit-700 hover:text-summit-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        :disabled="!content.trim() || loading"
      >
        Post
      </button>
    </form>
  </div>
</template>
