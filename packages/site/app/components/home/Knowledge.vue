<script setup lang="ts">
const { tt } = useLanguage()
const sources = [
  {
    name: 'Confluence',
    icon: 'i-simple-icons-confluence',
    title: () => tt('Performance targets'),
    text: () => tt('For mobile checkout, keep p95 under 500 ms. Include both median and p95 in release reports.')
  },
  {
    name: 'Linear',
    icon: 'i-simple-icons-linear',
    title: () => tt('Release checklist'),
    text: () => tt('Attach the checkout report and flag any p95 regression before rollout.')
  },
  {
    name: 'YouTrack',
    icon: 'i-lucide-book-open',
    title: () => tt('Testing on mobile'),
    text: () => tt('Measure checkout p95 on a slow mobile connection with a full cart.')
  }
]
const state = ref<{ query?: string }>({ query: 'p95' })

function highlight(text: string) {
  const query = state.value.query?.trim()
  if (!query) return [text]
  const parts: string[] = []
  const content = text.toLowerCase()
  let offset = 0
  for (let index = content.indexOf(query.toLowerCase()); index >= 0; index = content.indexOf(query.toLowerCase(), offset)) {
    parts.push(text.slice(offset, index), text.slice(index, index + query.length))
    offset = index + query.length
  }
  return [...parts, text.slice(offset)]
}

const matches = computed<typeof sources>(() => sources.filter(source =>
  [source.name, source.title(), source.text()].some(value => value.toLowerCase().includes(state.value.query?.trim().toLowerCase() ?? ''))
))
</script>

<template>
  <h3 class="demo-title">{{ tt('Search the docs your team already uses.') }}</h3>
  <p class="leading-relaxed text-zinc-300">{{ tt('Agents can search shared notes and read current pages directly from Confluence, Linear and YouTrack.') }}</p>
  <div class="divide-y divide-zinc-700 border border-zinc-700">
    <label class="flex items-center gap-3 bg-zinc-800 px-4 py-3 text-sm">
      <UIcon name="i-lucide-search" class="size-5 shrink-0 text-blue-300" />
      {{ tt('Search') }}
      <input v-model="state.query" type="search" class="min-w-0 flex-1 bg-ink px-3 py-2" maxlength="80">
      <span class="text-zinc-400">{{ matches.length }}/{{ sources.length }}</span>
    </label>
    <div v-for="source in matches" :key="source.name" class="space-y-2 px-4 py-3 text-sm">
      <div class="flex items-center gap-2 text-blue-300">
        <UIcon :name="source.icon" class="size-4 shrink-0" />
        {{ source.name }} / {{ source.title() }}
      </div>
      <p class="leading-relaxed">
        <template v-for="(part, index) in highlight(source.text())" :key="index">
          <mark v-if="index % 2" class="bg-blue-700 text-white">{{ part }}</mark>
          <template v-else>{{ part }}</template>
        </template>
      </p>
    </div>
    <button v-if="!matches.length" type="button" class="w-full p-6 text-blue-300 hover:bg-zinc-800" @click="state.query = undefined">
      {{ tt('No matches. Show all documents.') }}
    </button>
  </div>
</template>
