<script setup lang="ts">
import LegalPage from './LegalPage.vue'
import { legal } from '@/config/legal'

const sections = [
  { heading: 'The agreement', text: [
    `These terms are between you and ${legal.operator || `the operator of ${legal.appName}`}. By creating an account you agree to them.`,
    'If you are under 18, a parent or guardian must agree for you.',
  ] },
  { heading: 'Training and your health', text: [
    `Coaches write the training on ${legal.appName}. They are independent and responsible for the training and advice they give. We do not check it, and we do not check every coach's qualifications.`,
    'If you are a coach and an athlete shares information with you, use it only to coach that athlete. Ask only for what you need to plan their training. Do not pass it on, and stop using it when they stop sharing. When we tell you an athlete has deleted something they shared, delete any copies and notes you made of it.',
    'Training carries a risk of injury. Check with a doctor before you start if you have an injury or a health condition, and stop if something hurts. Nothing here is medical advice.',
  ] },
  { heading: 'What is yours', text: [
    'You own what you post and the programs you write. You let us store it and show it to the people you choose, so that the service works.',
    'Only post or import what you have the right to use.',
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
]
</script>

<template><LegalPage title="Terms of service" :sections="sections" /></template>
