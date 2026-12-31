<script setup lang="ts">
/** One measure over time: bars for counts, a line for results. */
import { computed } from 'vue'
import { Bar, Line } from 'vue-chartjs'
import { BarElement, CategoryScale, Chart, LinearScale, LineElement, PointElement, Tooltip } from 'chart.js'

Chart.register(BarElement, CategoryScale, LinearScale, LineElement, PointElement, Tooltip)

const props = defineProps<{
  type: 'bar' | 'line'
  labels: string[]
  values: (number | null)[]
  /** Read out in place of the picture */
  summary: string
  format?: (v: number) => string
  min?: number
  max?: number
  /** Whole numbers only on the scale */
  whole?: boolean
}>()

const COLOR = '#5b21b6' // summit-800: canvas can't read Tailwind classes
const show = (v: number) => (props.format ? props.format(v) : String(v))

const data = computed(() => ({
  labels: props.labels,
  datasets: [{
    data: props.values,
    backgroundColor: COLOR, borderColor: COLOR,
    borderRadius: 4, maxBarThickness: 24,
    borderWidth: props.type === 'line' ? 2 : 0,
    pointRadius: 4, pointHoverRadius: 6, spanGaps: true,
  }],
}))
const options = computed(() => ({
  responsive: true,
  maintainAspectRatio: false,
  animation: false as const,
  interaction: { mode: 'index' as const, intersect: false },
  plugins: {
    legend: { display: false },
    tooltip: { displayColors: false, callbacks: { label: (c: any) => show(c.parsed.y) } },
  },
  scales: {
    x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkipPadding: 16, color: '#4b5563' } },
    y: {
      beginAtZero: props.type === 'bar', min: props.min, max: props.max, border: { display: false },
      grid: { color: '#f3f4f6' },
      ticks: { maxTicksLimit: 5, color: '#4b5563', callback: (v: any) => show(Number(v)), ...(props.whole ? { precision: 0 } : {}) },
    },
  },
}))
</script>

<template>
  <div class="h-48" role="img" :aria-label="summary">
    <Bar v-if="type === 'bar'" :data="data" :options="options" />
    <Line v-else :data="data" :options="options" />
  </div>
</template>
