<script setup lang="ts">
/** What is waiting on the coach: applications to answer and one-off services to do. */
import { ref } from 'vue'
import BottomSheet from '@/components/ui/BottomSheet.vue'
import { decideApplication, markDelivered, shortDate, storeError, type ApplicationRow, type SaleRow } from '@/services/store'

const props = defineProps<{ applications: ApplicationRow[]; jobs: SaleRow[] }>()
const emit = defineEmits<{ (e: 'changed'): void; (e: 'message', userId: string): void }>()

const deciding = ref<{ row: ApplicationRow; accept: boolean } | null>(null)
const reply = ref('')
const busy = ref('')
const error = ref('')
const late = (o: SaleRow) => !!o.due_date && new Date(`${o.due_date}T23:59:59`) < new Date()

async function act(id: string, work: () => Promise<unknown>, fallback: string) {
  busy.value = id
  error.value = ''
  try {
    await work()
    deciding.value = null
    reply.value = ''
    emit('changed')
  } catch (e) {
    error.value = storeError(e, fallback)
  } finally {
    busy.value = ''
  }
}
const decide = () => {
  const { row, accept } = deciding.value!
  act(row.id, () => decideApplication(row.id, accept, reply.value.trim()), 'Your answer wasn’t sent. Try again.')
}
</script>

<template>
  <section v-if="props.applications.length || props.jobs.length" aria-labelledby="inbox-h" class="flex flex-col gap-3">
    <h2 id="inbox-h" class="font-display text-lg font-semibold text-gray-900">Waiting on you</h2>
    <p v-if="error && !deciding" role="alert" class="text-sm text-red-700 bg-red-50 rounded-lg px-3 py-2">{{ error }}</p>

    <article v-for="a in applications" :key="a.id" class="bg-white rounded-2xl border border-gray-200 p-4 flex flex-col gap-2">
      <p class="text-sm text-gray-700">
        <router-link v-if="a.athlete" :to="`/profile/${a.athlete.username}`" class="font-semibold text-gray-900 underline-offset-2 hover:underline">{{ a.athlete.display_name }}</router-link>
        <strong v-else class="text-gray-900">An athlete</strong>
        applied for {{ a.product?.title ?? 'coaching' }} on {{ shortDate(a.created_at) }}
      </p>
      <p class="text-sm text-gray-900 whitespace-pre-line break-words bg-gray-50 rounded-xl px-3 py-2">{{ a.message }}</p>
      <div class="flex flex-wrap gap-2">
        <button type="button" class="btn-primary min-h-[44px] text-sm" @click="deciding = { row: a, accept: true }">Accept</button>
        <button type="button" class="btn-secondary min-h-[44px] text-sm" @click="deciding = { row: a, accept: false }">Decline</button>
        <button type="button" class="min-h-[44px] px-3 text-sm font-semibold text-summit-800" @click="emit('message', a.athlete_id)">Message</button>
      </div>
    </article>

    <article v-for="o in jobs" :key="o.id" class="bg-white rounded-2xl border border-gray-200 p-4 flex flex-col gap-2">
      <div class="flex items-start justify-between gap-3">
        <p class="text-sm text-gray-700"><strong class="text-gray-900">{{ o.title }}</strong> for {{ o.buyer?.display_name ?? 'a buyer' }}, bought {{ shortDate(o.created_at) }}</p>
        <span v-if="o.due_date" :class="['text-xs font-semibold rounded-full px-2.5 py-1 flex-shrink-0', late(o) ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-800']">{{ late(o) ? 'Late, was due' : 'Due' }} {{ shortDate(o.due_date) }}</span>
      </div>
      <div v-if="o.answer" class="text-sm bg-gray-50 rounded-xl px-3 py-2">
        <p v-if="o.question" class="text-gray-600">{{ o.question }}</p>
        <p class="text-gray-900 whitespace-pre-line break-words">{{ o.answer }}</p>
      </div>
      <div class="flex flex-wrap gap-2">
        <button type="button" class="btn-primary min-h-[44px] text-sm" @click="emit('message', o.buyer_id)">Message</button>
        <button type="button" class="btn-secondary min-h-[44px] text-sm" :disabled="busy === o.id" @click="act(o.id, () => markDelivered(o.id), 'It wasn’t marked done. Try again.')">{{ busy === o.id ? 'Saving…' : 'Mark as done' }}</button>
      </div>
    </article>

    <BottomSheet v-if="deciding" :title="`${deciding.accept ? 'Accept' : 'Decline'} ${deciding.row.athlete?.display_name ?? 'this athlete'}?`" @close="deciding = null; error = ''">
      <form class="flex flex-col gap-4" @submit.prevent="decide">
        <p class="text-sm text-gray-700">
          {{ !deciding.accept ? 'They’ll be told you can’t take them on right now.'
            : deciding.row.product ? `They can now pay for ${deciding.row.product.title}. They join your roster once they do.`
            : 'They join your roster now and use one of your seats. Nothing is charged here.' }}
        </p>
        <div>
          <label class="label" for="decide-reply">Message to them (optional)</label>
          <textarea id="decide-reply" v-model="reply" rows="3" maxlength="1000" class="input"></textarea>
        </div>
        <p v-if="error" role="alert" class="text-sm text-red-700 bg-red-50 rounded-lg px-3 py-2">{{ error }}</p>
        <button type="submit" class="btn-primary min-h-[48px]" :disabled="!!busy">{{ busy ? 'Sending…' : deciding.accept ? 'Accept' : 'Decline' }}</button>
      </form>
    </BottomSheet>
  </section>
</template>
