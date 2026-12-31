<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { fetchRegions } from '@/services/eligibility'
import LegalPage from './LegalPage.vue'
import { legal } from '@/config/legal'

// Read from the list the database enforces, so the two can't differ
const blocked = ref<string[]>([])
onMounted(async () => {
  try {
    blocked.value = (await fetchRegions()).filter(r => r.blocked).map(r => r.name)
  } catch (e) {
    console.error('Error loading regions:', e)
  }
})

const sections = computed(() => [
  { heading: 'The agreement', text: [
    `These terms are between you and ${legal.operator || `the operator of ${legal.appName}`}. By creating an account you agree to them.`,
    'You must be 18 or over. We ask when you join, and you agree to answer truthfully. If you are a coach, invite only athletes who are 18 or over. If you tell us you are under 18, or we learn that you are, we lock the account and may delete it.',
  ] },
  { heading: 'Where you can use it', text: [
    `${legal.appName} is not available to people who live in these places: ${blocked.value.join(', ') || 'see the list when you sign up'}. We ask where you live when you join and once a year, and you agree to answer truthfully.`,
    'If you move to one of them, change it in Settings before you use the app again. Your account is then locked: your profile is hidden, coaches lose access to your training, and you can only cancel subscriptions and delete the account. We may delete it 30 days after it is locked.',
    'We may add places to the list. If we add yours, your account is locked in the same way.',
  ] },
  { heading: 'Training and your health', text: [
    `Coaches write the training on ${legal.appName}. They are independent and responsible for the training and advice they give. We do not check it, and we do not check every coach's qualifications.`,
    'If you are a coach and an athlete shares information with you, use it only to coach that athlete. Ask only for what you need to plan their training. Do not pass it on, and stop using it when they stop sharing. When we tell you an athlete has deleted something they shared, delete any copies and notes you made of it.',
    'If you write training notes about an athlete, they see every one, can let their other coaches read them and can delete any of them. Keep notes to training, and leave out injuries and health details.',
    'If you are a coach, you are responsible for having any consent the law requires before you ask for, write down or use information about an athlete\'s health. That covers notes, messages, feedback and questionnaires.',
    'Your coach notebook is for your own planning and ideas. Do not keep notes about an athlete there. Use their training notes, so they can see them.',
    'Training carries a risk of injury. Check with a doctor before you start if you have an injury or a health condition, and stop if something hurts. Nothing here is medical advice.',
  ] },
  { heading: 'What is yours', text: [
    'You own what you post and the programs you write. You let us store, copy, resize and show it to the people you choose, and use it in the ways the Privacy page lists. We do not pay for this.',
    'That permission ends when you delete the content, apart from backups until they expire. Sessions your athletes have finished stay with them.',
    'We may use information about how you use the app, training results included, to improve it and to choose ads. We do not use health information for ads. The Privacy page says what counts as health information.',
    'Other people can copy or pass on what you post. Think before you post anything about your health.',
    'Only post or import what you have the right to use.',
    'If you send us an idea for the app, we can use it without paying you.',
  ] },
  { heading: 'How to behave', text: [
    'No harassment, hate, threats, sexual content involving minors, spam, impersonation or illegal activity. Do not try to get at other people\'s data or break the service.',
    'You can report a post or a person and block people. We can remove content or close accounts that break these rules.',
  ] },
  { heading: 'Paying', text: [
    'Prices and what they include are shown before you pay. Subscriptions renew until you cancel them. Cancel a subscription before you delete your account.',
    `When you buy from a coach, you buy from them and pay them directly. ${legal.appName} provides the page and keeps a share of the price. Ask the coach first about a refund or a problem with what you bought.`,
    'If you cancel a coaching or squad subscription, it runs to the end of the time you have paid for.',
    'If you sell here, you are the seller. You are responsible for what you promise, for refunds the law requires, and for your own taxes.',
  ] },
  { heading: 'Ending it, and what we are responsible for', text: [
    'You can delete your account in Settings at any time.',
    'We work to keep the service running and your data safe, but cannot promise it will never fail. Nothing in these terms takes away rights you have by law, including consumer rights.',
    'If we change these terms in a way that matters, we will tell you in the app first.',
  ] },
])
</script>

<template><LegalPage title="Terms of service" :sections="sections" /></template>
