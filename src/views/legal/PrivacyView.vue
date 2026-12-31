<script setup lang="ts">
import LegalPage from './LegalPage.vue'
import { legal } from '@/config/legal'

// Keep this true to what the app does: change it in the same pull request as any new data or service.
const contact = legal.contactEmail ? `Write to ${legal.contactEmail}.` : 'Contact details will be added here before launch.'
const sections = [
  { heading: 'What we keep', text: [
    'Your account: name, username, email address, photo and bio, and whether you are a coach, an athlete or a follower. Coaches can add qualifications, experience, location and a website.',
    'The US state you live in, or that you live outside the United States, and when you told us. We use it only to check that we can offer you the app. We do not ask for your address or work out where you are from your device. Nobody else sees it in the app. If we turn you away before you have a profile, we keep nothing.',
    'Whether you are 18 or over, and when you told us. We do not ask for your date of birth. Nobody else sees it in the app.',
    'Your training: plans, sessions, results, personal bests, goals, session notes, training notes, coach feedback and daily check-ins. Check-ins cover how ready you feel, sleep, energy, soreness and stress, so we treat them as health information and keep none until you agree. Answers to a coach\'s questionnaire are treated the same way and kept only if you save them. Documents you save under My documents are treated the same way too, and so are training notes you write yourself. The Health information page, linked at the bottom of the sign-in page and in Settings, has the details.',
    'What you share: posts, photos, videos, comments, likes, follows and messages.',
    'If you are a coach, the notes in your notebook and your welcome package. If you are an athlete, the welcome checklist a coach sent you and what you ticked. Your coach does not see your ticks.',
    'What you buy and sell: orders, amounts, applications to coaches, answers you give a coach when you buy, and reviews.',
  ] },
  { heading: 'Who can see it', text: [
    'Your training, health and coaching information is shared only with the people you choose, such as a coach you accept. The companies under Services we use store or process it for us, and the law can require us to hand information over. If the business is sold, the new owner takes over your information, this page still applies to it, and we will tell you in the app first.',
    'A coach you have not accepted sees only your public profile and the posts you let them see.',
    'A coach you accept also sees your name and photo if your account is private, and the sessions they set for you: whether you did them, your results, your notes to them and any personal best set in one. They do not see sessions from another coach.',
    'Your check-ins, your other personal bests, your events and goals, and your training notes are shared with a coach only if you say yes to that coach. A coach can ask, and you can pause their requests. We keep the date of each request and answer, the wording you were shown, and any pause you set, which that coach can see. You can stop sharing at any time in Settings.',
    'Questionnaire answers are private to you unless you share that set with a coach. You can stop sharing or delete them at any time under Questionnaires. Documents work the same way, one at a time, under My documents.',
    'You see every training note a coach writes about you, and you can delete it. That coach can read it while they coach you. Notes you write are private. If you share your training notes with a coach, they can read all of them, yours and the ones your other coaches wrote, until you stop.',
    'Only the coach who wrote it can open a notebook note in the app. We tell coaches to keep notes about an athlete in that athlete\'s training notes, where the athlete sees them, but we do not check.',
    'If you leave a coach, or they remove you, they lose access to your results and everything you shared straight away. They can still see the sessions they wrote for you.',
    'A coach you buy from or apply to sees your name, photo and what you wrote to them. Buying a one-off program does not let the coach see your results. Reviews are public and show your name.',
    'Posts are seen by the people you choose for each post. If your account is private, only followers you accept see your posts. Sharing a session in a post shows its results, but not your note to your coach.',
    'Photos and videos in posts and messages are stored at long web addresses. Anyone who is given that address can open the file.',
    'The people who run the app can see your account details, such as your name, email address and when you last signed in, and anything that has been reported. The admin screens do not show them your messages, training results, check-ins, questionnaire answers, documents, training notes or coach notebooks.',
  ] },
  { heading: 'What we use it for', text: [
    'Health information: only to show you your own history, share it with the people you choose, and keep it safe and working. This means check-ins, questionnaire answers, documents, training notes, notes to your coach, coach feedback, messages, coach notebooks, and what you write to a coach when you apply or buy. We treat all of it as health information, because any of it can mention an injury or how you feel.',
    'Everything else: to run the app, fix problems, see how the app is used, improve it, build new features and, in the future, choose which ads you see. This covers your public profile, posts, likes, comments, follows and interests, your plans, sessions, results, personal bests, events and goals, and what you buy and sell. We may also turn it into totals and trends that do not identify anyone.',
    'Where you live and whether you are 18 or over: only to check that we can offer you the app.',
  ] },
  { heading: 'Advertising', text: [
    'We do not show ads today. Before we start, we will update this page and tell you in the app, including what choices you have.',
    'We never use health information to choose ads. That includes health details in a post, such as an injury or a scan. A personal best or a result on its own is training information, not health information.',
    'We do not sell your information. If we show ads, an advertiser can tell us the kind of people it wants to reach, such as sprinters, and we choose who sees the ad. We do not tell the advertiser who you are.',
    'People who can see a post can copy it or pass it on, and we cannot control that. Leave out anything you want to keep private.',
  ] },
  { heading: 'Services we use', text: [
    'Supabase stores the data and files, Vercel hosts the website, and Stripe takes payments. We never see or keep full card numbers.',
    'Google provides the fonts on our pages and sign-in with Google, if you use it. Videos from YouTube and Vimeo come from those companies. They can see that your device loaded something from them.',
    'Our database and files are kept in the United States. If you live in another country, such as Australia, your information is sent to and stored in the United States.',
    'When a coach uses an AI planning or import tool, the program content they give it is sent to Anthropic to produce the result. Your check-ins, questionnaire answers, documents, training notes and notebooks are not sent.',
  ] },
  { heading: 'On your device', text: [
    'We keep you signed in and save a session in progress on your phone, so a lost signal does not lose your results. We do not use advertising cookies today.',
    'When something in the app fails, we record what failed and on which page. We do not record who you are, and email addresses and account numbers are removed first.',
  ] },
  { heading: 'Your choices', text: [
    'You can change your profile, delete your posts, delete one check-in or all of them, choose what each coach sees, leave a coach and delete your account in the app. Deleting your account from Settings removes your profile, results, check-ins, posts, comments and conversations straight away. Copies in backups are removed as those backups expire.',
    'When a coach deletes their account, sessions their athletes have finished stay with those athletes. So do training notes the coach wrote about them, without the coach\'s name.',
    `To ask for a copy of your information or a correction: ${contact}`,
  ] },
]
</script>

<template><LegalPage title="Privacy" :sections="sections" /></template>
