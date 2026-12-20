import { defineStore } from 'pinia'
import { computed, shallowRef } from 'vue'
import type { Annotation } from '~/lib/session/annotations'

/** @returns The active transcript's connection to its mounted message editor. */
export const useAnnotationsStore = defineStore('annotations', () => {
  const editor = shallowRef<{
    session: string
    read: () => Annotation[]
    write: (notes: Annotation[]) => void
    focus: () => void
  }>()
  const edit = shallowRef<{ index: number, trigger: HTMLElement }>()
  const methods = {
    bind(value: NonNullable<typeof editor.value>) {
      editor.value = value
      return () => {
        if (editor.value !== value) return
        editor.value = undefined
        edit.value = undefined
      }
    },
    open(index: number, trigger: EventTarget | null) {
      if (trigger instanceof HTMLElement) edit.value = { index, trigger }
    },
    update(notes: Annotation[]) {
      editor.value?.write(notes)
      editor.value?.focus()
    }
  }
  return {
    session: computed<string | undefined>(() => editor.value?.session),
    notes: computed<Annotation[]>(() => editor.value?.read() ?? []),
    edit: edit as Readonly<typeof edit>,
    ...methods
  }
})
