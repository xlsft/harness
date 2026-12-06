// XH-25: the global search's `@` contexts — a screen opens it on one, and typing it switches the kind without the
// prefix becoming part of what is searched.
import { describe, expect, it } from 'vitest'
import { parseSearchQuery } from '~/lib/search'

describe('search contexts', () => {
  it('reads the kind off the prefix and keeps the rest for the search', () => {
    expect(parseSearchQuery('@artifacts ')).toEqual({ kind: 'artifacts', text: '' })
    expect(parseSearchQuery('@artifacts release notes')).toEqual({ kind: 'artifacts', text: 'release notes' })
    expect(parseSearchQuery('  @code gateway ')).toEqual({ kind: 'code', text: 'gateway' })
    expect(parseSearchQuery('@sessions')).toEqual({ kind: 'sessions', text: '' })
    expect(parseSearchQuery('@projects harness')).toEqual({ kind: 'projects', text: 'harness' })
  })

  it('leaves ordinary text, and a lone @, alone', () => {
    expect(parseSearchQuery('artifacts')).toEqual({ kind: null, text: 'artifacts' })
    expect(parseSearchQuery('@unknown thing')).toEqual({ kind: null, text: '@unknown thing' })
    expect(parseSearchQuery('mail @home')).toEqual({ kind: null, text: 'mail @home' })
    expect(parseSearchQuery('  spaced  ')).toEqual({ kind: null, text: 'spaced' })
  })
})
