<script setup lang="ts">
import LegalPage from './LegalPage.vue'
import { legal } from '@/config/legal'

// Keep this true to what the app does: change it in the same pull request as any new data or service.
const contact = legal.contactEmail ? `Write to ${legal.contactEmail}.` : 'Contact details will be added here before launch.'
const sections = [
  { heading: 'What we keep', text: [
    'Your account: name, username, email address, photo and bio, and whether you are a coach, an athlete or a follower. Coaches can add qualifications, experience, location and a website.',
    'Your training: plans, sessions, results, personal bests, goals, session notes, coach feedback and daily check-ins. Check-ins cover how ready you feel, sleep, energy, soreness and stress, so treat them as health information.',
    'What you share: posts, photos, videos, comments, likes, follows and messages.',
    'What you buy and sell: orders, amounts, applications to coaches, answers you give a coach when you buy, and reviews.',
  ] },
  { heading: 'Who can see it', text: [
    'Your coach sees your training, results, notes, check-ins, sport, goals and personal bests while you are connected. If you leave a coach, they lose access to your results and check-ins straight away. They can still see the sessions they wrote for you.',
    'A coach you buy from or apply to sees your name, photo and what you wrote to them. Buying a one-off program does not let the coach see your results. Reviews are public and show your name.',
    'Posts are seen by the people you choose for each post. If your account is private, only followers you accept see your posts. Sharing a session in a post shows its results, but not your note to your coach.',
    'Photos and videos in posts and messages are stored at long web addresses. Anyone who is given that address can open the file.',
    'The people who run the app can see your account details, such as your name, email address and when you last signed in, and anything that has been reported. The admin screens do not show them your messages, training results or check-ins.',
    'We do not sell your information or show you ads.',
  ] },
  { heading: 'Services we use', text: [
    'Supabase stores the data and files, Vercel hosts the website, and Stripe takes payments. We never see or keep full card numbers.',
    'When a coach uses an AI planning or import tool, the program content they give it is sent to Anthropic to produce the result.',
  ] },
  { heading: 'On your device', text: [
    'We keep you signed in and save a session in progress on your phone, so a lost signal does not lose your results. We do not use advertising cookies.',
    'When something in the app fails, we record what failed and on which page. We do not record who you are, and email addresses and account numbers are removed first.',
  ] },
  { heading: 'Your choices', text: [
    'You can change your profile, delete your posts, leave a coach and delete your account in the app. Deleting your account from Settings removes your profile, results, check-ins, posts, comments and conversations straight away. Copies in backups are removed as those backups expire.',
    'When a coach deletes their account, sessions their athletes have finished stay with those athletes.',
    `To ask for a copy of your information or a correction: ${contact}`,
  ] },
]
</script>

<template><LegalPage title="Privacy" :sections="sections" /></template>
