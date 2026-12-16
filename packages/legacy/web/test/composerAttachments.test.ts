// @vitest-environment happy-dom
import { effectScope, nextTick, ref } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { useComposerAttachments } from '~/composables/composer/useComposerAttachments'
import { composerFile, type ComposerFile, type ComposerMode } from '~/utils/composer'

afterEach(() => vi.restoreAllMocks())

function setup(initial: ComposerFile[] = []) {
  const scope = effectScope()
  const files = ref<ComposerFile[]>(initial)
  const mode = ref<ComposerMode>('normal')
  const focus = vi.fn()
  let serial = 0
  const create = vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:${++serial}`)
  const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
  const attachments = scope.run(() => useComposerAttachments(files, mode, focus))!
  return { attachments, files, mode, focus, create, revoke, scope }
}

it('shares a thumbnail across duplicates and edits only the selected attachment', async () => {
  const image = new File(['original'], 'image.png')
  const edit = new File(['edit'], 'preview.png')
  const { attachments, files, focus, create, revoke, scope } = setup([composerFile(image), composerFile(image)])
  try {
    expect(create).toHaveBeenCalledExactlyOnceWith(image)
    attachments.previewing.value = files.value[1]
    attachments.closePreview(edit)
    await nextTick()
    expect(files.value.map(item => item.file)).toEqual([image, edit])
    expect(attachments.previewing.value).toBeUndefined()
    expect(focus).toHaveBeenCalledOnce()
    expect(create).toHaveBeenCalledTimes(2)
    expect(revoke).not.toHaveBeenCalled()
    attachments.remove(0)
    await nextTick()
    expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:1')
    expect(attachments.thumbnail(files.value[0]!)).toBe('blob:2')
  } finally {
    scope.stop()
  }
  expect(revoke.mock.calls).toEqual([['blob:1'], ['blob:2']])
})

it('intercepts file pastes only in message mode and leaves plain text to the field', () => {
  const { attachments, files, mode, scope } = setup()
  try {
    const data = new DataTransfer()
    data.setData('text/plain', 'clipboard text')
    function paste() {
      const event = new ClipboardEvent('paste', { clipboardData: data, cancelable: true })
      attachments.paste(event)
      return event.defaultPrevented
    }
    expect(paste()).toBe(false)
    data.items.add(new File(['note'], 'note.txt'))
    mode.value = 'shell'
    expect(paste()).toBe(false)
    mode.value = 'memory'
    expect(paste()).toBe(false)
    mode.value = 'normal'
    expect(paste()).toBe(true)
    expect(files.value.map(file => file.name)).toEqual(['note.txt'])
  } finally {
    scope.stop()
  }
})

it('clears the picker for reselection and preserves validation when files arrive by drop', () => {
  const { attachments, files, scope } = setup([{ name: 'pending', size: 10, progress: 20 }])
  try {
    const input = document.createElement('input')
    input.type = 'file'
    const data = new DataTransfer()
    data.items.add(new File(['notes'], 'notes.txt'))
    input.files = data.files
    input.addEventListener('change', attachments.pick)
    input.dispatchEvent(new Event('change'))
    expect(input.value).toBe('')
    expect(attachments.uploading.value).toBe(true)
    expect(attachments.rejected.value).toBe(false)
    attachments.remove(0)
    expect(attachments.uploading.value).toBe(false)
    const drop = new DataTransfer()
    drop.items.add(new File(['archive'], 'archive.zip', { type: 'application/zip' }))
    attachments.dragging.value = 1
    const event = new DragEvent('drop')
    Object.defineProperty(event, 'dataTransfer', { value: drop })
    attachments.drop(event)
    expect(attachments.dragging.value).toBe(0)
    expect(files.value.map(file => file.name)).toEqual(['notes.txt', 'archive.zip'])
    expect(attachments.rejected.value).toBe(true)
  } finally {
    scope.stop()
  }
})
