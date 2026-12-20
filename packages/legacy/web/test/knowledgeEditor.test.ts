import { createPinia, setActivePinia } from 'pinia'
import { effectScope, markRaw, ref } from 'vue'
import { expect, it, vi } from 'vitest'
import { useKnowledgeEditor } from '~/composables/knowledge/useKnowledgeEditor'
import { Scope } from '~/lib/library/types'
import { useSessionStore } from '~/stores/session.store'
import { MockTransport } from '~~/test/fixtures/transport'

function setup() {
  setActivePinia(createPinia())
  const session = useSessionStore()
  const client = markRaw(new MockTransport())
  session.transport = client
  const scope = effectScope()
  const error = ref('')
  const refresh = vi.fn(async () => {})
  const editor = scope.run(() => useKnowledgeEditor(error, refresh))!
  editor.create(Scope.USER)
  return { session, api: client.library(), error, refresh, editor, scope }
}

it('recovers separate unsaved documents and creation drafts only on the original connection', async () => {
  const { editor, api, session, scope } = setup()
  const document = await api.createDocument({ scope: Scope.USER, title: 'Original', content: 'Initial' })
  editor.editing.value!.title = 'New note'
  await editor.openDocument(document.id)
  editor.editing.value!.content = 'Unsaved'
  editor.create(Scope.USER)
  expect(editor.editing.value!.title).toBe('New note')
  await editor.openDocument(document.id)
  expect(editor.editing.value!.content).toBe('Unsaved')
  session.transport = markRaw(new MockTransport())
  editor.create(Scope.USER)
  expect(editor.editing.value!.title).toBe('')
  scope.stop()
})

it('keeps file results with the original draft and respects selection order', async () => {
  const { editor, scope } = setup()
  const slow = new File(['old'], 'old.md')
  const bytes = Promise.withResolvers<ArrayBuffer>()
  vi.spyOn(slow, 'arrayBuffer').mockReturnValue(bytes.promise)
  const pending = editor.importFile(slow)
  await editor.importFile(new File(['new'], 'new.md'))
  bytes.resolve(new TextEncoder().encode('old').buffer)
  await pending
  expect(editor.editing.value).toMatchObject({ title: 'new', content: 'new', sourceName: 'new.md' })
  const obsolete = editor.importFile(slow)
  editor.create(Scope.ORG)
  await obsolete
  expect(editor.editing.value).toMatchObject({ title: '', content: '', sourceName: '', scope: Scope.ORG })
  scope.stop()
})

it('ignores file errors after closing and reports invalid UTF-8 only for the open draft', async () => {
  const { editor, error, scope } = setup()
  const binary = new File([new Uint8Array([255])], 'bad.txt')
  const pending = editor.importFile(binary)
  editor.close()
  await pending
  expect(error.value).toBe('')
  editor.create(Scope.USER)
  await editor.importFile(binary)
  expect(error.value).toContain('bad.txt')
  scope.stop()
})

it('refreshes a successful creation once without closing a replacement draft', async () => {
  const { api, editor, refresh, scope } = setup()
  const create = vi.spyOn(api, 'createDocument')
  editor.editing.value!.title = 'Original'
  editor.editing.value!.content = 'Body'
  const pending = editor.save()
  const duplicate = editor.save()
  editor.close()
  editor.create(Scope.ORG)
  await Promise.all([pending, duplicate])
  expect(create).toHaveBeenCalledOnce()
  expect(refresh).toHaveBeenCalledOnce()
  expect(editor.editing.value?.scope).toBe(Scope.ORG)
  scope.stop()
})

it('retires document reads on reconnect and ignores errors after opening another draft', async () => {
  const { session, editor, error, scope } = setup()
  const stale = editor.openDocument('kb_runbook')
  session.transport = null
  await stale
  expect(editor.editing.value).toBeUndefined()
  session.transport = markRaw(new MockTransport())
  const read = vi.spyOn(session.transport.library(), 'readDocument').mockRejectedValueOnce(new Error('old'))
  const pending = editor.openDocument('old')
  editor.create(Scope.USER)
  await pending
  expect(read).toHaveBeenCalledOnce()
  expect(error.value).toBe('')
  scope.stop()
})

it('rejects edits to live tracker documents and requires confirmation for internal deletion', async () => {
  const { api, editor, scope, refresh } = setup()
  const remove = vi.spyOn(api, 'deleteDocument')
  const update = vi.spyOn(api, 'updateDocument')
  await editor.openDocument('conn:tracker:1')
  await editor.save()
  expect(update).not.toHaveBeenCalled()
  const document = await api.createDocument({ scope: Scope.USER, title: 'Notes', content: 'Text' })
  await editor.openDocument(document.id)
  await editor.remove()
  expect(remove).not.toHaveBeenCalled()
  expect(editor.confirming.value).toBe(true)
  await editor.remove()
  expect(remove).toHaveBeenCalledExactlyOnceWith(document.id)
  expect(refresh).toHaveBeenCalledOnce()
  expect(editor.editing.value).toBeUndefined()
  scope.stop()
})

it('allows a fresh save before the old server acknowledges its write', async () => {
  const { session, api, editor, scope, refresh } = setup()
  const old = Promise.withResolvers<Awaited<ReturnType<typeof api.createDocument>>>()
  vi.spyOn(api, 'createDocument').mockReturnValueOnce(old.promise)
  const previous = editor.save()
  session.transport = markRaw(new MockTransport())
  editor.create(Scope.USER)
  Object.assign(editor.editing.value!, { title: 'New', content: 'New server' })
  const create = vi.spyOn(session.transport.library(), 'createDocument')
  await editor.save()
  old.reject(new Error('Old connection'))
  await previous
  expect(create).toHaveBeenCalledOnce()
  expect(refresh).toHaveBeenCalledOnce()
  expect(editor.editing.value).toBeUndefined()
  scope.stop()
})
