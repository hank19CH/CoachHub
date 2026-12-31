<script setup lang="ts">
import LegalPage from './LegalPage.vue'
import { legal } from '@/config/legal'

// Kept apart from the general privacy page on purpose: some US states ask for a separate page about health data.
// To be checked by a lawyer. Keep it true to what the app does.
const sections = [
  { heading: 'What it is', text: [
    'Your daily check-ins: how ready you feel, sleep, energy, soreness and stress. We keep none until you agree.',
    'Your answers to questionnaires a coach sends you. These can cover injuries, pain, sleep and anything else the coach asks. We keep them only if you save them, and you can skip any question.',
    'Documents you add to My documents, such as therapy reports, scans and advice. We keep one only when you save it, and we remove the location from photos.',
    'Notes you write to a coach after a session, and messages, can also hold health details if you put them there. The person you write to sees them.',
    'Training notes you write for yourself or share with a coach can hold health details too. A coach you accept can also write training notes about you. We tell coaches to keep those to training and leave out health details, but we do not check them.',
    'Apart from what a coach writes in a training note, session feedback or a message, all of it comes only from you.',
  ] },
  { heading: 'What it is for', text: ['To show you your own history, and to help a coach you choose plan your training. We do not sell it, use it for advertising or send it to AI services. That includes health details you put in a post.'] },
  { heading: 'Who can see it', text: [
    'You. A coach sees it only after you accept them as your coach and also say yes to sharing check-ins with them. A coach can ask, and nothing is shared unless you say yes.',
    'A coach sees questionnaire answers only if you share that set of answers with them. If you save them only for yourself, we do not tell the coach.',
    'A coach sees a document only if you share that document with them. A coach can ask for one and say why, and you can say no.',
    'You see every training note a coach writes about you, as soon as they save it. The coach who wrote it can read it while they coach you. The notes you write yourself are private. If you share your training notes with a coach, that coach can read all of them, past and new, including ones written by you and by your other coaches. A coach can ask, and you can say no.',
    'We keep the date of each request and answer, and the wording you were shown. You can read that record in Settings, under what your coaches see. If a coach asks too often, you can pause their requests there.',
    'If you put health details in a post, everyone who can see that post sees them, and can copy or pass them on.',
    'Supabase stores it for us. The admin screens of the app do not show check-ins, questionnaire answers, documents or training notes, but the people who run the service can reach the database it is stored in.',
  ] },
  { heading: 'Your choices', text: [
    'Stop sharing with a coach at any time in Settings. They lose access straight away, including to older check-ins. For questionnaire answers, use Questionnaires in your hub, and for documents, My documents. If coaching ends, the coach loses access to all of it. We cannot take back what a coach has already read or written down.',
    'Delete one check-in, or delete them all and stop, under Progress on your dashboard. Delete questionnaire answers one set at a time under Questionnaires, documents one at a time under My documents, and any training note, yours or a coach\'s, under Training notes. They are removed straight away. We keep the dates you agreed and stopped, and the wording you were shown. Copies in backups are removed as those backups expire.',
    'When you delete something a coach could see, a training note they wrote included, or your account, we tell each coach who had it, including former coaches, and ask them to delete any copies. We say what kind of thing it was and its date, not what was in it.',
    `To ask for a copy, a correction or a list of who it was shared with, or to question an answer we gave you: ${legal.contactEmail ? `write to ${legal.contactEmail}.` : 'contact details will be added here before launch.'}`,
  ] },
]
</script>

<template><LegalPage title="Health information" :sections="sections" /></template>
