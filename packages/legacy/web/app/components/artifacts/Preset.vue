<script setup lang="ts">
import type { ArtifactPreset } from '~/lib/library/presets'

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
        class="pointer-events-none absolute inset-0 size-full text-on-accent opacity-[.23]"
        viewBox="0 0 320 174"
        preserveAspectRatio="xMidYMid slice"
        fill="none"
        stroke="currentColor"
        stroke-width="2.3"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <template v-if="preset.key === 'page'">
          <rect
            x="-24"
            y="28"
            width="114"
            height="132"
            rx="10"
          />
          <path d="M0 51H90M16 39h1m10 0h1m10 0h1M0 68h67v46H0m0 15h44M245 107h75m-75 14h55m-55 14h32" />
        </template>
        <template v-else-if="preset.key === 'docs'">
          <path d="M-10 23H65L89 47V188M65 23v19q0 5 5 5h19M12 65h41M12 82h56M12 98h48M12 114h31M236 140h89" />
          <path d="M245 124l6-17 42-42q5-5 10 0l3 3q5 5 0 10l-42 42-19 4ZM251 107l13 13M286 72l13 13" />
        </template>
        <template v-else-if="preset.key === 'sheets'">
          <path d="M0 35H75q10 0 10 10v134M0 61h85M0 92h34M0 123h85M0 154h85M34 35v140M237 176v-63q0-8 8-8h75m-83 32h83m-37-32v69" />
          <rect
            x="34"
            y="61"
            width="51"
            height="31"
            rx="3"
          />
          <rect
            x="81"
            y="88"
            width="8"
            height="8"
            fill="currentColor"
          />
        </template>
        <template v-else-if="preset.key === 'slides'">
          <rect
            x="-46"
            y="44"
            width="133"
            height="86"
            rx="8"
          />
          <path d="M0 112l29-31 17 17 10-10 18 24H0M0 141H69" />
          <circle
            cx="56"
            cy="71"
            r="7"
          />
          <rect
            x="236"
            y="69"
            width="122"
            height="80"
            rx="7"
          />
          <path d="M253 89h42m-42 14h70m-70 12h51" />
        </template>
        <template v-else-if="preset.key === 'design'">
          <path d="M-16 140C68 140 9 41 87 41M34 41h53M232 139c61 0 24-71 101-71M232 139h54" />
          <circle
            cx="34"
            cy="41"
            r="4"
          />
          <circle
            cx="286"
            cy="139"
            r="4"
          />
          <rect
            x="81"
            y="35"
            width="12"
            height="12"
            rx="2"
          />
          <rect
            x="226"
            y="133"
            width="12"
            height="12"
            rx="2"
          />
        </template>
        <template v-else-if="preset.key === 'dashboard'">
          <path d="M0 145h91M13 145v-33h15v33m12 0V83h15v62m12 0V98h15v47M0 91l26-22 20 4 35-40" />
          <circle
            cx="83"
            cy="31"
            r="4"
          />
          <circle
            cx="302"
            cy="135"
            r="64"
          />
          <circle
            cx="302"
            cy="135"
            r="39"
          />
          <path d="M238 135h25m13-29-16-19" />
        </template>
      </svg>
      <UiIcon
        :name="preset.icon"
        :size="'clamp(24px, 22cqw, 54px)'"
        class="relative text-on-accent/90"
      />
      <span
        v-if="preset.soon"
        class="absolute top-1 right-1 @3xs:top-2.5 @3xs:right-2.5 rounded-chip border border-on-accent/20 bg-ground/20 px-1.5 py-[2px] text-[10px] tracking-wide text-on-accent/80"
      >{{ tt('soon') }}</span>
    </span>
    <span
      class="mt-1.5 max-w-full truncate px-0.5 text-xs"
      :class="preset.soon ? 'text-muted' : 'text-strong'"
    >{{ preset.label }}</span>
  </button>
</template>
