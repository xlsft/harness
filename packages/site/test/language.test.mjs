import assert from 'node:assert/strict'
import { test } from 'node:test'
import { resolveLanguage } from '../modules/locales/language.ts'

test('site respects browser order and regional tags on first visit', () => {
  assert.equal(resolveLanguage(null, ['de-DE', 'ru-RU', 'en']), 'ru')
  assert.equal(resolveLanguage(null, ['ZH-CN', 'ru']), 'zh-Hans')
  assert.equal(resolveLanguage(null, ['zh-Hans-SG']), 'zh-Hans')
  assert.equal(resolveLanguage(null, ['en-GB', 'ru']), 'en')
  assert.equal(resolveLanguage(null, ['fr']), 'en')
  assert.equal(resolveLanguage(null, []), 'en')
})

test('only a supported manual choice overrides browser preferences', () => {
  assert.equal(resolveLanguage('en', ['ru']), 'en')
  assert.equal(resolveLanguage('ru', ['zh']), 'ru')
  assert.equal(resolveLanguage('zh-Hans', ['en']), 'zh-Hans')
  assert.equal(resolveLanguage('invalid', ['ru']), 'ru')
})
