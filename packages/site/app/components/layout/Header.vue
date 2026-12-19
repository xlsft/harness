<script setup lang="ts">
const { tt, language, languages } = useLanguage()

const items = computed(() => languages.map(({ code, label }) => ({
  label,
  active: language.value === code,
  icon: language.value === code ? 'i-lucide-check' : undefined,
  onSelect: () => { language.value = code }
})))
</script>

<template>
  <header class="gutter flex h-20 items-center justify-between border-b border-line md:h-24">
    <a href="/" aria-label="Harness" class="py-3">
      <img src="/logo-animated.svg" alt="" class="w-9 md:w-13">
    </a>
    <nav class="flex items-center gap-3 text-sm font-medium sm:gap-5 lg:gap-9 lg:text-base">
      <a class="nav hidden sm:block" href="#workspace">{{ tt('Workspace') }}</a>
      <a class="nav hidden sm:block" href="#models">{{ tt('Models') }}</a>
      <a class="nav hidden sm:block" href="#teams">{{ tt('Teams') }}</a>
      <a class="nav" href="https://github.com/xlsft/harness#readme">{{ tt('Docs') }}</a>
      <a class="nav hidden lg:block" href="https://github.com/xlsft/harness/releases">{{ tt('Changelog') }}</a>
      <a class="nav flex items-center gap-2" href="https://github.com/xlsft/harness">
        <UIcon name="i-simple-icons-github" class="size-5" />
        GitHub
      </a>
      <UDropdownMenu :items="items" :content="{ align: 'end' }">
        <button type="button" class="nav flex items-center gap-1.5" :aria-label="tt('Choose language')">
          <UIcon name="i-lucide-globe" class="size-4" />
          {{ language === 'zh-Hans' ? '中文' : language.toUpperCase() }}
          <UIcon name="i-lucide-chevron-down" class="size-3.5" />
        </button>
      </UDropdownMenu>
    </nav>
  </header>
</template>
