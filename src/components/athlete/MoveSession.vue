<script setup lang="ts">
/** Lets an athlete move a session to another day. Warns, but doesn't block, when that day is taken. */
import { ref } from 'vue'
import { assignmentsService, type Assignment } from '@/services/assignments'

const props = defineProps<{ assignment: Assignment }>()
const emit = defineEmits<{ moved: [] }>()

const open = ref(false)
const date = ref(props.assignment.assigned_date)
const saving = ref(false)
const message = ref('')
/** The day the athlete has been warned about; moving there again confirms it */
const warnedDate = ref('')

function start() {
  date.value = props.assignment.assigned_date
  message.value = ''
  warnedDate.value = ''
  open.value = true
}

async function move() {
  if (!date.value || saving.value) return
  if (date.value === props.assignment.assigned_date) {
    open.value = false
    return
  }
  saving.value = true
  message.value = ''
  try {
    if (warnedDate.value !== date.value) {
      const others = await assignmentsService.sessionsOnDay(props.assignment.athlete_id, date.value, props.assignment.id)
      if (others.length) {
        warnedDate.value = date.value
        message.value = `You already have ${others.join(' and ')} that day.`
        return
      }
    }
    await assignmentsService.rescheduleAssignment(props.assignment.id, date.value)
    open.value = false
    emit('moved')
  } catch (e) {
    message.value = e instanceof Error ? e.message : 'Could not move this session.'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div>
    <button v-if="!open" class="py-2 text-sm font-semibold text-summit-600" @click="start">Move to another day</button>
    <div v-else class="space-y-2">
      <label class="block text-sm font-medium text-gray-700">
        New day
        <input
          v-model="date"
          type="date"
          class="mt-1 block w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-summit-500"
        />
      </label>
      <p v-if="message" role="alert" class="text-sm text-amber-800 bg-amber-50 rounded-lg px-3 py-2">{{ message }}</p>
      <div class="flex gap-2">
        <button class="btn-secondary btn-sm flex-1" @click="open = false">Cancel</button>
        <button class="btn-primary btn-sm flex-1" :disabled="saving || !date" @click="move">
          {{ warnedDate && warnedDate === date ? 'Move anyway' : 'Move' }}
        </button>
      </div>
    </div>
  </div>
</template>
