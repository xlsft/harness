import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import zh from '../modules/locales/zh-Hans.json' with { type: 'json' }
import ru from '../modules/locales/ru.json' with { type: 'json' }

test('Russian and Simplified Chinese cover the English page copy', () => {
  const keys = new Set()
  for (const file of readdirSync('app', { recursive: true })) {
    if (!file.endsWith('.vue') && !file.endsWith('.ts')) continue
    const source = readFileSync(`app/${file}`, 'utf8')
    for (const [, text] of source.matchAll(/\btt\('([^']+)'\)/g)) {
      keys.add(text)
      assert.ok(ru[text]?.trim(), text)
      assert.ok(zh[text]?.trim(), text)
    }
  }
  assert.deepEqual(new Set(Object.keys(ru)), keys)
  assert.deepEqual(new Set(Object.keys(zh)), keys)
})
