<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { supabase } from '@/lib/supabase'
import { getStreak } from '@/utils/streaks'
import type { Profile, CoachProfile, UserStreak } from '@/types/database'
import PostCard from '@/components/feed/PostCard.vue'
import PostSkeleton from '@/components/feed/PostSkeleton.vue'
import SafetyMenu from '@/components/social/SafetyMenu.vue'
import FollowButton from '@/components/social/FollowButton.vue'
import { getAccountCard, type AccountCard } from '@/services/social'
import { getOrCreateConversation } from '@/services/messages'

const startingConversation = ref(false)

const route = useRoute()
const router = useRouter()
const authStore = useAuthStore()

const profile = ref<Profile | null>(null)
/** A private account we don't follow: only its name and photo are visible */
const lockedAccount = ref<AccountCard | null>(null)
const coachInfo = ref<CoachProfile | null>(null)
const streak = ref<UserStreak | null>(null)
const posts = ref<any[]>([])
const postsLoading = ref(false)
const postCount = ref(0)
const followerCount = ref(0)
const followingCount = ref(0)
const loading = ref(true)
const loadError = ref<string | null>(null)

const isOwnProfile = computed(() => {
  if (!route.params.username) return true
  return route.params.username === authStore.profile?.username
})

const displayProfile = computed(() => {
  return isOwnProfile.value ? authStore.profile : profile.value
})

const initials = computed(() => {
  if (!displayProfile.value) return '?'
  return displayProfile.value.display_name
    .split(' ')
    .map(n => n[0])
    .join('')
    .toUpperCase()
    .slice(0, 2)
})

async function retryLoad() {
  if (!isOwnProfile.value && route.params.username) {
    await fetchProfile(route.params.username as string)
  } else {
    loading.value = true
    loadError.value = null
    try {
      if (authStore.isCoach && authStore.user) {
        await fetchCoachInfo(authStore.user.id)
      }
      if (authStore.user) {
        await loadProfileData(authStore.user.id)
      }
    } catch (e: any) {
      loadError.value = e?.message || 'Failed to load profile'
    } finally {
      loading.value = false
    }
  }
}

onMounted(async () => {
  if (!isOwnProfile.value && route.params.username) {
    await fetchProfile(route.params.username as string)
  } else {
    loading.value = false
    try {
      if (authStore.isCoach && authStore.user) {
        await fetchCoachInfo(authStore.user.id)
      }
      if (authStore.user) {
        await loadProfileData(authStore.user.id)
      }
    } catch (e: any) {
      loadError.value = e?.message || 'Failed to load profile data'
    }
  }
})

async function fetchProfile(username: string) {
  try {
    loading.value = true
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('username', username)
      .maybeSingle() as { data: Profile | null; error: any }

    if (error) throw error
    if (!data) {
      lockedAccount.value = await getAccountCard(username)
      if (!lockedAccount.value) throw new Error('Profile not found')
      return
    }
    profile.value = data

    if (data.user_type === 'coach') {
      await fetchCoachInfo(data.id)
    }

    await loadProfileData(data.id)
  } catch (e) {
    console.error('Error fetching profile:', e)
    router.push('/404')
  } finally {
    loading.value = false
  }
}

async function fetchCoachInfo(userId: string) {
  try {
    const { data, error } = await supabase
      .from('coach_profiles')
      .select('*')
      .eq('id', userId)
      .single()

    if (error) throw error
    coachInfo.value = data
  } catch (e) {
    console.error('Error fetching coach info:', e)
  }
}

async function loadProfileData(userId: string) {
  const [streakData, , postCountData, followerData, followingData] = await Promise.all([
    getStreak(userId),
    loadPosts(userId),
    supabase.from('posts').select('id', { count: 'exact', head: true }).eq('author_id', userId),
    supabase.from('follows').select('id', { count: 'exact', head: true }).eq('following_id', userId).eq('status', 'active'),
    supabase.from('follows').select('id', { count: 'exact', head: true }).eq('follower_id', userId).eq('status', 'active'),
  ])

  streak.value = streakData
  postCount.value = postCountData.count || 0
  followerCount.value = followerData.count || 0
  followingCount.value = followingData.count || 0
}

function handleFollowChange(following: boolean) {
  if (following) {
    followerCount.value++
  } else {
    followerCount.value = Math.max(0, followerCount.value - 1)
  }
}

function handlePostDeleted(postId: string) {
  posts.value = posts.value.filter(p => p.id !== postId)
  postCount.value = Math.max(0, postCount.value - 1)
}

async function startConversation() {
  if (!authStore.user || !displayProfile.value || startingConversation.value) return
  startingConversation.value = true
  try {
    const conversation = await getOrCreateConversation(authStore.user.id, displayProfile.value.id)
    router.push(`/messages/${conversation.id}`)
  } catch (e) {
    console.error('Error starting conversation:', e)
  } finally {
    startingConversation.value = false
  }
}

async function loadPosts(userId: string) {
  postsLoading.value = true
  try {
    let query = supabase
      .from('posts')
      .select(`
        *,
        author:profiles!author_id(*),
        media:post_media(*),
        workout_completion:workout_completions!posts_workout_completion_id_fkey(
          id, duration_minutes, overall_rpe, has_pb, completed_at,
          shared_exercise_ids, share_settings,
          assignment:workout_assignments!workout_completions_assignment_id_fkey(
            workout:workouts!workout_assignments_workout_id_fkey(id, name, description)
          )
        )
      `)
      .eq('author_id', userId)
      .order('created_at', { ascending: false })
      .limit(20)

    // Only filter by visibility when viewing someone else's profile
    if (!isOwnProfile.value) {
      // The database hides followers-only posts from anyone who doesn't follow them
      query = query.in('visibility', ['public', 'followers'])
    }

    const { data } = await query

    // Normalize relations: untyped supabase returns single FK relations as arrays
    const fetchedPosts: any[] = (data || []).map((post: any) => {
      const author = Array.isArray(post.author) ? post.author[0] : post.author
      const media = post.media || []
      let wc = Array.isArray(post.workout_completion)
        ? post.workout_completion[0] ?? null
        : post.workout_completion ?? null

      if (wc) {
        const assignment = Array.isArray(wc.assignment) ? wc.assignment[0] ?? null : wc.assignment ?? null
        if (assignment) {
          assignment.workout = Array.isArray(assignment.workout) ? assignment.workout[0] ?? null : assignment.workout ?? null
        }
        wc = { ...wc, assignment }
      }

      return { ...post, author, media, workout_completion: wc }
    })

    const workoutPosts = fetchedPosts.filter(
      (p: any) => p.post_type === 'workout' && p.workout_completion
    )
    if (workoutPosts.length > 0) {
      const completionIds = workoutPosts.map((p: any) => p.workout_completion.id)
      const { data: exerciseResults } = await supabase
        .from('exercise_results')
        .select(`
          id, completion_id, is_pb,
          exercise:exercises!exercise_results_exercise_id_fkey(
            id, name, sets, reps, weight_kg, duration_seconds, distance_meters
          )
        `)
        .in('completion_id', completionIds)

      if (exerciseResults) {
        // Normalize exercise relation (may be array from untyped client)
        for (const er of exerciseResults as any[]) {
          if (Array.isArray(er.exercise)) {
            er.exercise = er.exercise[0] ?? null
          }
        }

        const resultsByCompletion = new Map<string, any[]>()
        for (const er of exerciseResults as any[]) {
          const list = resultsByCompletion.get(er.completion_id) || []
          list.push(er)
          resultsByCompletion.set(er.completion_id, list)
        }
        for (const post of fetchedPosts) {
          if (post.workout_completion) {
            const sharedIds = post.workout_completion.shared_exercise_ids as string[] | null
            let results = resultsByCompletion.get(post.workout_completion.id) || []
            if (sharedIds && sharedIds.length > 0) {
              results = results.filter((er: any) => sharedIds.includes(er.exercise?.id))
            }
            post.workout_completion.exercise_results = results
          }
        }
      }
    }

    posts.value = fetchedPosts
  } catch (e) {
    console.error('Error loading posts:', e)
  } finally {
    postsLoading.value = false
  }
}
</script>

<template>
  <div v-if="loading" class="p-6 text-center">
    <div class="animate-pulse space-y-4">
      <div class="w-24 h-24 mx-auto rounded-full bg-gray-200"></div>
      <div class="h-6 w-32 mx-auto bg-gray-200 rounded"></div>
      <div class="h-4 w-24 mx-auto bg-gray-200 rounded"></div>
    </div>
  </div>

  <div v-else-if="loadError" class="p-6 text-center">
    <div class="w-16 h-16 mx-auto mb-4 rounded-full bg-red-100 flex items-center justify-center">
      <svg xmlns="http://www.w3.org/2000/svg" class="w-8 h-8 text-red-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
        <path stroke-linecap="round" stroke-linejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
      </svg>
    </div>
    <p class="text-gray-900 font-medium mb-2">Couldn't load profile</p>
    <p class="text-gray-600 text-sm mb-4">{{ loadError }}</p>
    <button @click="retryLoad" class="btn-primary">Try Again</button>
  </div>

  <div v-else-if="lockedAccount" class="p-6 text-center">
    <div v-if="!isOwnProfile" class="flex justify-end">
      <SafetyMenu
        target="profile"
        :target-id="lockedAccount.id"
        :user-id="lockedAccount.id"
        :username="lockedAccount.username"
        @blocked="router.replace('/')"
      />
    </div>
    <img
      :src="lockedAccount.avatar_url || '/default-avatar.svg'"
      :alt="lockedAccount.display_name"
      class="w-24 h-24 mx-auto mb-4 rounded-full object-cover bg-gray-200"
    />
    <h1 class="font-display text-2xl font-bold text-gray-900">{{ lockedAccount.display_name }}</h1>
    <p class="text-gray-500 mb-4">@{{ lockedAccount.username }}</p>
    <FollowButton :user-id="lockedAccount.id" is-private />
    <p class="mt-6 font-medium text-gray-900">This account is private</p>
    <p class="text-sm text-gray-600">Send a follow request to see their posts.</p>
  </div>

  <div v-else-if="displayProfile" class="pb-20">
    <!-- Settings gear (own profile only) -->
    <div v-if="isOwnProfile" class="flex justify-end px-4 pt-3">
      <router-link
        to="/settings"
        class="p-2 rounded-lg hover:bg-gray-100 transition-colors text-gray-500"
        aria-label="Settings"
      >
        <svg xmlns="http://www.w3.org/2000/svg" class="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
          <path stroke-linecap="round" stroke-linejoin="round" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.066 2.573c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.573 1.066c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.066-2.573c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
          <path stroke-linecap="round" stroke-linejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
        </svg>
      </router-link>
    </div>

    <div v-if="!isOwnProfile" class="flex justify-end px-4 pt-3">
      <SafetyMenu
        target="profile"
        :target-id="displayProfile.id"
        :user-id="displayProfile.id"
        :username="displayProfile.username"
        @blocked="router.replace('/')"
      />
    </div>

    <!-- Profile Header -->
    <div class="p-6 pt-2 text-center">
      <!-- Avatar -->
      <div class="w-24 h-24 mx-auto mb-4">
        <img
          v-if="displayProfile.avatar_url"
          :src="displayProfile.avatar_url"
          :alt="displayProfile.display_name"
          class="w-full h-full rounded-full object-cover ring-4 ring-white shadow-lg"
        />
        <div
          v-else
          class="w-full h-full rounded-full bg-gradient-to-br from-summit-600 to-summit-800 flex items-center justify-center text-white font-bold text-2xl ring-4 ring-white shadow-lg"
        >
          {{ initials }}
        </div>
      </div>

      <!-- Name & username -->
      <h1 class="font-display text-2xl font-bold text-gray-900">
        {{ displayProfile.display_name }}
      </h1>
      <p class="text-gray-500">@{{ displayProfile.username }}</p>

      <!-- User type badge -->
      <div class="mt-2">
        <span
          class="badge"
          :class="{
            'badge-coach': displayProfile.user_type === 'coach',
            'bg-blue-100 text-blue-700': displayProfile.user_type === 'athlete',
            'bg-gray-100 text-gray-700': displayProfile.user_type === 'follower'
          }"
        >
          {{ displayProfile.user_type.charAt(0).toUpperCase() + displayProfile.user_type.slice(1) }}
        </span>
      </div>

      <!-- Streak display -->
      <div v-if="streak && streak.current_streak > 0" class="mt-3 inline-flex items-center gap-2 px-4 py-2 bg-valencia-50 border border-valencia-200 rounded-full">
        <span class="text-valencia-600 text-lg">&#x1F525;</span>
        <span class="font-semibold text-valencia-700">{{ streak.current_streak }} day streak</span>
        <span v-if="streak.longest_streak > streak.current_streak" class="text-sm text-gray-500">
          (best: {{ streak.longest_streak }})
        </span>
      </div>

      <!-- Bio -->
      <p v-if="displayProfile.bio" class="mt-4 text-gray-700 max-w-sm mx-auto">
        {{ displayProfile.bio }}
      </p>

      <!-- Coach-specific info -->
      <div v-if="displayProfile.user_type === 'coach' && coachInfo" class="mt-4 max-w-sm mx-auto text-left bg-gray-50 rounded-xl p-4 space-y-3">
        <div v-if="coachInfo.qualifications">
          <p class="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">Qualifications</p>
          <p class="text-sm text-gray-700">{{ coachInfo.qualifications }}</p>
        </div>

        <div v-if="coachInfo.experience_years || coachInfo.location" class="flex gap-4 text-sm text-gray-600">
          <span v-if="coachInfo.experience_years" class="flex items-center gap-1">
            <svg xmlns="http://www.w3.org/2000/svg" class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
              <path stroke-linecap="round" stroke-linejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            {{ coachInfo.experience_years }} years
          </span>
          <span v-if="coachInfo.location" class="flex items-center gap-1">
            <svg xmlns="http://www.w3.org/2000/svg" class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
              <path stroke-linecap="round" stroke-linejoin="round" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
              <path stroke-linecap="round" stroke-linejoin="round" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
            </svg>
            {{ coachInfo.location }}
          </span>
        </div>

        <div v-if="coachInfo.specialties && coachInfo.specialties.length > 0">
          <p class="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Specialties</p>
          <div class="flex flex-wrap gap-2">
            <span
              v-for="specialty in coachInfo.specialties"
              :key="specialty"
              class="px-2 py-1 bg-summit-100 text-summit-800 rounded-full text-xs font-medium"
            >
              {{ specialty }}
            </span>
          </div>
        </div>

        <a
          v-if="coachInfo.website_url"
          :href="coachInfo.website_url"
          target="_blank"
          rel="noopener noreferrer"
          class="text-sm text-summit-700 hover:text-summit-800 inline-flex items-center gap-1 transition-colors"
        >
          <svg xmlns="http://www.w3.org/2000/svg" class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
            <path stroke-linecap="round" stroke-linejoin="round" d="M21 12a9 9 0 01-9 9m9-9a9 9 0 00-9-9m9 9H3m9 9a9 9 0 01-9-9m9 9c1.657 0 3-4.03 3-9s-1.343-9-3-9m0 18c-1.657 0-3-4.03-3-9s1.343-9 3-9m-9 9a9 9 0 019-9" />
          </svg>
          Visit website
          <svg xmlns="http://www.w3.org/2000/svg" class="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
            <path stroke-linecap="round" stroke-linejoin="round" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
          </svg>
        </a>

        <div v-if="coachInfo.accepts_athletes && !isOwnProfile">
          <span class="inline-flex items-center gap-1 px-3 py-1 bg-green-100 text-green-700 rounded-full text-sm font-medium">
            <svg xmlns="http://www.w3.org/2000/svg" class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
              <path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7" />
            </svg>
            Accepting new athletes
          </span>
        </div>
      </div>

      <!-- Action buttons -->
      <div class="mt-6 flex gap-3 justify-center">
        <template v-if="isOwnProfile">
          <router-link to="/settings" class="btn-secondary">
            Edit Profile
          </router-link>
        </template>
        <template v-else>
          <FollowButton
            :user-id="displayProfile.id"
            :is-private="displayProfile.is_private"
            @change="handleFollowChange"
          />
          <button
            class="btn-secondary"
            :disabled="startingConversation"
            @click="startConversation"
          >
            {{ startingConversation ? 'Opening...' : 'Message' }}
          </button>
        </template>
      </div>
    </div>

    <!-- Stats -->
    <div class="flex justify-center gap-8 py-4 border-y border-feed-border">
      <div class="text-center">
        <p class="font-bold text-gray-900">{{ postCount }}</p>
        <p class="text-sm text-gray-500">Posts</p>
      </div>
      <div class="text-center">
        <p class="font-bold text-gray-900">{{ followerCount }}</p>
        <p class="text-sm text-gray-500">Followers</p>
      </div>
      <div class="text-center">
        <p class="font-bold text-gray-900">{{ followingCount }}</p>
        <p class="text-sm text-gray-500">Following</p>
      </div>
    </div>

    <!-- Posts -->
    <div class="px-4 py-4">
      <!-- Loading posts -->
      <div v-if="postsLoading" class="space-y-4">
        <PostSkeleton v-for="i in 2" :key="i" />
      </div>

      <!-- Empty state -->
      <div v-else-if="posts.length === 0" class="p-6 text-center text-gray-500">
        <svg xmlns="http://www.w3.org/2000/svg" class="w-12 h-12 mx-auto mb-3 text-gray-300" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.5">
          <path stroke-linecap="round" stroke-linejoin="round" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
        </svg>
        <p>No posts yet</p>
        <router-link v-if="isOwnProfile" to="/create" class="mt-3 inline-block btn-primary">
          Create Your First Post
        </router-link>
      </div>

      <!-- Posts list -->
      <div v-else class="space-y-4">
        <PostCard
          v-for="post in posts"
          :key="post.id"
          :post="post"
          @deleted="handlePostDeleted"
          @blocked="router.replace('/')"
        />
      </div>
    </div>
  </div>
</template>
