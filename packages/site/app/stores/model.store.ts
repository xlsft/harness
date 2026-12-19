import { defineStore } from 'pinia'

/** Tracks the example connection selected in the hero wordmark. */
export const useModelStore = defineStore('model', () => {
  const models = [
    { name: 'Claude', icon: 'i-simple-icons-anthropic' },
    { name: 'ChatGPT', icon: 'i-simple-icons-openai' },
    { name: 'Ollama', icon: 'i-simple-icons-ollama' },
    { name: 'Copilot CLI', icon: 'i-simple-icons-githubcopilot' }
  ] as const
  const state = ref<{ index: number }>({ index: 0 })
  const active = computed<typeof models[number]>(() => models[state.value.index]!)

  function select(index: number) {
    state.value.index = index
  }

  return { models, state: state as Readonly<typeof state>, active, select }
})
