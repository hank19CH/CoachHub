<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { getPostComments, addComment, deleteComment } from '@/services/social'
import { getPost, type FeedPost } from '@/services/feed'
import PostCard from '@/components/feed/PostCard.vue'
import PostSkeleton from '@/components/feed/PostSkeleton.vue'
import CommentsList from '@/components/social/CommentsList.vue'
import CommentInput from '@/components/social/CommentInput.vue'
import type { CommentWithAuthor } from '@/components/social/CommentsList.vue'
import ErrorState from '@/components/ui/ErrorState.vue'
import PageHeader from '@/components/ui/PageHeader.vue'
import { threadComments } from '@/utils/comments'
import { reportActionError } from '@/utils/errorReporting'

const route = useRoute()
const router = useRouter()
const authStore = useAuthStore()

const post = ref<FeedPost | null>(null)
const comments = ref<CommentWithAuthor[]>([])
const loading = ref(true)
const failed = ref(false)
const commentsLoading = ref(true)
const submittingComment = ref(false)
const replyingTo = ref<CommentWithAuthor | null>(null)

const postId = computed(() => route.params.id as string)
const visibleComments = computed(() => threadComments(comments.value).reduce((n, t) => n + 1 + t.replies.length, 0))

onMounted(load)

async function load() {
  loading.value = true
  failed.value = false
  try {
    post.value = await getPost(postId.value)
    if (!post.value) {
      router.replace('/404')
      return
    }
  } catch (e) {
    console.error('Error loading post:', e)
    failed.value = true
    return
  } finally {
    loading.value = false
  }
  comments.value = await getPostComments(postId.value) as CommentWithAuthor[]
  commentsLoading.value = false
}

async function handleAddComment(content: string) {
  if (!authStore.user) return
  submittingComment.value = true
  const result = await addComment(postId.value, authStore.user.id, content, replyingTo.value?.id)
  if (result) {
    comments.value.push(result as CommentWithAuthor)
    replyingTo.value = null
  }
  submittingComment.value = false
}

async function handleDeleteComment(commentId: string) {
  if (await deleteComment(commentId, postId.value)) {
    // Its replies went with it: threadComments leaves out replies whose parent is gone
    comments.value = comments.value.filter(c => c.id !== commentId)
    if (replyingTo.value?.id === commentId) replyingTo.value = null
  } else {
    reportActionError(new Error('Comment not deleted'), 'delete comment')
  }
}

function handleBlocked(userId: string) {
  if (post.value?.author_id === userId) {
    router.replace('/')
  } else {
    comments.value = comments.value.filter(c => c.author_id !== userId)
  }
}
</script>

<template>
  <div class="pb-20">
    <PageHeader title="Post" show-back />

    <PostSkeleton v-if="loading" class="m-4" />
    <ErrorState v-else-if="failed" message="Couldn't load this post" @retry="load" />

    <template v-else-if="post">
      <PostCard :post="post" detail @deleted="router.replace('/profile')" @blocked="handleBlocked" />

      <section class="border-t border-gray-100" aria-labelledby="comments-heading">
        <h2 id="comments-heading" class="px-4 py-3 font-semibold text-sm text-gray-900">
          Comments
          <span v-if="visibleComments > 0" class="text-gray-400 font-normal">({{ visibleComments }})</span>
        </h2>

        <CommentsList
          :comments="comments"
          :loading="commentsLoading"
          @delete="handleDeleteComment"
          @blocked="handleBlocked"
          @reply="replyingTo = $event"
        />

        <CommentInput
          :loading="submittingComment"
          :replying-to="replyingTo"
          @submit="handleAddComment"
          @cancel-reply="replyingTo = null"
        />
      </section>
    </template>
  </div>
</template>
