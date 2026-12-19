import { defineStore } from 'pinia'

/** Shares the model choice between the wordmark and the connection guide. */
export const useModelStore = defineStore('model', () => {
  const models = [
    { name: 'Claude', icon: 'i-simple-icons-anthropic' },
    { name: 'GPT', icon: 'i-simple-icons-openai' },
    { name: 'Gemini', icon: 'i-simple-icons-googlegemini' },
    { name: 'DeepSeek', icon: 'i-simple-icons-deepseek' },
    { name: 'Ollama', icon: 'i-simple-icons-ollama' }
  ] as const
  const state = ref<{ index: number }>({ index: 0 })
  const active = computed<typeof models[number]>(() => models[state.value.index]!)

  function select(index: number) {
    state.value.index = index
  }

  return { models, state: state as Readonly<typeof state>, active, select }
})
