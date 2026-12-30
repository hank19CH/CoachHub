<script setup lang="ts">
import { ref, onMounted, onUnmounted } from 'vue'
import { useAuthStore } from '@/stores/auth'
import PostCard from '@/components/feed/PostCard.vue'
import PostSkeleton from '@/components/feed/PostSkeleton.vue'
import { getFollowing, getForYou, type FeedPost } from '@/services/feed'
import { getInterests } from '@/services/social'

const INTERESTS_HIDDEN_KEY = 'coachhub:interests-prompt-hidden'

const authStore = useAuthStore()

const posts = ref<FeedPost[]>([])
const loading = ref(true)
const loadingMore = ref(false)
const error = ref<string | null>(null)
const next = ref<number | null>(0)
const feedFilter = ref<'all' | 'following'>('all')
const askInterests = ref(false)
let latest = 0

onMounted(async () => {
  window.addEventListener('scroll', handleScroll)
  await Promise.all([fetchPosts(), checkInterests()])
})

onUnmounted(() => {
  window.removeEventListener('scroll', handleScroll)
})

async function checkInterests() {
  try {
    if (!authStore.user || localStorage.getItem(INTERESTS_HIDDEN_KEY)) return
    askInterests.value = (await getInterests(authStore.user.id)).length === 0
  } catch (e) {
    console.error('Error checking interests:', e)
  }
}

function hideInterestsPrompt() {
  askInterests.value = false
  try { localStorage.setItem(INTERESTS_HIDDEN_KEY, '1') } catch { /* storage unavailable */ }
}

async function switchFilter(filter: 'all' | 'following') {
  if (feedFilter.value === filter) return
  feedFilter.value = filter
  await fetchPosts()
}

async function fetchPosts(append = false) {
  const mine = ++latest // ignore answers for a tab that is no longer open
  if (!append) {
    loading.value = true
    error.value = null
    next.value = 0
  }
  try {
    const skip = next.value ?? 0
    const page = feedFilter.value === 'following' && authStore.user
      ? await getFollowing(authStore.user.id, skip)
      : await getForYou(skip)
    if (mine !== latest) return
    // New posts and likes shift the order between pages, so a post can come up twice
    const shown = new Set(append ? posts.value.map(p => p.id) : [])
    const fresh = page.posts.filter(p => !shown.has(p.id))
    posts.value = append ? [...posts.value, ...fresh] : fresh
    next.value = page.next
  } catch (e) {
    if (mine !== latest) return
    console.error('Error fetching posts:', e)
    if (append) next.value = null
    else error.value = e instanceof Error ? e.message : 'Failed to load posts'
  } finally {
    if (mine === latest) {
      loading.value = false
      loadingMore.value = false
    }
  }
}

async function handleRefresh() {
  await fetchPosts()
}

function handlePostDeleted(postId: string) {
  posts.value = posts.value.filter(p => p.id !== postId)
}

function removeAuthor(userId: string) {
  posts.value = posts.value.filter(p => p.author_id !== userId)
}

function handleScroll() {
  if (loading.value || loadingMore.value || next.value === null) return

  const scrollBottom = window.innerHeight + window.scrollY
  const docHeight = document.documentElement.scrollHeight

  if (docHeight - scrollBottom < 400) {
    loadingMore.value = true
    fetchPosts(true)
  }
}
</script>

<template>
  <div class="min-h-full">
    <!-- Feed filter tabs -->
    <div class="sticky top-0 bg-white/90 backdrop-blur-sm z-10 border-b border-gray-100">
      <div class="flex">
        <button
          @click="switchFilter('all')"
          class="flex-1 py-3 text-sm font-medium text-center transition-colors border-b-2"
          :class="feedFilter === 'all'
            ? 'text-summit-800 border-summit-800'
            : 'text-gray-500 border-transparent hover:text-gray-700'"
        >
          For You
        </button>
        <button
          @click="switchFilter('following')"
          class="flex-1 py-3 text-sm font-medium text-center transition-colors border-b-2"
          :class="feedFilter === 'following'
            ? 'text-summit-800 border-summit-800'
            : 'text-gray-500 border-transparent hover:text-gray-700'"
        >
          Following
        </button>
      </div>
    </div>

    <section v-if="askInterests && feedFilter === 'all'" class="m-4 bg-summit-50 rounded-2xl p-4">
      <p class="font-semibold text-gray-900">What are you into?</p>
      <p class="text-sm text-gray-600 mt-0.5">Pick a few sports and topics and we'll show you more of them.</p>
      <div class="flex gap-3 mt-3">
        <router-link to="/interests" class="btn-primary">Choose</router-link>
        <button type="button" class="btn-ghost" @click="hideInterestsPrompt">Not now</button>
      </div>
    </section>

    <!-- Welcome message for empty feed -->
    <div
      v-if="!loading && !error && posts.length === 0"
      class="p-6 text-center"
    >
      <div class="w-24 h-24 mx-auto mb-6 rounded-full bg-summit-100 flex items-center justify-center">
        <svg xmlns="http://www.w3.org/2000/svg" class="w-12 h-12 text-summit-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.5">
          <path stroke-linecap="round" stroke-linejoin="round" d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z" />
        </svg>
      </div>

      <h2 class="font-display text-2xl font-bold text-gray-900 mb-2">
        <template v-if="feedFilter === 'following'">
          Follow people to see their posts
        </template>
        <template v-else>
          Welcome to CoachHub, {{ authStore.displayName }}!
        </template>
      </h2>

      <p class="text-gray-600 mb-6 max-w-sm mx-auto">
        <template v-if="feedFilter === 'following'">
          When you follow coaches and athletes, their posts will show up here.
        </template>
        <template v-else>
          Your feed is empty. Start by following coaches and athletes, or create your first post.
        </template>
      </p>

      <div class="flex flex-col sm:flex-row gap-3 justify-center">
        <router-link to="/explore" class="btn-primary">
          <svg xmlns="http://www.w3.org/2000/svg" class="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
            <path stroke-linecap="round" stroke-linejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
          </svg>
          Explore
        </router-link>
        <router-link to="/create" class="btn-secondary">
          <svg xmlns="http://www.w3.org/2000/svg" class="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
            <path stroke-linecap="round" stroke-linejoin="round" d="M12 4v16m8-8H4" />
          </svg>
          Create Post
        </router-link>
      </div>
    </div>

    <!-- Loading skeletons -->
    <div v-else-if="loading" class="space-y-4 p-4">
      <PostSkeleton v-for="i in 3" :key="i" />
    </div>

    <!-- Error state -->
    <div v-else-if="error" class="p-6 text-center">
      <div class="w-16 h-16 mx-auto mb-4 rounded-full bg-red-100 flex items-center justify-center">
        <svg xmlns="http://www.w3.org/2000/svg" class="w-8 h-8 text-red-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
          <path stroke-linecap="round" stroke-linejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
        </svg>
      </div>
      <p class="text-gray-900 font-medium mb-2">Something went wrong</p>
      <p class="text-gray-600 text-sm mb-4">{{ error }}</p>
      <button @click="handleRefresh" class="btn-primary">
        Try Again
      </button>
    </div>

    <!-- Posts feed -->
    <div v-else class="pb-4">
      <!-- Pull to refresh hint -->
      <div class="text-center py-3 text-gray-400 text-sm">
        <button @click="handleRefresh" class="hover:text-gray-600 transition-colors">
          Pull to refresh
        </button>
      </div>

      <!-- Post cards -->
      <TransitionGroup name="feed" tag="div" class="space-y-4 px-4">
        <PostCard
          v-for="post in posts"
          :key="post.id"
          :post="post"
          @deleted="handlePostDeleted"
          @blocked="removeAuthor"
        />
      </TransitionGroup>

      <!-- Loading more indicator -->
      <div v-if="loadingMore" class="flex justify-center py-6">
        <div class="animate-spin rounded-full h-8 w-8 border-b-2 border-summit-600"></div>
      </div>

      <!-- End of feed -->
      <div v-else-if="next === null && posts.length > 0" class="text-center py-8 text-gray-400 text-sm">
        You're all caught up!
      </div>
    </div>
  </div>
</template>

<style scoped>
.feed-enter-active,
.feed-leave-active {
  transition: all 0.3s ease;
}
.feed-enter-from {
  opacity: 0;
  transform: translateY(20px);
}
.feed-leave-to {
  opacity: 0;
  transform: translateX(-20px);
}
</style>
