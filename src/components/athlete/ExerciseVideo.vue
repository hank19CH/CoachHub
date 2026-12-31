<script setup lang="ts">
/** The coach's video for an exercise (a demo) or a lesson. The player loads only when tapped, to save mobile data. */
import { computed, ref } from 'vue'
import { videoSource } from '@/utils/video'

const props = withDefaults(defineProps<{ url: string | null | undefined; exerciseName: string; noun?: string }>(), { noun: 'demo' })

const source = computed(() => videoSource(props.url))
const open = ref(false)
const failed = ref(false)

const buttonClass =
  'inline-flex items-center gap-2 min-h-[44px] px-4 rounded-lg border border-summit-200 bg-summit-50 text-sm font-semibold text-summit-700 hover:bg-summit-100'
</script>

<template>
  <div v-if="source">
    <a v-if="source.kind === 'link'" :href="source.src" target="_blank" rel="noopener noreferrer" :class="buttonClass">
      <svg class="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" /></svg>
      Watch the {{ noun }} (opens a new tab)
    </a>
    <template v-else>
      <button type="button" :class="buttonClass" :aria-expanded="open" @click="open = !open">
        <svg class="w-5 h-5" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path v-if="!open" d="M8 5v14l11-7z" /><path v-else d="M7 5h4v14H7zM13 5h4v14h-4z" /></svg>
        {{ `${open ? 'Hide' : 'Watch'} the ${noun}` }}
      </button>
      <div v-if="open" class="mt-3 aspect-video rounded-lg overflow-hidden bg-black">
        <!-- YouTube refuses to play without a referrer, so send the site's origin -->
        <iframe
          v-if="source.kind === 'embed'"
          :src="source.src"
          :title="`${exerciseName} ${noun}`"
          class="w-full h-full"
          referrerpolicy="strict-origin-when-cross-origin"
          allow="encrypted-media; fullscreen; picture-in-picture"
          allowfullscreen
        ></iframe>
        <video v-else :src="source.src" controls playsinline preload="metadata" class="w-full h-full" @error="failed = true"></video>
      </div>
      <a v-if="failed" :href="source.src" target="_blank" rel="noopener noreferrer" class="mt-2 inline-block text-sm font-semibold text-summit-700 underline">
        This video won't play here. Open it instead.
      </a>
    </template>
  </div>
</template>
