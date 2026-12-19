<script setup lang="ts">
const { tt, language, requested, languages, select } = useLanguage()

const locale = computed({ get: () => requested.value, set: select })
</script>

<template>
  <header class="gutter flex h-20 items-center justify-between border-b border-line md:h-24">
    <a href="/" aria-label="Harness" class="py-3">
      <img src="~/assets/svg/logo-animated.svg" width="232" height="155" fetchpriority="high" alt="" class="w-9 md:w-13">
    </a>
    <nav class="flex items-center gap-3 text-sm font-medium sm:gap-5 lg:gap-9 lg:text-base">
      <a class="nav hidden sm:block" href="/#workspace">{{ tt('Workspace') }}</a>
      <a class="nav hidden sm:block" href="/#models">{{ tt('Models') }}</a>
      <a class="nav hidden sm:block" href="/#teams">{{ tt('Teams') }}</a>
      <NuxtLink no-prefetch class="nav" active-class="text-azure" to="/docs">{{ tt('Docs') }}</NuxtLink>
      <a class="nav flex items-center gap-2" href="https://github.com/xlsft/harness">
        <UIcon name="i-simple-icons-github" class="size-5" />
        GitHub
      </a>
      <label class="nav relative flex items-center gap-1.5 focus-within:outline-2 focus-within:outline-azure">
        <UIcon name="i-lucide-globe" class="size-4" />
        {{ language === 'zh-Hans' ? '中文' : language.toUpperCase() }}
        <UIcon name="i-lucide-chevron-down" class="size-3.5" />
        <select v-model="locale" class="absolute inset-0 size-full cursor-pointer opacity-0" :aria-label="tt('Choose language')">
          <option v-for="{ code, label } in languages" :key="code" :lang="code" :value="code">{{ label }}</option>
        </select>
      </label>
    </nav>
  </header>
</template>
