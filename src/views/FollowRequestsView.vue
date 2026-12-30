<script setup lang="ts">
import { onMounted, ref } from 'vue'
import PageHeader from '@/components/ui/PageHeader.vue'
import ErrorState from '@/components/ui/ErrorState.vue'
import { acceptFollowRequest, getFollowRequests, removeFollower, type FollowRequest } from '@/services/social'
import { reportError } from '@/utils/errorReporting'

const requests = ref<FollowRequest[]>([])
const loading = ref(true)
const failed = ref(false)
const busyId = ref<string | null>(null)

async function load() {
  loading.value = true
  failed.value = false
  try {
    requests.value = await getFollowRequests()
  } catch (e) {
    console.error('Error loading follow requests:', e)
    failed.value = true
  } finally {
    loading.value = false
  }
}

async function answer(request: FollowRequest, accept: boolean) {
  busyId.value = request.follow_id
  const ok = accept
    ? await acceptFollowRequest(request.follow_id)
    : await removeFollower(request.follow_id)
  busyId.value = null
  if (ok) {
    requests.value = requests.value.filter(r => r.follow_id !== request.follow_id)
  } else {
    reportError(new Error('Follow request not updated'), 'follow request')
  }
}

onMounted(load)
</script>

<template>
  <div class="pb-20">
    <PageHeader title="Follow requests" show-back back-to="/notifications" sticky-offset="top-14" />

    <p v-if="loading" class="p-6 text-center text-sm text-gray-500">Loading requests…</p>
    <ErrorState v-else-if="failed" message="Couldn't load your follow requests" @retry="load" />
    <p v-else-if="requests.length === 0" class="p-6 text-center text-sm text-gray-600">No requests waiting.</p>

    <ul v-else class="divide-y divide-gray-100">
      <li v-for="r in requests" :key="r.follow_id" class="flex items-center gap-3 px-4 py-3">
        <router-link :to="`/profile/${r.username}`" class="flex items-center gap-3 flex-1 min-w-0">
          <img :src="r.avatar_url || '/default-avatar.svg'" alt="" class="w-11 h-11 rounded-full object-cover bg-gray-200" />
          <span class="min-w-0">
            <strong class="block text-sm text-gray-900 truncate">{{ r.display_name }}</strong>
            <span class="block text-xs text-gray-600 truncate">@{{ r.username }}</span>
          </span>
        </router-link>
        <button
          type="button"
          :disabled="busyId === r.follow_id"
          class="min-h-[40px] px-3 rounded-xl text-sm font-medium bg-summit-800 text-white disabled:opacity-50"
          @click="answer(r, true)"
        >Accept</button>
        <button
          type="button"
          :disabled="busyId === r.follow_id"
          class="min-h-[40px] px-3 rounded-xl text-sm font-medium border border-gray-200 text-gray-700 disabled:opacity-50"
          @click="answer(r, false)"
        >Decline</button>
      </li>
    </ul>
  </div>
</template>
