# CoachHub — Build Plan (for approval)

> Approved 2026-11-03 (storefront pulled ahead of testing). Drafted 2026-11-03 after a full repo + live-database audit. Each sprint lists scope, what's already in the repo, and the decisions it needs. See `VISION.md` for the why.
> Sprint numbers continue from Notion's tracker; the old "Sprint 15: Key Metric" candidate moves to Sprint 20 (post-beta feedback, as its brief says).

## Guiding order

Set by Henry on 2026-12-30. The sprints below keep their scope; this decides what comes first.

1. **Coach and athlete use** — finish Sprint 14.5, plus: coach feedback visible to athletes, coach videos on exercises (from Sprint 21), Sonnet import, readiness check-in, leave a coach, delete account, error alerts, automatic tests.
2. **Social** — report and block, comment replies, post editing, interests and suggestions, sharing from coaching with the athlete's agreement, private media. Left for later: phone alerts (they need the final name and icon), coaches sharing an athlete's result with their agreement.
3. **Selling programs and services** — Sprint 15 plus one-off services, a coach landing page, find-and-apply to a coach, reviews, refunds and sales totals. Built 2026-12-30; needs Stripe settings and a real test-mode run (see Sprint 15).
   **Dashboards** (asked for by Henry on 2026-12-31, alongside rounds 1–3) — a private dashboard each for athletes (today; progress with trends, bests, check-in history) and coaches (who needs attention, today's numbers, applications). The profile stays separate and shows only the stats its owner picks.
4. **Testing + leaderboards** (Sprints 16–17), then the remaining sprints in their existing order.

**Soft launch** (not live yet; existing data is test data): Henry → 3–5 friend coaches after round 1 → coaches they recommend after round 2 → first 50 coaches after round 3. Details and proposed targets: [build and launch plan](https://claude.ai/artifact/PgbQFpCbPD4Gy6DoUqs8PA).

---

## Sprint 14.5 — Beta launch (finish) · ~1 sprint
**Goal:** 50 Australian coaches can sign up, onboard and run a squad.

Done on branch `claude/relaxed-planck-ps3xp9`: onboarding flows, tours, checklist, Google sign-in, error boundaries, rate limits, npm audit.

Remaining:
- [ ] Henry: run migrations `20261102_social_rate_limits.sql`, `20261103_onboarding.sql`
- [ ] Henry: Google OAuth (Google Cloud client + Supabase provider + redirect URLs)
- [ ] Merge branch → `main` (PR) → production
- [ ] Tester access: attach custom domain (or turn off Vercel Deployment Protection) + set Supabase Site URL
- [ ] Audit fixes:
  - Coach on desktop keeps the sidebar on Feed / Notifications / Messages / Profile / 404
  - Remove "AI" from the Hub's AI Planner / Smart Import / Philosophy card labels where AI is parked
  - Remove dead route `/coach/programs/new`
  - Block Modeler title truncation
  - `.single()` → `.maybeSingle()` where "no row yet" is normal (console noise)
  - Trial length 9 → 14 days (approved)
- [ ] xlsx security patch (needs `cdn.sheetjs.com` allowed in the environment, or done locally)
- [ ] PB notifications ("you hit a PB" / "your athlete hit a PB") — the one missing piece of the habit loop

## Sprint 15 — Selling programs and services · ✅ built (storefront 2026-11-04, round 3 on 2026-12-30)
- **What coaches sell:** programs (one payment), one-off services (one payment, on the coach's to-do list with a due date), coaching and squads (weekly or monthly, optional spots and "apply first").
- **Money:** Stripe Connect direct charges. The coach is the seller and pays Stripe's fees; CoachHub takes 10%. A refund from the Store gives CoachHub's share back too.
- **Seats and privacy:** coaching and squads use a roster seat. Programs and services don't, and a program buyer's results stay private from the coach.
- **Buyers:** need an athlete account, except for one-off services. Purchases shows renewals, cancelling, card and receipts, and reviews.
- **Coach page** `/store/:username` is public (offers, about, video, qualifications, buyers' reviews). `/coaches` finds a coach by name, place, specialty or sport.
- **Joining a roster** now needs a valid invite code, an accepted application or a purchase.

Not yet: a run against Stripe's real test mode, product images, coupons, tax/GST handling, retiring the older `programs` system.

**Goal:** a coach sells a program and gets paid.

- Stripe Connect (Express) onboarding for coaches; platform fee %
- Products: **program-only** (one-off), **virtual coaching** (monthly subscription), **squad membership** (monthly)
- Public coach page / storefront (shareable link), checkout, receipt
- Purchase → athlete account auto-linked to coach + program auto-assigned
- Coach sales dashboard (revenue, active clients)
- Note: existing `programs` and `plans` overlap — storefront sells **plans** (Block Modeler output); the older `programs` system gets retired or folded in

## Admin portal · ✅ built 2026-12-31
Requested by Henry on 2026-12-31. `/admin`, for accounts listed in `app_admins` only (added by hand in Supabase).
- **Reports:** keep, remove (hidden, can be put back) or suspend the account. Authors and reporters are told.
- **People:** find an account by name or email, suspend it or lift the suspension, give a coach a free CoachHub plan.
- **Sales, errors, overview:** store payments and CoachHub's share, app errors to clear, the last 7 days, and a log of what admins did.
- **Left out on purpose:** reading messages, training results or check-ins, signing in as someone, deleting accounts, refunds (the coach does those), adding admins.
- **Suspending doesn't end Stripe subscriptions.** The portal warns when there are any.

## Sprint 16 — Testing & verified results · ~1.5 sprints
**Goal:** a coach runs a testing day in CoachHub; results land on athlete profiles with a verification badge and post to the feed.

Already there: `athlete_assessments` table (live, unused), `personal_bests.source`, PB feed posts.

- Test catalogue with fixed protocols (`test_protocols`) — seeded from the research in `TESTING_PROTOCOLS.md`: speed, jumps/power, strength, aerobic/conditioning, plus HYROX and CrossFit benchmarks
- Testing sessions: coach picks tests + athletes → fast grid entry on tablet (multiple attempts, best-of)
- Results stored with **verification tier** (self_reported / coach_logged; lab_verified + pro_partner reserved)
- Athlete profile "Testing" tab: latest, best, history chart per test, badge per tier
- Auto feed post for PBs from testing ("New 20m best — coach-verified")
- Athletes can self-report tests (shown as self-reported)
- Migration + RLS (athlete owns visibility; coach writes for own athletes)

## Sprint 17 — Leaderboards + Explore · ~1 sprint
**Goal:** "How do I measure up?" — the Explore tab becomes the discovery home.

- Leaderboards per test, filterable by sport/position, age band, sex, region, tier
- Scopes: my squad → my club → region → everyone
- Privacy (approved): **opt-in public** — squad boards visible to teammates by default, public/regional boards only after the athlete opts in; under-18s hidden from public boards unless guardian consent; coach can restrict squad boards
- Explore page: leaderboards, people/coaches to follow, teams
- Profile fields needed: birth year, sex, region (collected in onboarding, editable in settings)

## Sprint 18 — Virtual coaching + squads · ~1.5 sprints
- Weekly athlete check-in (readiness, notes, photos/video) → coach review queue
- Coach adjusts next week from check-in (reuses Block Modeler levers)
- Squad sessions: schedule, location, attendance, capacity
- Messaging tie-ins (check-in threads)

## Sprint 19 — Multi-sport sessions · ~1.5 sprints
- Endurance session types: distance, duration, pace, HR/power zones, intervals (swim / run / bike / row)
- Zones per athlete (thresholds), session load (e.g. TSS-style)
- Block Modeler levers for endurance (volume = distance/time, intensity = zone mix)

## Sprint 20 — Key Metric + training-mode roles (existing brief) · ~1 sprint
- Per Notion: engine already in repo (`channels.ts`, 23 tests). Remaining: migration, wire `generateChannelBlock()`, `KeyMetricPanel.vue`, per-exercise Mode override. Scheduled after beta feedback.

## Sprint 21 — Coach videos + lessons · size and order not yet decided
**Goal:** a coach teaches as well as programs. Videos and lessons sit inside the training, and the coach can see who has done them. Works for any coach, sport or philosophy.

Requested by Henry 2026-12-30:
- [x] **Coach videos on exercises** (PR 11): the athlete can play the coach's video from the exercise in their session
- [x] **Video or lesson as a session item** (built 2026-12-31): the coach adds a video link, text or both to a session, the athlete ticks it off, and the coach sees which were ticked and which weren't. A session can be lessons only, so this also covers a welcome video. Stored in `exercises` with `is_lesson`; a lesson belongs to its own week, so the Block Modeler doesn't repeat it.
- [ ] **Educational content for a week or day:** a lesson module that accompanies a plan week or a single day
- [x] **Coach welcome and onboarding videos** (20270121, links in the welcome package): shown to an athlete when they join a coach (separate from the app's own onboarding in Sprint 14.5)
- [ ] **Possible paid upgrade:** the educational module as an upsell on the coach subscription; the basic subscription keeps building and sending programs, athlete completion, feedback and results

Proposals (Claude, 2026-12-30; not approved):
- **Order:** video links on exercises and the tick-off item first; decide the rest after use by Henry and the first coaches
- **Tier split:** basic = video links on exercises + one welcome video. Paid = hosted uploads, lesson modules, onboarding sequences, questions, watch tracking (hosting video is an ongoing cost)
- **More content types:** "why this week matters" intros (video or voice note) · technique checks (athlete films a rep, coach replies) · one or two questions after a lesson · how-to guides · automatic milestone messages · reusable library released week by week
- **Later:** coaches sell lessons as standalone courses (would build on the Sprint 15 storefront)

Notes:
- A tick shows the athlete marked it done, not that they watched it. Proof of watching needs our own player and tracking.
- Technique checks overlap with the Sprint 18 check-in photos/video; build one athlete upload and coach review flow for both.

## Later (sequenced, not yet sized)
- **Device data:** Strava + Garmin first (web OAuth) → Whoop, Oura → Apple Health (requires a native app) → `readiness_logs` already has HRV / resting HR / sleep / source / raw_data columns
- **Native app shell** (Capacitor) — push notifications, Apple Health, camera
- **Data-informed Block Modeler** — readiness and load suggest lever changes
- **Pro partner portal** — bulk import of team testing data, display rules (named / anonymised / averages), partner-verified tier
- **Testing Centre mode** — operator check-in, kiosk entry, device integrations (force plate, timing gates, VO2 cart), booking + payment, lab-verified tier
- **Creator subscriptions + The Locker** (kit, affiliate)
- **Club / brand accounts + marketplace**
- **Phase 2 program engine migration** (held until beta feedback)
- **AI Assist + Plan Analytics** (parked — refine and return)
- **Athlete library** (in progress): 1. consent and per-coach sharing (done, 20270112), 2. questionnaires coaches build and send (done, 20270113), 3. athlete documents (done, 20270115; athletes can pause a coach's requests, 20270117), 4. training notes (done, 20270118). Athletes upload and share for themselves; no therapist logins for now (Henry, 2026-12-31).
- **Joining a coach** (built, 20270121): one link to an offer, pay, join, then the coach's welcome package arrives as one checklist. A program can add its buyer to the roster. Files a coach sends are links for now. Raised by Henry on 2026-12-31.
- **Coach notebook** (built, 20270119): a coach's private notes on planning and training theory, with search. Raised by Henry on 2026-12-31.
- **States we do not serve** (20270114): nobody living in Washington, Nevada or Connecticut (Henry, 2026-12-31). The list is the `regions` table; tick or untick `blocked`. An age question can join the same step once Henry decides.
- **Training history timeline** (possible future feature, on hold): a view of an athlete's training history over time. Raised by Henry on 2026-12-31, who asked to note it and not build it yet.

## Decisions
- ✅ Order (2026-12-30): coach and athlete use → social → storefront → testing → leaderboards → virtual coaching → multi-sport → key metric
- ✅ Test battery: all four categories + HYROX + CrossFit, after protocol research
- ✅ Leaderboards opt-in public; under-18s off public boards without guardian consent
- ✅ Trial 14 days
- ⏳ Final name (CoachHub vs Ascend vs other) — blocks the domain and storefront branding, not the build
- ⏳ Platform fee on coach sales: built at 10%, to be confirmed
- ⏳ Coach videos + lessons (Sprint 21): build order, which parts are paid, add-on or higher tier, and links only or hosted video
