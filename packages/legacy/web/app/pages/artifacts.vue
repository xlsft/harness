<script setup lang="ts">
// Artifacts page (MainArtifactsGrid / MainArtifactsList): sidebar + grid or list (?view=list).
const route = useRoute()
const router = useRouter()
const view = computed<'grid' | 'list'>({
  get: () => route.query.view === 'list' ? 'list' : 'grid',
  set: v => router.replace({ query: { ...route.query, view: v === 'grid' ? undefined : v } })
})
</script>

<template>
  <PageFrame>
    <ArtifactsPage v-model:view="view" />
  </PageFrame>
</template>
