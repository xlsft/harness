import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'
import { brotliDecompressSync, gunzipSync } from 'node:zlib'

const output = new URL('../.output/public/', import.meta.url)
const headers = '\n' + readFileSync(new URL('_headers', output), 'utf8')

test('every generated guide and the homepage include working first-paint styles and hints', () => {
  for (const path of readdirSync(output, { recursive: true }).filter(path => path.endsWith('index.html'))) {
    const html = readFileSync(new URL(path, output), 'utf8')
    const route = '/' + path.replace(/index\.html$/, '')
    const hints = headers.split('\n' + route + '\n')[1]?.split(/\n(?! )/)[0]
    const css = html.match(/<noscript><link rel="stylesheet" href="([^"]+)"/)?.[1]
    assert.ok(css && hints?.includes(`<${css}>`), path)
    assert.ok(hints.includes('as=font'))
    assert.ok(html.includes('media="print" onload="this.media=\'all\'"'))
    assert.ok(html.includes('url(/_nuxt/cascadia-code-latin-wght-normal.'))
    assert.ok(html.includes('.gutter{'))
    assert.ok(headers.includes(css + '\n  Cache-Control: public, max-age=31536000, immutable'))
  }
  assert.ok(!headers.includes('/_nuxt/builds/latest.json'))
})

test('Brotli and gzip variants use the final bytes', () => {
  const paths = readdirSync(output, { recursive: true }).filter(path => path.endsWith('.br'))
  assert.ok(paths.includes('index.html.br') && paths.includes('docs/index.html.br'))
  for (const variant of paths) {
    const path = variant.slice(0, -3)
    const original = readFileSync(new URL(path, output))
    assert.ok(brotliDecompressSync(readFileSync(new URL(path + '.br', output))).equals(original), path)
    assert.ok(gunzipSync(readFileSync(new URL(path + '.gz', output))).equals(original), path)
  }
})
