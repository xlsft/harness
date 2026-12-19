import { defineStore } from 'pinia'

/** Shares the connection choice between the wordmark and the connection guide. */
export const useModelStore = defineStore('model', () => {
  const models = [
    { name: 'Claude', icon: 'i-simple-icons-anthropic', label: 'API' },
    { name: 'ChatGPT', icon: 'i-simple-icons-openai', label: 'ChatGPT' },
    { name: 'Ollama', icon: 'i-simple-icons-ollama', label: 'Ollama' },
    { name: 'Copilot CLI', icon: 'i-simple-icons-githubcopilot', label: 'ACP' }
  ] as const
  const state = ref<{ index: number }>({ index: 0 })
  const active = computed<typeof models[number]>(() => models[state.value.index]!)

  function select(index: number) {
    state.value.index = index
  }

  return { models, state: state as Readonly<typeof state>, active, select }
})
