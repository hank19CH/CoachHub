<script setup lang="ts">
import LegalPage from './LegalPage.vue'
import { legal } from '@/config/legal'

// Kept apart from the general privacy page on purpose: some US states ask for a separate page about health data.
// To be checked by a lawyer. Keep it true to what the app does.
const sections = [
  { heading: 'What it is', text: ['Your daily check-ins: how ready you feel, sleep, energy, soreness and stress. They come only from you. We keep none until you agree.'] },
  { heading: 'What it is for', text: ['To show you your own history, and to help a coach you choose plan your training. We do not sell it, use it for ads or send it to AI services.'] },
  { heading: 'Who can see it', text: [
    'You. A coach sees it only after you accept them as your coach and also say yes to sharing check-ins with them. A coach can ask, and nothing is shared unless you say yes.',
    'We keep the date of each request and answer, and the wording you were shown. You can read that record in Settings, under what your coaches see.',
    'Supabase stores it for us. The admin screens of the app do not show it, but the people who run the service can reach the database it is stored in.',
  ] },
  { heading: 'Your choices', text: [
    'Stop sharing with a coach at any time in Settings. They lose access straight away, including to older check-ins. We cannot take back what a coach has already read or written down.',
    'Delete one check-in, or delete them all and stop, under Progress on your dashboard. They are removed straight away. We keep the dates you agreed and stopped, and the wording you were shown. Copies in backups are removed as those backups expire.',
    `To ask for a copy, a correction or a list of who it was shared with, or to question an answer we gave you: ${legal.contactEmail ? `write to ${legal.contactEmail}.` : 'contact details will be added here before launch.'}`,
  ] },
]
</script>

<template><LegalPage title="Health information" :sections="sections" /></template>
