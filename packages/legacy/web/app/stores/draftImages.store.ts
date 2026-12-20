import { defineStore } from 'pinia'
import { shallowRef } from 'vue'

/** @returns Access to the active message editor for attaching a copy of a transcript image. */
export const useDraftImagesStore = defineStore('draftImages', () => {
  const editor = shallowRef<{ session: string, add: (file: File) => void }>()
  const methods = {
    bind(session: string, add: (file: File) => void) {
      const target = { session, add }
      editor.value = target
      return () => {
        if (editor.value === target) editor.value = undefined
      }
    },
    resolve(session: string) {
      const target = editor.value
      if (!target || target.session !== session) return
      return (file: File) => {
        if (editor.value !== target) return false
        target.add(file)
        return true
      }
    }
  }
  return methods
})
