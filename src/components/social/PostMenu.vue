<script setup lang="ts">
import { ref } from 'vue'
import { useAuthStore } from '@/stores/auth'
import { deletePost } from '@/services/social'
import { updatePost } from '@/services/posts'
import { reportActionError } from '@/utils/errorReporting'
import TopicSelect from '@/components/social/TopicSelect.vue'
import VisibilityPicker from '@/components/social/VisibilityPicker.vue'
import type { FeedPost } from '@/services/feed'

/** "…" button with Edit and Delete, for your own post. SafetyMenu is the one on other people's. */
const props = defineProps<{ post: FeedPost }>()

const emit = defineEmits<{
  (e: 'deleted'): void
  (e: 'edited', changes: Pick<FeedPost, 'content' | 'topic' | 'visibility' | 'edited_at'>): void
}>()

const authStore = useAuthStore()
const step = ref<'closed' | 'menu' | 'edit' | 'delete'>('closed')
const busy = ref(false)
const content = ref('')
const topic = ref<string | null>(null)
const visibility = ref<FeedPost['visibility']>('public')

function startEdit() {
  content.value = props.post.content ?? ''
  topic.value = props.post.topic
  visibility.value = props.post.visibility
  step.value = 'edit'
}

function close() {
  if (!busy.value) step.value = 'closed'
}

async function save() {
  busy.value = true
  const changes = { content: content.value.trim() || null, topic: topic.value, visibility: visibility.value }
  try {
    await updatePost(props.post.id, changes)
    const edited = changes.content !== props.post.content
    emit('edited', { ...changes, edited_at: edited ? new Date().toISOString() : props.post.edited_at })
    step.value = 'closed'
  } catch (e) {
    reportActionError(e, 'edit post')
  } finally {
    busy.value = false
  }
}

async function confirmDelete() {
  if (!authStore.user) return
  busy.value = true
  const deleted = await deletePost(props.post.id, authStore.user.id)
  busy.value = false
  if (!deleted) return reportActionError(new Error('Post not deleted'), 'delete post')
  step.value = 'closed'
  emit('deleted')
}
</script>

<template>
  <button
    type="button"
    class="p-1 text-gray-400 hover:text-gray-700 transition-colors"
    aria-label="More options for your post"
    @click.stop="step = 'menu'"
  >
    <svg xmlns="http://www.w3.org/2000/svg" class="w-5 h-5" viewBox="0 0 24 24" fill="currentColor">
      <circle cx="5" cy="12" r="1.75" /><circle cx="12" cy="12" r="1.75" /><circle cx="19" cy="12" r="1.75" />
    </svg>
  </button>

  <Teleport to="body">
    <div
      v-if="step !== 'closed'"
      class="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50"
      @click.self="close"
      @keydown.esc="close"
    >
      <div
        role="dialog"
        aria-modal="true"
        class="bg-white w-full sm:max-w-sm rounded-t-2xl sm:rounded-2xl p-4 pb-6 max-h-[85vh] overflow-y-auto shadow-xl"
      >
        <div v-if="step === 'menu'" class="space-y-1">
          <button type="button" class="w-full min-h-[48px] px-3 text-left font-medium text-gray-900 rounded-xl hover:bg-gray-50" @click="startEdit">Edit post</button>
          <button type="button" class="w-full min-h-[48px] px-3 text-left font-medium text-red-600 rounded-xl hover:bg-red-50" @click="step = 'delete'">Delete post</button>
          <button type="button" class="w-full min-h-[48px] px-3 text-left text-gray-600 rounded-xl hover:bg-gray-50" @click="close">Cancel</button>
        </div>

        <form v-else-if="step === 'edit'" class="space-y-4" @submit.prevent="save">
          <h3 class="text-lg font-semibold text-gray-900">Edit post</h3>
          <textarea v-model="content" rows="4" aria-label="Caption" placeholder="Write a caption..." class="input w-full text-base"></textarea>
          <TopicSelect v-model="topic" />
          <VisibilityPicker v-model="visibility" />
          <div class="flex gap-3">
            <button type="button" class="flex-1 btn-secondary" :disabled="busy" @click="close">Cancel</button>
            <button type="submit" class="flex-1 btn-primary" :disabled="busy || (!content.trim() && !post.media.length)">
              {{ busy ? 'Saving…' : 'Save' }}
            </button>
          </div>
        </form>

        <div v-else>
          <h3 class="text-lg font-semibold text-gray-900 mb-2">Delete this post?</h3>
          <p class="text-sm text-gray-600 mb-4">Its likes and comments go too. This can't be undone.</p>
          <div class="flex gap-3">
            <button type="button" class="flex-1 btn-secondary" :disabled="busy" @click="close">Cancel</button>
            <button type="button" class="flex-1 btn bg-red-600 text-white hover:bg-red-700" :disabled="busy" @click="confirmDelete">
              {{ busy ? 'Deleting…' : 'Delete' }}
            </button>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>
