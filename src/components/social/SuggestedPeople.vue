<script setup lang="ts">
import { onMounted, ref } from 'vue'
import FollowButton from '@/components/social/FollowButton.vue'
import { getSuggestedPeople, type SuggestedPerson } from '@/services/social'
import { topicLabel } from '@/config/topics'

const people = ref<SuggestedPerson[]>([])

onMounted(async () => {
  try {
    people.value = await getSuggestedPeople()
  } catch (e) {
    console.error('Error loading suggested people:', e)
  }
})

function reason(p: SuggestedPerson): string {
  if (p.mutual_count > 0) return `Followed by ${p.mutual_count} ${p.mutual_count === 1 ? 'person' : 'people'} you follow`
  if (p.shared_sport) return `Also into ${p.shared_sport}`
  if (p.shared_topic) return `Posts about ${topicLabel(p.shared_topic) ?? 'things you like'}`
  return p.user_type === 'coach' ? 'Coach' : p.user_type === 'athlete' ? 'Athlete' : ''
}
</script>

<template>
  <section v-if="people.length" aria-labelledby="suggested-people">
    <h2 id="suggested-people" class="px-4 font-display text-lg font-bold text-gray-900 mb-2">People to follow</h2>
    <ul class="flex gap-3 overflow-x-auto px-4 pb-2">
      <li v-for="p in people" :key="p.id" class="w-40 flex-shrink-0 flex flex-col items-center text-center border border-gray-200 rounded-2xl p-3">
        <router-link :to="`/profile/${p.username}`" class="w-full flex flex-col items-center">
          <img :src="p.avatar_url || '/default-avatar.svg'" alt="" class="w-16 h-16 rounded-full object-cover bg-gray-200 mb-2" />
          <strong class="w-full text-sm text-gray-900 truncate">{{ p.display_name }}</strong>
          <span class="text-xs text-gray-600 h-8 overflow-hidden">{{ reason(p) }}</span>
        </router-link>
        <FollowButton :user-id="p.id" :initial-status="null" size="sm" class="mt-2" />
      </li>
    </ul>
  </section>
</template>
