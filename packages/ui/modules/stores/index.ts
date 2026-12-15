import { defineNuxtModule } from 'nuxt/kit'

export default defineNuxtModule({
  meta: { name: 'stores' },
  moduleDependencies: {
    '@pinia/nuxt': { defaults: { storesDirs: ['./stores/**/*.store.ts'] } }
  }
})
