<script setup lang="ts">
const { tt } = useLanguage()
const route = useRoute()
const guides = useDocs()
const index = computed(() => guides.value.findIndex(item => item.path === route.path.replace(/\/$/, '')))
if (index.value < 0) throw createError({ statusCode: 404 })

const guide = computed(() => guides.value[index.value] ?? guides.value[0]!)
const state = reactive<{ search?: string, expanded?: boolean }>({})
const query = computed(() => state.search?.trim().toLowerCase())
const results = computed(() => {
  const term = query.value
  return guides.value.flatMap((item) => {
    if (!term || item.title.toLowerCase().includes(term) || item.intro.toLowerCase().includes(term)) {
      return [{ group: item.group, title: item.title, path: item.path }]
    }
    return item.sections
      .filter(section => [section.title, ...section.body, section.command].some(text => text?.toLowerCase().includes(term)))
      .map(section => ({
        group: item.group,
        title: item.title + ' / ' + section.title,
        path: item.path + '#' + section.id
      }))
  })
})

const neighbors = computed(() => [
  { target: guides.value[index.value - 1], label: tt('Previous'), icon: 'i-lucide-arrow-left' },
  { target: guides.value[index.value + 1], label: tt('Next'), icon: 'i-lucide-arrow-right' }
])

useSiteMeta(() => ({
  path: guide.value.path,
  title: `${guide.value.title} · Harness ${tt('Docs')}`,
  description: guide.value.intro
}))
</script>

<template>
  <div>
    <LayoutHeader />
    <main class="grid min-h-screen lg:grid-cols-[17rem_minmax(0,1fr)] xl:grid-cols-[19rem_minmax(0,1fr)_16rem]">
      <aside class="border-line max-lg:border-b lg:border-r">
        <UButton
          class="flex w-full justify-between px-5 py-4 text-ink lg:hidden"
          variant="ghost"
          trailing-icon="i-lucide-chevron-down"
          :aria-expanded="!!state.expanded"
          aria-controls="guide-list"
          @click="state.expanded = !state.expanded"
        >
          {{ tt('All guides') }}
        </UButton>
        <nav id="guide-list" class="sticky top-0 max-h-screen overflow-auto pb-6" :class="{ 'max-lg:hidden': !state.expanded }" :aria-label="tt('Documentation')">
          <div class="sticky top-0 z-10 border-b border-line bg-white p-5">
            <UInput
              v-model="state.search"
              icon="i-lucide-search"
              type="search"
              class="w-full"
              size="lg"
              :placeholder="tt('Search docs')"
              :aria-label="tt('Search docs')"
            />
          </div>
          <p v-if="!results.length" class="p-5 text-sm text-mutedcopy">{{ tt('No matches') }}</p>
          <template v-for="(item, position) in results" :key="item.path">
            <h2 v-if="item.group !== results[position - 1]?.group" class="px-6 pt-7 pb-2 text-xs font-semibold tracking-wider text-mutedcopy uppercase">
              {{ item.group }}
            </h2>
            <NuxtLink
              :to="item.path"
              class="flex items-center justify-between gap-2 px-6 py-2.5 text-sm hover:bg-zinc-100 aria-[current=page]:bg-azure aria-[current=page]:text-white"
              :aria-current="item.path === guide.path ? 'page' : undefined"
              @click="state.expanded = false"
            >
              {{ item.title }}
              <UIcon v-if="item.path === guide.path" name="i-lucide-arrow-right" class="shrink-0" />
            </NuxtLink>
          </template>
        </nav>
      </aside>
      <article class="min-w-0">
        <div class="gutter border-b border-line py-9 lg:py-12">
          <div class="flex items-center gap-2 text-sm text-azure">
            <UIcon name="i-lucide-book-open" />
            <NuxtLink to="/docs">{{ tt('Docs') }}</NuxtLink>
            <span class="text-zinc-400">/</span>
            {{ guide.group }}
          </div>
          <h1 class="mt-5 text-4xl font-semibold tracking-tighter lg:text-5xl">{{ guide.title }}</h1>
          <p class="mt-4 max-w-prose text-lg leading-relaxed text-mutedcopy">{{ guide.intro }}</p>
        </div>
        <section v-for="(section, order) in guide.sections" :id="section.id" :key="section.id" class="gutter scroll-mt-4 border-b border-line py-8 lg:py-10">
          <h2 class="text-xl font-semibold tracking-tight sm:text-2xl">
            <a :href="'#' + section.id" class="flex items-baseline gap-4 hover:text-azure">
              <span class="text-sm text-azure">{{ String(order + 1).padStart(2, '0') }}</span>
              {{ section.title }}
            </a>
          </h2>
          <template v-for="(paragraph, offset) in section.body" :key="offset">
            <p class="mt-4 max-w-prose leading-7 wrap-anywhere text-zinc-700">{{ paragraph }}</p>
            <DocsSnippet v-if="!offset && section.command" :code="section.command" />
          </template>
          <UButton
            v-if="section.link"
            :to="section.link.to"
            variant="link"
            target="_blank"
            class="mt-5 px-0 text-azure"
            trailing-icon="i-lucide-arrow-up-right"
          >
            {{ section.link.label }}
          </UButton>
        </section>
        <div class="grid grid-cols-2 divide-x divide-line border-b border-line">
          <div v-for="(neighbor, side) in neighbors" :key="side">
            <NuxtLink v-if="neighbor.target" :to="neighbor.target.path" class="flex h-full flex-col gap-2 p-5 hover:bg-zinc-100 sm:p-8" :class="{ 'items-end text-right': side }">
              <span class="flex items-center gap-2 text-sm text-mutedcopy" :class="{ 'flex-row-reverse': side }">
                <UIcon :name="neighbor.icon" />
                {{ neighbor.label }}
              </span>
              <span class="font-medium text-azure">{{ neighbor.target.title }}</span>
            </NuxtLink>
          </div>
        </div>
      </article>
      <aside class="hidden border-l border-line xl:block">
        <nav class="sticky top-0 flex flex-col gap-4 px-7 py-12 text-sm" :aria-label="tt('On this page')">
          <h2 class="font-semibold">{{ tt('On this page') }}</h2>
          <a v-for="section in guide.sections" :key="section.id" :href="'#' + section.id" class="text-mutedcopy hover:text-azure">{{ section.title }}</a>
        </nav>
      </aside>
    </main>
  </div>
</template>
