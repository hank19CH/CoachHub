<script setup lang="ts">
/** Running the platform: reports, accounts, sales and errors. Only for people in app_admins. */
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import PageHeader from '@/components/ui/PageHeader.vue'
import AdminOverview from '@/components/admin/AdminOverview.vue'
import AdminReports from '@/components/admin/AdminReports.vue'
import AdminPeople from '@/components/admin/AdminPeople.vue'
import AdminSales from '@/components/admin/AdminSales.vue'
import AdminErrors from '@/components/admin/AdminErrors.vue'
import ErrorState from '@/components/ui/ErrorState.vue'
import { getOverview, type Overview } from '@/services/admin'

const route = useRoute()
const tab = computed(() => (route.params.tab as string) || 'overview')

const overview = ref<Overview | null>(null)
const failed = ref(false)
async function load() {
  failed.value = false
  try {
    overview.value = await getOverview()
  } catch (e) {
    console.error('Error loading admin overview:', e)
    failed.value = true
  }
}
onMounted(load)

const tabs = computed(() => [
  { key: 'overview', label: 'Overview', to: '/admin', count: 0 },
  { key: 'reports', label: 'Reports', to: '/admin/reports', count: overview.value?.open_reports ?? 0 },
  { key: 'people', label: 'People', to: '/admin/people', count: 0 },
  { key: 'sales', label: 'Sales', to: '/admin/sales', count: 0 },
  { key: 'errors', label: 'Errors', to: '/admin/errors', count: overview.value?.errors ?? 0 },
])
</script>

<template>
  <div class="pb-20">
    <PageHeader title="Admin" sticky-offset="top-14">
      <template #sub-header>
        <nav class="flex gap-1 overflow-x-auto -mx-4 px-4 mt-2" aria-label="Admin sections">
          <router-link v-for="t in tabs" :key="t.key" :to="t.to" :aria-current="tab === t.key ? 'page' : undefined"
            :class="['flex items-center gap-1.5 px-3 min-h-[44px] text-sm font-semibold whitespace-nowrap border-b-2', tab === t.key ? 'text-summit-800 border-summit-800' : 'text-gray-600 border-transparent hover:text-gray-900']">
            {{ t.label }}
            <span v-if="t.count" class="text-xs font-bold rounded-full px-2 py-0.5 bg-red-100 text-red-800">{{ t.count }}</span>
          </router-link>
        </nav>
      </template>
    </PageHeader>

    <div class="max-w-2xl mx-auto px-4 py-5">
      <AdminReports v-if="tab === 'reports'" @changed="load" />
      <AdminPeople v-else-if="tab === 'people'" />
      <AdminSales v-else-if="tab === 'sales'" />
      <AdminErrors v-else-if="tab === 'errors'" @changed="load" />
      <ErrorState v-else-if="failed" message="The overview didn’t load." @retry="load" />
      <p v-else-if="!overview" role="status" class="text-sm text-gray-600">Loading…</p>
      <AdminOverview v-else :overview="overview" />
    </div>
  </div>
</template>
