<script setup lang="ts">
import LegalPage from './LegalPage.vue'
import { legal } from '@/config/legal'

// Kept apart from the general privacy page on purpose: some US states ask for a separate page about health data.
// To be checked by a lawyer. Keep it true to what the app does.
const sections = [
  { heading: 'What it is', text: [
    'Your daily check-ins: how ready you feel, sleep, energy, soreness and stress. We keep none until you agree.',
    'Your answers to questionnaires a coach sends you. These can cover injuries, pain, sleep and anything else the coach asks. We keep them only if you save them, and you can skip any question.',
    'Notes you write to a coach after a session, and messages, can also hold health details if you put them there. The person you write to sees them.',
    'All of it comes only from you.',
  ] },
  { heading: 'What it is for', text: ['To show you your own history, and to help a coach you choose plan your training. We do not sell it, use it for ads or send it to AI services.'] },
  { heading: 'Who can see it', text: [
    'You. A coach sees it only after you accept them as your coach and also say yes to sharing check-ins with them. A coach can ask, and nothing is shared unless you say yes.',
    'A coach sees questionnaire answers only if you share that set of answers with them. If you save them only for yourself, we do not tell the coach.',
    'We keep the date of each request and answer, and the wording you were shown. You can read that record in Settings, under what your coaches see.',
    'Supabase stores it for us. The admin screens of the app do not show check-ins or questionnaire answers, but the people who run the service can reach the database it is stored in.',
  ] },
  { heading: 'Your choices', text: [
    'Stop sharing with a coach at any time in Settings. They lose access straight away, including to older check-ins. For questionnaire answers, use Questionnaires in your hub. If coaching ends, the coach loses access to all of it. We cannot take back what a coach has already read or written down.',
    'Delete one check-in, or delete them all and stop, under Progress on your dashboard. Delete questionnaire answers one set at a time under Questionnaires. They are removed straight away. We keep the dates you agreed and stopped, and the wording you were shown. Copies in backups are removed as those backups expire.',
    `To ask for a copy, a correction or a list of who it was shared with, or to question an answer we gave you: ${legal.contactEmail ? `write to ${legal.contactEmail}.` : 'contact details will be added here before launch.'}`,
  ] },
]
</script>

<template><LegalPage title="Health information" :sections="sections" /></template>
