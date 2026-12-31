<script setup lang="ts">
/** Signed-out visitors on a page meant to be shared, such as a coach's page: a slim header instead of the sign-in card. */
import { useRoute } from 'vue-router'
import { rememberReturnTo } from '@/services/store'

const route = useRoute()
const comeBack = () => rememberReturnTo(route.path)
</script>

<template>
  <div class="min-h-screen bg-feed-bg flex flex-col">
    <header class="bg-white border-b border-feed-border">
      <div class="max-w-5xl mx-auto px-4 h-14 flex items-center justify-between gap-3">
        <span class="font-display text-lg font-bold text-summit-800">CoachHub</span>
        <nav class="flex items-center gap-2" aria-label="Account">
          <router-link :to="{ name: 'login', query: { redirect: route.path } }" class="min-h-[44px] px-3 inline-flex items-center text-sm font-semibold text-summit-800" @click="comeBack">Log in</router-link>
          <router-link :to="{ name: 'signup', query: { redirect: route.path } }" class="btn-primary min-h-[40px] text-sm" @click="comeBack">Sign up</router-link>
        </nav>
      </div>
    </header>
    <main class="flex-1"><slot /></main>
    <footer class="py-6 text-center text-sm text-gray-600 space-x-4">
      <router-link to="/terms" class="hover:underline">Terms</router-link>
      <router-link to="/privacy" class="hover:underline">Privacy</router-link>
      <router-link to="/privacy/health" class="hover:underline">Health information</router-link>
    </footer>
  </div>
</template>
