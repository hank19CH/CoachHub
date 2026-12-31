<script setup lang="ts">
import { ref, onMounted, onUnmounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { useNotificationsStore } from '@/stores/notifications'
import AppLayout from '@/components/layout/AppLayout.vue'
import AuthLayout from '@/components/layout/AuthLayout.vue'
import PublicLayout from '@/components/layout/PublicLayout.vue'
import Toast from '@/components/ui/Toast.vue'
import ErrorBoundary from '@/components/ui/ErrorBoundary.vue'
import { lastErrorMessage } from '@/utils/errorReporting'

const route = useRoute()
const router = useRouter()

const authStore = useAuthStore()
const notificationsStore = useNotificationsStore()

// Session expiry toast
const sessionToastVisible = ref(false)

onMounted(() => {
  authStore.initialize()
})

// Watch for session expiry and show toast + redirect
watch(
  () => authStore.sessionExpired,
  (expired) => {
    if (expired) {
      sessionToastVisible.value = true
      // Redirect to login after showing toast
      setTimeout(() => {
        router.push('/login')
        authStore.sessionExpired = false
      }, 2000)
    }
  }
)

// Initialize notifications when user is authenticated
watch(
  () => authStore.eligibility?.status === 'ok' ? authStore.user : null,
  (user) => {
    if (user) {
      notificationsStore.fetchNotifications()
      notificationsStore.subscribeToNotifications(user.id)
    } else {
      notificationsStore.$reset()
    }
  },
  { immediate: true }
)

onUnmounted(() => {
  notificationsStore.unsubscribeFromNotifications()
})
</script>

<template>
  <!-- Loading state while auth initializes -->
  <div 
    v-if="authStore.loading" 
    class="min-h-screen flex items-center justify-center gradient-summit"
  >
    <div class="text-center">
      <div class="w-16 h-16 mx-auto mb-4">
        <!-- Mountain Logo Placeholder -->
        <svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" class="w-full h-full">
          <path 
            d="M32 8L52 48H12L32 8Z" 
            fill="white" 
            fill-opacity="0.9"
          />
          <path 
            d="M32 8L42 28L32 24L22 28L32 8Z" 
            fill="white"
          />
        </svg>
      </div>
      <p class="text-white/80 font-medium animate-pulse-subtle">Loading...</p>
    </div>
  </div>

  <!-- Signed out on a page made for sharing -->
  <PublicLayout v-else-if="!authStore.isAuthenticated && route.meta.shareable">
    <ErrorBoundary>
      <RouterView :key="route.fullPath" />
    </ErrorBoundary>
  </PublicLayout>

  <!-- Signed-out pages, and the few that look the same to everyone (invite, reset, legal) -->
  <AuthLayout v-else-if="!authStore.isAuthenticated || route.meta.plain" :wide="route.path === '/terms' || route.path.startsWith('/privacy')">
    <ErrorBoundary>
      <RouterView :key="route.fullPath" />
    </ErrorBoundary>
  </AuthLayout>

  <!-- Full-screen pages without app chrome (onboarding) -->
  <ErrorBoundary v-else-if="route.meta.bare">
    <RouterView :key="route.fullPath" />
  </ErrorBoundary>

  <!-- Main app layout (authenticated) -->
  <AppLayout v-else>
    <ErrorBoundary>
      <RouterView :key="route.fullPath" />
    </ErrorBoundary>
  </AppLayout>

  <!-- Session expiry toast (shown globally) -->
  <Toast
    message="Session expired. Redirecting to login..."
    type="info"
    :visible="sessionToastVisible"
    :duration="3000"
    @close="sessionToastVisible = false"
  />

  <!-- Unexpected error toast (app.config.errorHandler) -->
  <Toast
    :message="lastErrorMessage ?? ''"
    type="error"
    :visible="!!lastErrorMessage"
    @close="lastErrorMessage = null"
  />
</template>
