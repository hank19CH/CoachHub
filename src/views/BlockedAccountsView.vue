<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useAuthStore } from '@/stores/auth'
import PageHeader from '@/components/ui/PageHeader.vue'
import ErrorState from '@/components/ui/ErrorState.vue'
import { getBlockedAccounts, unblockUser, type BlockedAccount } from '@/services/safety'
import { reportActionError } from '@/utils/errorReporting'

const authStore = useAuthStore()
const accounts = ref<BlockedAccount[]>([])
const loading = ref(true)
const failed = ref(false)
const busyId = ref<string | null>(null)

async function load() {
  loading.value = true
  failed.value = false
  try {
    accounts.value = await getBlockedAccounts()
  } catch (e) {
    console.error('Error loading blocked accounts:', e)
    failed.value = true
  } finally {
    loading.value = false
  }
}

async function unblock(account: BlockedAccount) {
  if (!authStore.user) return
  busyId.value = account.id
  try {
    await unblockUser(authStore.user.id, account.id)
    accounts.value = accounts.value.filter(a => a.id !== account.id)
  } catch (e) {
    reportActionError(e, 'unblock')
  } finally {
    busyId.value = null
  }
}

onMounted(load)
</script>

<template>
  <div class="pb-20">
    <PageHeader title="Blocked accounts" show-back back-to="/settings" sticky-offset="top-14" />

    <p v-if="loading" class="p-6 text-center text-sm text-gray-500">Loading…</p>
    <ErrorState v-else-if="failed" message="Couldn't load your blocked accounts" @retry="load" />
    <p v-else-if="accounts.length === 0" class="p-6 text-center text-sm text-gray-600">You haven't blocked anyone.</p>

    <ul v-else class="divide-y divide-gray-100">
      <li v-for="a in accounts" :key="a.id" class="flex items-center gap-3 px-4 py-3">
        <img :src="a.avatar_url || '/default-avatar.svg'" alt="" class="w-11 h-11 rounded-full object-cover bg-gray-200" />
        <span class="flex-1 min-w-0">
          <strong class="block text-sm text-gray-900 truncate">{{ a.display_name }}</strong>
          <span class="block text-xs text-gray-600 truncate">@{{ a.username }}</span>
        </span>
        <button
          type="button"
          :disabled="busyId === a.id"
          class="min-h-[40px] px-3 rounded-xl text-sm font-medium border border-gray-200 text-gray-700 disabled:opacity-50"
          @click="unblock(a)"
        >Unblock</button>
      </li>
    </ul>
  </div>
</template>
