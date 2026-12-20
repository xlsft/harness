import { create } from '@bufbuild/protobuf'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, expect, it, vi } from 'vitest'
import { Scope } from '~/gen/harness/common/v1/scope_pb'
import { SyncService, DocumentKind, DocumentSchema, ListChangesResponseSchema, PutDocumentRequestSchema, PutDocumentResponseSchema } from '~/gen/harness/sync/v1/sync_pb'
import { useSessionStore } from '~/stores/session.store'
import { useStylesStore } from '~/stores/styles.store'
import { MockTransport } from '~~/test/fixtures/transport'

beforeEach(() => {
  setActivePinia(createPinia())
  useSessionStore().transport = new MockTransport({ tick: 0 })
})

it('inherits the organization view and preserves other preferences when clearing a personal override', async () => {
  const styles = useStylesStore()
  const sync = useSessionStore().transport!.rpc(SyncService)
  const user = create(DocumentSchema, { id: 'u', scope: Scope.USER, kind: DocumentKind.SETTINGS, key: 'user', version: 42n, content: '{"transcriptView":"thinking","outputStyle":"concise","model":"x"}' })
  const org = create(DocumentSchema, { id: 'o', scope: Scope.ORG, kind: DocumentKind.SETTINGS, key: 'user', content: '{"transcriptView":"focus"}' })
  vi.spyOn(sync, 'listChanges').mockResolvedValue(create(ListChangesResponseSchema, {
    changes: [user, org].map(value => ({ change: { case: 'document', value } }))
  }))
  const put = vi.spyOn(sync, 'putDocument').mockResolvedValue(create(PutDocumentResponseSchema, {
    result: { case: 'document', value: { ...user, version: 43n, content: '{"outputStyle":"concise","model":"x"}' } }
  }))
  await styles.read()
  expect(styles.view('a')).toBe('thinking')
  styles.setView('a', 'verbose')
  await styles.saveDefault(Scope.USER, 'transcriptView')
  expect(put.mock.calls[0]?.[0]).toMatchObject({ baseVersion: 42n, content: '{"outputStyle":"concise","model":"x"}' })
  expect(styles.view('a')).toBe('verbose')
  expect(styles.view('b')).toBe('focus')
  useSessionStore().transport = null
  expect(styles.view('a')).toBe('normal')
})

it('rejects built-in preset names before writing', async () => {
  const styles = useStylesStore()
  await expect(styles.save(create(PutDocumentRequestSchema, {
    ref: { scope: Scope.USER, kind: DocumentKind.OUTPUT_STYLE, key: 'Concise' }, baseVersion: 0n, content: 'replacement'
  }))).rejects.toThrow('unique style name')
})

it.each([Scope.USER, Scope.ORG])('keeps a selected preset in scope %i until another default is chosen', async (scope) => {
  const styles = useStylesStore()
  const sync = useSessionStore().transport!.rpc(SyncService)
  const preset = create(DocumentSchema, { scope, kind: DocumentKind.OUTPUT_STYLE, id: 'style', version: 50000000000000001n, key: 'Review', content: 'Review carefully.' })
  const put = vi.spyOn(sync, 'putDocument')
    .mockResolvedValueOnce(create(PutDocumentResponseSchema, { result: { case: 'document', value: preset } }))
    .mockResolvedValueOnce(create(PutDocumentResponseSchema, { result: { case: 'document', value: {
      id: 'prefs', scope, key: 'user', kind: DocumentKind.SETTINGS, content: '{"outputStyle":"Review"}'
    } } }))
  await styles.save(create(PutDocumentRequestSchema, {
    ref: { scope, kind: preset.kind, key: preset.key }, baseVersion: 0n, content: preset.content
  }))
  expect(styles.presets).toEqual([preset])
  await styles.saveDefault(scope, 'outputStyle', preset.key)
  expect(put.mock.calls[1]?.[0]).toMatchObject({ ref: { scope, kind: DocumentKind.SETTINGS }, content: '{"outputStyle":"Review"}' })
  await expect(styles.remove(preset)).rejects.toThrow('another default')
})
