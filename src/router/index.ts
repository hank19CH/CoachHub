import { createRouter, createWebHistory } from 'vue-router'
import { reportError } from '@/utils/errorReporting'
import { openedFromResetLink } from '@/lib/supabase'
import { useAuthStore } from '@/stores/auth'

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    // Public routes
    {
      path: '/login',
      name: 'login',
      component: () => import('@/views/LoginView.vue'),
      meta: { requiresGuest: true }
    },
    {
      path: '/signup',
      name: 'signup',
      component: () => import('@/views/SignupView.vue'),
      meta: { requiresGuest: true }
    },
    {
      path: '/forgot-password',
      name: 'forgot-password',
      component: () => import('@/views/ForgotPasswordView.vue'),
      meta: { requiresGuest: true }
    },
    {
      path: '/reset-password',
      name: 'reset-password',
      component: () => import('@/views/ResetPasswordView.vue'),
      meta: { public: true, plain: true }
    },
    {
      path: '/terms',
      name: 'terms',
      component: () => import('@/views/legal/TermsView.vue'),
      meta: { public: true, plain: true }
    },
    {
      path: '/privacy/health',
      name: 'privacy-health',
      component: () => import('@/views/legal/HealthDataView.vue'),
      meta: { public: true, plain: true }
    },
    {
      path: '/privacy',
      name: 'privacy',
      component: () => import('@/views/legal/PrivacyView.vue'),
      meta: { public: true, plain: true }
    },
    {
      path: '/onboarding',
      name: 'onboarding',
      component: () => import('@/views/OnboardingView.vue'),
      meta: { requiresAuth: true, bare: true, title: 'Get started' }
    },
    {
      path: '/where-you-live',
      name: 'where-you-live',
      component: () => import('@/views/EligibilityView.vue'),
      meta: { requiresAuth: true, plain: true, title: 'Where you live' }
    },
    {
      path: '/invite/:code',
      name: 'invite-acceptance',
      component: () => import('@/views/InviteAcceptanceView.vue'),
      meta: { title: 'Accept Invitation', public: true, plain: true }
    },

    // Protected routes (require authentication)
    {
      path: '/',
      name: 'feed',
      component: () => import('@/views/FeedView.vue'),
      meta: { requiresAuth: true }
    },
    {
      path: '/explore',
      name: 'explore',
      component: () => import('@/views/ExploreView.vue'),
      meta: { requiresAuth: true }
    },
    {
      path: '/create',
      name: 'create',
      component: () => import('@/views/CreatePostView.vue'),
      meta: { requiresAuth: true }
    },
    {
      path: '/notifications',
      name: 'notifications',
      component: () => import('@/views/NotificationsView.vue'),
      meta: { requiresAuth: true }
    },
    {
      path: '/settings/blocked',
      name: 'blocked-accounts',
      component: () => import('@/views/BlockedAccountsView.vue'),
      meta: { requiresAuth: true }
    },
    {
      path: '/settings/sharing',
      name: 'sharing',
      component: () => import('@/views/SharingView.vue'),
      meta: { requiresAuth: true, requiresAthlete: true }
    },
    {
      path: '/interests',
      name: 'interests',
      component: () => import('@/views/InterestsView.vue'),
      meta: { requiresAuth: true }
    },
    {
      path: '/follow-requests',
      name: 'follow-requests',
      component: () => import('@/views/FollowRequestsView.vue'),
      meta: { requiresAuth: true }
    },
    {
      path: '/messages',
      name: 'messages',
      component: () => import('@/views/MessagesView.vue'),
      meta: { requiresAuth: true }
    },
    {
      path: '/messages/:id',
      name: 'message-thread',
      component: () => import('@/views/MessageThreadView.vue'),
      meta: { requiresAuth: true }
    },
    {
      path: '/profile',
      name: 'my-profile',
      component: () => import('@/views/ProfileView.vue'),
      meta: { requiresAuth: true }
    },
    {
      path: '/profile/:username',
      name: 'profile',
      component: () => import('@/views/ProfileView.vue'),
      meta: { requiresAuth: true }
    },
    {
      path: '/settings',
      name: 'settings',
      component: () => import('@/views/SettingsView.vue'),
      meta: { requiresAuth: true }
    },

    // Coach-specific routes
    {
      path: '/coach/hub',
      name: 'coach-hub',
      component: () => import('@/views/coach/CoachHubView.vue'),
      meta: { requiresAuth: true, requiresCoach: true }
    },
    {
      path: '/coach/athletes',
      name: 'athletes',
      component: () => import('@/views/coach/AthletesView.vue'),
      meta: { requiresAuth: true, requiresCoach: true }
    },
    {
      path: '/coach/programs',
      name: 'programs',
      component: () => import('@/views/coach/ProgramsView.vue'),
      meta: { requiresAuth: true, requiresCoach: true }
    },
    {
      path: '/coach/programs/:id',
      name: 'program-detail',
      component: () => import('@/views/coach/ProgramDetailView.vue'),
      meta: { requiresAuth: true, requiresCoach: true }
    },
    {
      path: '/coach/programs/:id/edit',
      name: 'edit-program',
      component: () => import('@/views/coach/ProgramEditorView.vue'),
      meta: { requiresAuth: true, requiresCoach: true }
    },
    {
      path: '/coach/workouts',
      name: 'workouts',
      component: () => import('@/views/coach/WorkoutsView.vue'),
      meta: { requiresAuth: true, requiresCoach: true }
    },
    {
      path: '/coach/workouts/new',
      name: 'workout-builder-new',
      component: () => import('@/views/coach/WorkoutBuilderView.vue'),
      meta: { requiresAuth: true, requiresCoach: true }
    },
    {
      path: '/coach/workouts/:id/edit',
      name: 'workout-builder',
      component: () => import('@/views/coach/WorkoutBuilderView.vue'),
      meta: { requiresAuth: true, requiresCoach: true }
    },
    {
      path: '/coach/dashboard',
      name: 'coach-dashboard',
      component: () => import('@/views/coach/CoachDashboardView.vue'),
      meta: { requiresAuth: true, requiresCoach: true }
    },
    {
      path: '/coach/athletes/:id',
      name: 'athlete-detail',
      component: () => import('@/views/coach/AthleteDetailView.vue'),
      meta: { requiresAuth: true, requiresCoach: true }
    },
    {
      path: '/coach/calendar',
      name: 'coach-calendar',
      component: () => import('@/views/coach/CalendarView.vue'),
      meta: { requiresAuth: true, requiresCoach: true }
    },
    {
      path: '/coach/groups',
      name: 'coach-groups',
      component: () => import('@/views/coach/GroupsView.vue'),
      meta: { requiresAuth: true, requiresCoach: true }
    },
    {
      path: '/coach/groups/:id',
      name: 'group-detail',
      component: () => import('@/views/coach/GroupDetailView.vue'),
      meta: { requiresAuth: true, requiresCoach: true }
    },
    {
      path: '/coach/planner',
      name: 'planner',
      component: () => import('@/views/coach/PlannerView.vue'),
      meta: { requiresAuth: true, requiresCoach: true }
    },
    {
      path: '/coach/planner/:planId',
      name: 'planner-detail',
      component: () => import('@/views/coach/PlannerView.vue'),
      meta: { requiresAuth: true, requiresCoach: true }
    },
    {
      path: '/coach/exercises',
      name: 'exercise-library',
      component: () => import('@/views/coach/ExerciseLibraryView.vue'),
      meta: { requiresAuth: true, requiresCoach: true }
    },
    {
      path: '/coach/import',
      name: 'smart-import',
      component: () => import('@/views/coach/SmartImportView.vue'),
      meta: { requiresAuth: true, requiresCoach: true }
    },
    {
      path: '/coach/philosophy',
      name: 'philosophy-insights',
      component: () => import('@/views/coach/PhilosophyInsightsView.vue'),
      meta: { requiresAuth: true, requiresCoach: true }
    },
    {
      path: '/coach/billing',
      name: 'coach-billing',
      component: () => import('@/views/coach/BillingView.vue'),
      meta: { requiresAuth: true, requiresCoach: true }
    },

    {
      path: '/coach/notebook',
      name: 'coach-notebook',
      component: () => import('@/views/coach/NotebookView.vue'),
      meta: { requiresAuth: true, requiresCoach: true }
    },
    {
      path: '/coach/notebook/new',
      name: 'new-notebook-note',
      component: () => import('@/views/coach/NotebookNoteView.vue'),
      meta: { requiresAuth: true, requiresCoach: true }
    },
    {
      path: '/coach/notebook/:id',
      name: 'notebook-note',
      component: () => import('@/views/coach/NotebookNoteView.vue'),
      meta: { requiresAuth: true, requiresCoach: true }
    },
    {
      path: '/coach/welcome',
      name: 'coach-welcome',
      component: () => import('@/views/coach/WelcomePackageView.vue'),
      meta: { requiresAuth: true, requiresCoach: true }
    },
    {
      path: '/coach/questionnaires',
      name: 'coach-questionnaires',
      component: () => import('@/views/coach/QuestionnairesView.vue'),
      meta: { requiresAuth: true, requiresCoach: true }
    },
    {
      path: '/coach/questionnaires/new',
      name: 'new-questionnaire',
      component: () => import('@/views/coach/QuestionnaireEditorView.vue'),
      meta: { requiresAuth: true, requiresCoach: true }
    },
    {
      path: '/coach/questionnaires/:id',
      name: 'questionnaire',
      component: () => import('@/views/coach/QuestionnaireEditorView.vue'),
      meta: { requiresAuth: true, requiresCoach: true }
    },

    // Athlete-specific routes
    {
      path: '/questionnaires',
      name: 'my-questionnaires',
      component: () => import('@/views/athlete/QuestionnairesView.vue'),
      meta: { requiresAuth: true, requiresAthlete: true }
    },
    {
      path: '/welcome/:id',
      name: 'welcome',
      component: () => import('@/views/athlete/WelcomeView.vue'),
      meta: { requiresAuth: true, requiresAthlete: true }
    },
    {
      path: '/documents',
      name: 'my-documents',
      component: () => import('@/views/athlete/DocumentsView.vue'),
      meta: { requiresAuth: true, requiresAthlete: true }
    },
    {
      path: '/documents/new',
      name: 'add-document',
      component: () => import('@/views/athlete/AddDocumentView.vue'),
      meta: { requiresAuth: true, requiresAthlete: true }
    },
    {
      path: '/notes',
      name: 'my-notes',
      component: () => import('@/views/athlete/NotesView.vue'),
      meta: { requiresAuth: true, requiresAthlete: true }
    },
    {
      path: '/questionnaires/:id',
      name: 'answer-questionnaire',
      component: () => import('@/views/athlete/AnswerQuestionnaireView.vue'),
      meta: { requiresAuth: true, requiresAthlete: true }
    },
    {
      path: '/athlete/hub',
      name: 'athlete-hub',
      component: () => import('@/views/athlete/AthleteHubView.vue'),
      meta: { requiresAuth: true, requiresAthlete: true }
    },
    {
      path: '/athlete/dashboard',
      name: 'athlete-dashboard',
      component: () => import('@/views/athlete/AthleteDashboardView.vue'),
      meta: { requiresAuth: true, requiresAthlete: true }
    },
    {
      path: '/athlete/workout/:id',
      name: 'workout-execution',
      component: () => import('@/views/athlete/WorkoutExecutionView.vue'),
      meta: { requiresAuth: true, requiresAthlete: true }
    },
    {
      path: '/athlete/results/:id',
      name: 'workout-result',
      component: () => import('@/views/athlete/WorkoutResultView.vue'),
      meta: { requiresAuth: true, requiresAthlete: true }
    },
    {
      path: '/athlete/teams',
      name: 'athlete-teams',
      component: () => import('@/views/athlete/TeamsView.vue'),
      meta: { requiresAuth: true, requiresAthlete: true }
    },
    {
      path: '/athlete/teams/:id',
      name: 'athlete-team-detail',
      component: () => import('@/views/athlete/TeamDetailView.vue'),
      meta: { requiresAuth: true, requiresAthlete: true }
    },
    // Placeholder routes - redirect to dashboard until implemented
    { path: '/coach/programs/new', redirect: '/coach/programs' },
    { path: '/athlete/workouts', redirect: '/athlete/dashboard' },
    { path: '/athlete/workouts/:id', redirect: '/athlete/dashboard' },
    { path: '/athlete/progress', redirect: '/athlete/dashboard' },

    // Selling, buying and finding a coach
    {
      path: '/coach/store',
      name: 'coach-store',
      component: () => import('@/views/coach/StoreView.vue'),
      meta: { requiresAuth: true, requiresCoach: true }
    },
    {
      path: '/store/:username/:offer?', // with an offer: the one link a coach sends
      name: 'storefront',
      component: () => import('@/views/StorefrontView.vue'),
      meta: { shareable: true, wide: true }
    },
    {
      path: '/coaches',
      name: 'find-coach',
      component: () => import('@/views/FindCoachView.vue'),
      meta: { requiresAuth: true }
    },
    {
      path: '/purchases',
      name: 'purchases',
      component: () => import('@/views/PurchasesView.vue'),
      meta: { requiresAuth: true }
    },

    // Running the platform
    {
      path: '/admin/:tab(reports|people|sales|errors)?',
      name: 'admin',
      component: () => import('@/views/admin/AdminView.vue'),
      meta: { requiresAuth: true, requiresAdmin: true, wide: true }
    },

    // Pricing page (public)
    {
      path: '/pricing',
      name: 'pricing',
      component: () => import('@/views/PricingView.vue'),
    },

    // Public profile (/@username)
    {
      path: '/@:username',
      name: 'public-profile',
      component: () => import('@/views/PublicProfileView.vue'),
    },

    // Post detail
    {
      path: '/post/:id',
      name: 'post',
      component: () => import('@/views/PostDetailView.vue'),
      meta: { requiresAuth: true }
    },

    // Catch-all 404
    {
      path: '/:pathMatch(.*)*',
      name: 'not-found',
      component: () => import('@/views/NotFoundView.vue')
    }
  ],
  scrollBehavior(to, from, savedPosition) {
    if (savedPosition) {
      return savedPosition
    } else {
      return { top: 0 }
    }
  }
})

let resetPending = openedFromResetLink

// Navigation guards
router.beforeEach(async (to, from, next) => {
  const authStore = useAuthStore()

  // Wait for auth to initialize
  if (authStore.loading) {
    await new Promise<void>((resolve) => {
      const unwatch = authStore.$subscribe((mutation, state) => {
        if (!state.loading) {
          unwatch()
          resolve()
        }
      })
      // Also resolve if already loaded
      if (!authStore.loading) {
        unwatch()
        resolve()
      }
    })
  }

  const isAuthenticated = authStore.isAuthenticated

  // A reset link signs the person in wherever it lands, so take them to the new-password form
  if (resetPending) {
    resetPending = false
    if (isAuthenticated && to.name !== 'reset-password') {
      next({ name: 'reset-password' })
      return
    }
  }

  const isCoach = authStore.isCoach
  const isAthlete = authStore.isAthlete

  // Check if route requires authentication
  if (to.meta.requiresAuth && !isAuthenticated) {
    next({ name: 'login', query: { redirect: to.fullPath } })
    return
  }

  // Ask where they live before anything else. Terms, privacy and password reset stay open; an invite
  // can't be read until they have answered, so it comes after.
  if (authStore.notEligible && to.name !== 'where-you-live' && (!to.meta.public || to.name === 'invite-acceptance')) {
    next({ name: 'where-you-live', query: { redirect: to.fullPath } })
    return
  }

  // Signed in but no profile yet, or a coach/athlete mid-onboarding → finish onboarding first.
  // Public pages stay reachable, such as an invite link that shows who invited them.
  if (isAuthenticated && authStore.needsOnboarding && to.name !== 'onboarding' && to.name !== 'where-you-live' && !to.meta.public) {
    next({ name: 'onboarding' })
    return
  }

  // Check if route requires guest (not logged in)
  if (to.meta.requiresGuest && isAuthenticated) {
    next({ name: 'feed' })
    return
  }

  // Check if route requires coach role
  if (to.meta.requiresCoach && !isCoach) {
    next({ name: 'feed' })
    return
  }

  if (to.meta.requiresAdmin) {
    await authStore.checkAdmin()
    if (!authStore.isAdmin) {
      next({ name: 'feed' })
      return
    }
  }

  // Check if route requires athlete role
  if (to.meta.requiresAthlete && !isAthlete) {
    next({ name: 'feed' })
    return
  }

  next()
})

// After a deploy, tabs opened on the previous build can't load the old page chunks. Reload once
// onto the new build instead of leaving the user stuck; anything else goes to the error toast.
router.onError((err, to) => {
  const msg = err instanceof Error ? err.message : String(err)
  const staleChunk = /dynamically imported module|Importing a module script failed|error loading dynamically/i.test(msg)
  const key = 'coachhub:chunk-reload'
  let alreadyTried = true
  try {
    alreadyTried = sessionStorage.getItem(key) === to.fullPath
    if (staleChunk && !alreadyTried) sessionStorage.setItem(key, to.fullPath)
  } catch { /* storage unavailable: don't risk a reload loop */ }
  if (staleChunk && !alreadyTried) {
    window.location.assign(to.fullPath)
    return
  }
  reportError(err, 'router')
})

export default router
