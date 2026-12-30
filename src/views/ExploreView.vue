<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from 'vue'
import FollowButton from '@/components/social/FollowButton.vue'
import PostCard from '@/components/feed/PostCard.vue'
import SuggestedPeople from '@/components/social/SuggestedPeople.vue'
import { getPostsToDiscover, type FeedPost } from '@/services/feed'
import { searchPeople, type PersonResult } from '@/services/social'

const query = ref('')
const results = ref<PersonResult[]>([])
const searching = ref(false)
const searched = ref(false)
const failed = ref(false)

let timer: ReturnType<typeof setTimeout> | undefined
let latest = 0

watch(query, () => {
  clearTimeout(timer)
  latest++
  failed.value = false
  if (query.value.trim().length < 2) {
    results.value = []
    searching.value = false
    searched.value = false
    return
  }
  searching.value = true
  timer = setTimeout(search, 300)
})

async function search() {
  const mine = ++latest // ignore answers that arrive after a newer search
  searching.value = true
  failed.value = false
  try {
    const found = await searchPeople(query.value.trim())
    if (mine === latest) results.value = found
  } catch (e) {
    console.error('Error searching people:', e)
    if (mine === latest) failed.value = true
  } finally {
    if (mine === latest) {
      searching.value = false
      searched.value = true
    }
  }
}

const posts = ref<FeedPost[]>([])
onMounted(async () => {
  try {
    posts.value = await getPostsToDiscover()
  } catch (e) {
    console.error('Error loading posts to discover:', e)
  }
})

onUnmounted(() => clearTimeout(timer))

const roleLabel = { coach: 'Coach', athlete: 'Athlete', follower: '' }
</script>

<template>
  <div class="pb-20">
    <div class="p-4">
      <h1 class="font-display text-2xl font-bold text-gray-900 mb-3">Explore</h1>
      <input
        v-model="query"
        type="search"
        aria-label="Search for people"
        placeholder="Search by name or username"
        autocomplete="off"
        class="w-full border border-gray-300 rounded-xl px-4 py-3 text-base focus:ring-2 focus:ring-summit-500 focus:border-summit-500"
      />
    </div>

    <div v-if="failed" class="px-4 text-center">
      <p class="text-sm text-gray-700 mb-2">Search didn't work.</p>
      <button type="button" class="btn-secondary" @click="search">Try again</button>
    </div>
    <p v-else-if="searching && !results.length" class="px-4 text-sm text-gray-500">Searching…</p>
    <p v-else-if="searched && !results.length" class="px-4 text-sm text-gray-600">Nobody found for “{{ query.trim() }}”.</p>
    <div v-else-if="!results.length" class="space-y-6">
      <router-link to="/coaches" class="mx-4 flex items-center justify-between gap-3 rounded-2xl border border-summit-200 bg-summit-50 px-4 py-3">
        <span>
          <strong class="block text-sm text-summit-900">Find a coach</strong>
          <span class="block text-sm text-gray-700">Search by sport, see what they offer, and apply.</span>
        </span>
        <svg class="w-5 h-5 text-summit-700 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M9 5l7 7-7 7" /></svg>
      </router-link>
      <SuggestedPeople />
      <section v-if="posts.length" aria-labelledby="new-posts" class="px-4">
        <h2 id="new-posts" class="font-display text-lg font-bold text-gray-900 mb-2">Posts from people you don't follow yet</h2>
        <div class="space-y-4">
          <PostCard
            v-for="post in posts"
            :key="post.id"
            :post="post"
            @blocked="id => posts = posts.filter(p => p.author_id !== id)"
          />
        </div>
      </section>
      <p v-else class="px-4 text-sm text-gray-600">Find coaches, athletes and friends to follow.</p>
    </div>

    <ul v-else class="divide-y divide-gray-100">
      <li v-for="p in results" :key="p.id" class="flex items-center gap-3 px-4 py-3">
        <router-link :to="`/profile/${p.username}`" class="flex items-center gap-3 flex-1 min-w-0">
          <img :src="p.avatar_url || '/default-avatar.svg'" alt="" class="w-11 h-11 rounded-full object-cover bg-gray-200" />
          <span class="min-w-0">
            <strong class="block text-sm text-gray-900 truncate">{{ p.display_name }}</strong>
            <span class="block text-xs text-gray-600 truncate">
              @{{ p.username }}<template v-if="roleLabel[p.user_type]"> · {{ roleLabel[p.user_type] }}</template><template v-if="p.is_private"> · Private</template>
            </span>
          </span>
        </router-link>
        <FollowButton :user-id="p.id" :is-private="p.is_private" :initial-status="p.follow_status" size="sm" />
      </li>
    </ul>
  </div>
</template>
