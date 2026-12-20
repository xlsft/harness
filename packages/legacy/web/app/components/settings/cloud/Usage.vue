<script setup lang="ts">
import { computed } from 'vue'
import type { Usage } from '~/gen/harness/cloud/v1/cloud_pb'

const props = defineProps<{ metric: 'cpu' | 'ram', limit: number, samples: Usage[] }>()
const HISTORY_MS = 60 * 60 * 1000
const GAP_MS = 15000
const label = computed<string>(() => props.metric === 'cpu' ? tt('CPU') : tt('RAM'))
const value = (sample: Usage) => props.metric === 'cpu' ? sample.cpuCores : Number(sample.ramBytes) / 2 ** 30
const latest = computed(() => {
  const sample = props.samples.at(-1)
  return sample ? Number(value(sample).toFixed(2)) : undefined
})
const lines = computed(() => {
  const last = Date.parse(props.samples.at(-1)?.measuredAt ?? '')
  const segments: { x: number, y: number }[][] = []
  let previous = -Infinity
  for (const sample of props.samples) {
    const at = Date.parse(sample.measuredAt)
    if (!Number.isFinite(at) || at < last - HISTORY_MS) continue
    if (at - previous > GAP_MS || !segments.length) segments.push([])
    const x = 300 * (1 - (last - at) / HISTORY_MS)
    const y = 80 - 80 * Math.min(1, value(sample) / Math.max(props.limit, 1))
    segments.at(-1)!.push({ x, y })
    previous = at
  }
  return segments.map(segment => ({
    first: segment[0]!,
    last: segment.at(-1)!,
    points: segment.map(point => `${point.x},${point.y}`).join(' ')
  }))
})
</script>

<template>
  <figure class="m-0 min-w-0">
    <figcaption class="mb-2 flex flex-wrap items-baseline justify-between gap-1 text-xs">
      <span class="font-medium text-strong">{{ label }}</span>
      <span
        v-if="latest !== undefined"
        class="tabular-nums text-muted"
      >
        {{ metric === 'cpu' ? tt('{0} of {1} vCPU', [latest, limit]) : tt('{0} of {1} GiB', [latest, limit]) }}
      </span>
    </figcaption>
    <svg
      viewBox="0 0 300 80"
      preserveAspectRatio="none"
      class="h-20 w-full overflow-visible"
      :class="metric === 'cpu' ? 'text-accent' : 'text-ok'"
      aria-hidden="true"
    >
      <path
        d="M0 0H300 M0 40H300 M0 80H300"
        class="stroke-line"
        stroke-dasharray="3 3"
        vector-effect="non-scaling-stroke"
      />
      <g
        v-for="line in lines"
        :key="line.first.x"
      >
        <polygon
          :points="`${line.first.x},80 ${line.points} ${line.last.x},80`"
          fill="currentColor"
          fill-opacity=".09"
        />
        <polyline
          :points="line.points"
          fill="none"
          stroke="currentColor"
          stroke-width="1.6"
          stroke-linejoin="round"
          vector-effect="non-scaling-stroke"
        />
        <circle
          :cx="line.last.x"
          :cy="line.last.y"
          r="1.7"
          fill="currentColor"
        />
      </g>
    </svg>
    <div class="mt-1 flex justify-between text-[11px] text-muted">
      <span>{{ tt('1 hour ago') }}</span>
      <span>{{ tt('Now') }}</span>
    </div>
  </figure>
</template>
