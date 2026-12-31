<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import PageHeader from '@/components/ui/PageHeader.vue'
import CoachChecklist from '@/components/onboarding/CoachChecklist.vue'
import TourGuide, { type TourStep } from '@/components/onboarding/TourGuide.vue'

const router = useRouter()

// Type definition for tool items
interface ToolItem {
  name: string
  description: string
  path: string
  icon: string
  color: string
}

interface ToolSection {
  category: string
  items: ToolItem[]
}

// Coach tools organized by category
const tools: ToolSection[] = [
  {
    category: 'Athletes',
    items: [
      {
        name: 'Athletes',
        description: 'Manage your athlete roster',
        path: '/coach/athletes',
        icon: 'users',
        color: 'bg-blue-500'
      },
      {
        name: 'Groups',
        description: 'Organize athletes into groups',
        path: '/coach/groups',
        icon: 'user-group',
        color: 'bg-purple-500'
      },
      {
        name: 'Questionnaires',
        description: 'Readiness, injuries & check-ins',
        path: '/coach/questionnaires',
        icon: 'clipboard',
        color: 'bg-summit-700'
      },
      {
        name: 'Welcome package',
        description: 'What new athletes get when they join',
        path: '/coach/welcome',
        icon: 'clipboard',
        color: 'bg-emerald-600'
      }
    ]
  },
  {
    category: 'Programming',
    items: [
      {
        name: 'Workouts',
        description: 'Build & manage workouts',
        path: '/coach/workouts',
        icon: 'clipboard',
        color: 'bg-valencia-600'
      },
{
        name: 'Planner',
        description: 'Build a week, model the block',
        path: '/coach/planner',
        icon: 'ai-brain',
        color: 'bg-gradient-to-br from-summit-600 to-valencia-600'
      },
      {
        name: 'Calendar',
        description: 'Weekly assignment planner',
        path: '/coach/calendar',
        icon: 'calendar-week',
        color: 'bg-indigo-500'
      },
      {
        name: 'Smart Import',
        description: 'Upload & import programs with AI',
        path: '/coach/import',
        icon: 'upload',
        color: 'bg-peak-500'
      }
    ]
  },
  {
    category: 'Business',
    items: [
      {
        name: 'Store',
        description: 'Sell programs, services & coaching',
        path: '/coach/store',
        icon: 'store',
        color: 'bg-emerald-600'
      }
    ]
  },
  {
    category: 'Insights',
    items: [
      {
        name: 'Notebook',
        description: 'Your planning and theory notes, only for you',
        path: '/coach/notebook',
        icon: 'clipboard',
        color: 'bg-summit-700'
      },
      {
        name: 'Philosophy',
        description: 'AI coaching style analysis',
        path: '/coach/philosophy',
        icon: 'ai-brain',
        color: 'bg-gradient-to-br from-summit-600 to-valencia-600'
      }
    ]
  },
  {
    category: 'Monitoring',
    items: [
      {
        name: 'Dashboard',
        description: 'Who needs you, check-ins & results',
        path: '/coach/dashboard',
        icon: 'trending-up',
        color: 'bg-emerald-500'
      }
    ]
  },
  {
    category: 'Account',
    items: [
      {
        name: 'Billing',
        description: 'Manage your subscription',
        path: '/coach/billing',
        icon: 'credit-card',
        color: 'bg-gray-700'
      }
    ]
  }
]

// First-visit tour (Sprint 14.5). Steps whose target isn't on the page are skipped.
const tourSteps: TourStep[] = [
  { target: '[data-tour="checklist"]', title: 'Your setup checklist', body: 'Each step ticks itself off as you go. Hide it whenever you like.' },
  { target: '[data-tour="tool-/coach/planner"]', title: 'Plan a block', body: 'Build one great week, pick a block shape, and CoachHub writes the remaining weeks for you.' },
  { target: '[data-tour="tool-/coach/athletes"]', title: 'Your athletes', body: 'Share your invite link here and see everyone on your roster.' },
  { target: '[data-tour="tool-/coach/import"]', title: 'Bring in old programs', body: 'Upload a spreadsheet or PDF and Smart Import turns it into sessions.' },
]

function navigateTo(path: string) {
  router.push(path)
}
</script>

<template>
  <div class="min-h-screen bg-gray-50 pb-20">
    <!-- Header -->
    <PageHeader title="Coach Hub" />

    <!-- Tools Grid -->
    <div class="max-w-lg mx-auto px-4 py-6 space-y-8">
      <CoachChecklist />

      <div v-for="section in tools" :key="section.category">
        <!-- Category Header -->
        <h2 class="text-lg font-semibold text-gray-900 mb-3">
          {{ section.category }}
        </h2>

        <!-- Tools Grid -->
        <div class="grid grid-cols-2 gap-3">
          <button
            v-for="tool in section.items"
            :key="tool.name"
            @click="navigateTo(tool.path)"
            :data-tour="`tool-${tool.path}`"
            class="relative bg-white rounded-xl border border-gray-200 p-4 text-left hover:shadow-md hover:border-summit-300 transition-all active:scale-95"
          >

            <!-- Icon -->
            <div :class="tool.color" class="w-12 h-12 rounded-lg flex items-center justify-center mb-3">
              <!-- Users icon -->
              <svg v-if="tool.icon === 'users'" xmlns="http://www.w3.org/2000/svg" class="w-6 h-6 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                <path stroke-linecap="round" stroke-linejoin="round" d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z" />
              </svg>

              <!-- Clipboard icon -->
              <svg v-else-if="tool.icon === 'clipboard'" xmlns="http://www.w3.org/2000/svg" class="w-6 h-6 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                <path stroke-linecap="round" stroke-linejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
              </svg>

              <!-- Calendar icon -->
              <svg v-else-if="tool.icon === 'calendar'" xmlns="http://www.w3.org/2000/svg" class="w-6 h-6 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                <path stroke-linecap="round" stroke-linejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
              </svg>

              <!-- Calendar Week icon -->
              <svg v-else-if="tool.icon === 'calendar-week'" xmlns="http://www.w3.org/2000/svg" class="w-6 h-6 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                <path stroke-linecap="round" stroke-linejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                <path stroke-linecap="round" stroke-linejoin="round" d="M8 14h.01M12 14h.01M16 14h.01M8 17h.01M12 17h.01" />
              </svg>

              <!-- User Group icon -->
              <svg v-else-if="tool.icon === 'user-group'" xmlns="http://www.w3.org/2000/svg" class="w-6 h-6 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                <path stroke-linecap="round" stroke-linejoin="round" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
              </svg>

              <!-- AI Brain icon -->
              <svg v-else-if="tool.icon === 'ai-brain'" xmlns="http://www.w3.org/2000/svg" class="w-6 h-6 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                <path stroke-linecap="round" stroke-linejoin="round" d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
              </svg>

              <!-- Upload icon -->
              <svg v-else-if="tool.icon === 'upload'" xmlns="http://www.w3.org/2000/svg" class="w-6 h-6 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                <path stroke-linecap="round" stroke-linejoin="round" d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
              </svg>

              <!-- Trending Up icon -->
              <svg v-else-if="tool.icon === 'trending-up'" xmlns="http://www.w3.org/2000/svg" class="w-6 h-6 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                <path stroke-linecap="round" stroke-linejoin="round" d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6" />
              </svg>

              <!-- Credit Card icon -->
              <svg v-else-if="tool.icon === 'store'" xmlns="http://www.w3.org/2000/svg" class="w-6 h-6 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                <path stroke-linecap="round" stroke-linejoin="round" d="M3 9l1.5-5h15L21 9M3 9h18M3 9a3 3 0 006 0m0 0a3 3 0 006 0m0 0a3 3 0 006 0M5 12v8h14v-8M10 20v-5h4v5" />
              </svg>
              <svg v-else-if="tool.icon === 'credit-card'" xmlns="http://www.w3.org/2000/svg" class="w-6 h-6 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                <path stroke-linecap="round" stroke-linejoin="round" d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" />
              </svg>

              <!-- Fallback icon -->
              <svg v-else xmlns="http://www.w3.org/2000/svg" class="w-6 h-6 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                <path stroke-linecap="round" stroke-linejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" />
              </svg>
            </div>

            <!-- Tool Name -->
            <h3 class="font-semibold text-gray-900 mb-1">
              {{ tool.name }}
            </h3>

            <!-- Tool Description -->
            <p class="text-xs text-gray-600">
              {{ tool.description }}
            </p>
          </button>
        </div>
      </div>
    </div>
    <TourGuide tour-id="coach-hub" :steps="tourSteps" :delay="1200" />
  </div>
</template>
