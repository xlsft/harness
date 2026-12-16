<script lang="ts">
import type { ArtifactPreset } from '~/lib/library/presets'

// The grid surrounds the icon. All instances share the same cell coordinates.
const SHEET_COLS = [-10, 36, 82, 128, 174, 220, 266, 312]
const SHEET_ROWS = [-6, 36, 78, 120, 162]
const SHEET_HOLE = new Set(['128,36', '174,36', '128,78', '174,78', '128,120', '174,120', '82,78'])
const SHEET_CELLS = SHEET_COLS.flatMap(x => SHEET_ROWS.map(y => ({ x, y }))).filter(c => !SHEET_HOLE.has(`${c.x},${c.y}`))
</script>

<script setup lang="ts">
defineProps<{ preset: ArtifactPreset }>()
</script>

<template>
  <button
    type="button"
    :data-preset="preset.key"
    :disabled="!!preset.soon"
    class="group @container flex min-w-0 flex-col text-left disabled:cursor-default"
    :title="preset.hint"
  >
    <span
      class="relative flex aspect-[16/8.7] w-full items-center justify-center overflow-hidden rounded-box transition-transform"
      :class="preset.soon ? 'grayscale brightness-[.88]' : 'group-hover:scale-[1.015]'"
      :style="{ background: preset.tint }"
    >
      <svg
        class="pointer-events-none absolute inset-0 size-full text-white/[0.09]"
        viewBox="0 0 320 180"
        preserveAspectRatio="xMidYMid slice"
        fill="none"
        stroke="currentColor"
        stroke-width="3.2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <template v-if="preset.key === 'page'">
          <!-- A page layout: rules, a hero block and text beside it. -->
          <path d="M-30 34H350" />
          <circle
            cx="16"
            cy="20"
            r="3.2"
            fill="currentColor"
            stroke="none"
          />
          <circle
            cx="30"
            cy="20"
            r="3.2"
            fill="currentColor"
            stroke="none"
          />
          <circle
            cx="44"
            cy="20"
            r="3.2"
            fill="currentColor"
            stroke="none"
          />
          <rect
            x="-24"
            y="56"
            width="110"
            height="66"
            rx="4"
          />
          <path d="M106 60h140M106 76h108M106 92h126M106 108h80" />
          <path d="M-20 148h216M-20 168h364" />
          <path d="M14 60v58" />
        </template>

        <template v-else-if="preset.key === 'docs'">
          <!-- Two columns of text, rows given air, and a pen at the foot. -->
          <path d="M-20 22h226" />
          <path d="M-20 54h158M-20 96h140M-20 138h152" />
          <path d="M170 54h160M170 96h140M170 138h170" />
          <path d="M286 160l16-16 9 9-16 16-9-2z" />
        </template>

        <template v-else-if="preset.key === 'sheets'">
          <!-- A field of cells around the icon's place, no fills. -->
          <rect
            v-for="c in SHEET_CELLS"
            :key="`${c.x},${c.y}`"
            :x="c.x"
            :y="c.y"
            width="38"
            height="30"
            rx="3"
          />
        </template>

        <template v-else-if="preset.key === 'slides'">
          <!-- A big empty slide in front, two smaller ones outside it. The title rules stop inside the frames. -->
          <rect
            x="-46"
            y="56"
            width="112"
            height="62"
            rx="5"
          />
          <path d="M-40 74H60" />
          <path d="M-30 88H24" />
          <rect
            x="86"
            y="26"
            width="148"
            height="128"
            rx="6"
          />
          <rect
            x="248"
            y="18"
            width="112"
            height="62"
            rx="5"
          />
          <path d="M254 36h100" />
          <path d="M264 50h54" />
        </template>

        <template v-else-if="preset.key === 'design'">
          <!-- Two bezier lines with their drag handles as one stroke each, and a circle and a square in the free corners. -->
          <path d="M-5 37L12 54C34 22 68 22 90 54L107 37" />
          <circle
            cx="-12"
            cy="30"
            r="4.5"
          />
          <circle
            cx="114"
            cy="30"
            r="4.5"
          />
          <path d="M213 107L230 126C252 156 286 156 308 126L325 107" />
          <circle
            cx="206"
            cy="100"
            r="4.5"
          />
          <circle
            cx="332"
            cy="100"
            r="4.5"
          />
          <circle
            cx="286"
            cy="54"
            r="16"
          />
          <rect
            x="34"
            y="132"
            width="32"
            height="32"
            rx="2"
          />
        </template>

        <template v-else-if="preset.key === 'dashboard'">
          <!-- Bars on the left, a pie chart running off the right edge with its small slice facing the centre. Nothing meets. -->
          <path d="M20 156V110M42 156V78M64 156V124M86 156V56" />
          <path d="M8 156h8M24 156h14M46 156h14M68 156h14M90 156h8" />
          <circle
            cx="304"
            cy="92"
            r="62"
          />
          <path d="M245 92H304L249 73" />
        </template>

        <template v-else>
          <!-- Something not drawn yet: a simple page with text. -->
          <rect
            x="60"
            y="26"
            width="200"
            height="128"
            rx="6"
          />
          <path d="M84 56h130M84 82h152M84 108h110" />
        </template>
      </svg>
      <UiIcon
        :name="preset.icon"
        :size="'clamp(24px, 22cqw, 54px)'"
        class="relative text-white/90"
      />
      <span
        v-if="preset.soon"
        class="absolute top-1 right-1 @3xs:top-2.5 @3xs:right-2.5 rounded-chip border border-white/20 bg-black/20 px-1.5 py-[2px] text-[10px] tracking-wide text-white/80"
      >{{ tt('soon') }}</span>
    </span>
    <span
      class="mt-1.5 max-w-full truncate px-0.5 text-xs"
      :class="preset.soon ? 'text-muted' : 'text-strong'"
    >{{ preset.label }}</span>
  </button>
</template>
