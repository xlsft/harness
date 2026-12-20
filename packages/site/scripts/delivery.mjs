import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { brotliCompressSync, constants, gzipSync } from 'node:zlib'
import { parse } from 'postcss'

const output = new URL('../.output/public/', import.meta.url)
const headers = []
const styles = new Map()
const COMPRESSION_MIN_BYTES = 1024

function inlineStyles(html, href) {
  if (!styles.has(href)) styles.set(href, parse(readFileSync(new URL(href.slice(1), output), 'utf8')))
  const root = styles.get(href).clone()
  const classes = new Set()
  for (const [, value] of html.matchAll(/\bclass="([^"]+)"/g)) {
    for (const token of value.split(/\s+/)) classes.add(token)
  }

  // Preserve layers, nested rules and ambiguous selectors. Only discard provably absent utilities.
  root.walkRules((rule) => {
    if (rule.selector.includes(',')) return
    const name = /^\.((?:[\w-]|\\[^\da-fA-F])+)(?=[:[\s>+~.]|$)/.exec(rule.selector)?.[1]
    if (name && !classes.has(name.replace(/\\(.)/g, '$1'))) rule.remove()
  })
  const css = root.toString().replaceAll('url(./', 'url(/_nuxt/').replaceAll('url(../', 'url(/')
  if (!css || /<\/style/i.test(css)) return html
  const tag = `<link rel="stylesheet" href="${href}" crossorigin>`
  const deferred = tag.replace(' crossorigin>', ' crossorigin media="print" onload="this.media=\'all\'">')
  return html.replace(tag, () => `<style>${css}</style>${deferred}<noscript>${tag}</noscript>`)
}

function renderPage(path, html) {
  const href = /<link rel="stylesheet" href="(\/_nuxt\/entry\.[\w-]+\.css)" crossorigin>/.exec(html)?.[1]
  if (!href) return html
  const font = /href="(\/_nuxt\/cascadia-code-latin-wght-normal\.[\w-]+\.woff2)"/.exec(html)?.[1]
  const route = '/' + path.replace(/index\.html$/, '')
  for (const url of route === '/' || !route.endsWith('/') ? [route] : [route, route.slice(0, -1)]) {
    headers.push(url, '  Cache-Control: private, max-age=30, must-revalidate', `  Link: <${href}>; rel=preload; as=style; crossorigin`)
    if (font) headers.push(`  Link: <${font}>; rel=preload; as=font; type="font/woff2"; crossorigin`)
  }
  return inlineStyles(html, href)
}

for (const path of readdirSync(output, { recursive: true })) {
  if (!/\.(html|css|js|svg|json|woff2)$/.test(path)) continue
  if (/^_nuxt\/[^/]+\.(css|js|svg|woff2)$/.test(path)) {
    headers.push('/' + path, '  Cache-Control: public, max-age=31536000, immutable')
  }
  if (path.endsWith('.woff2')) continue
  const file = new URL(path, output)
  let data = readFileSync(file)
  if (path.endsWith('.html')) {
    data = Buffer.from(renderPage(path, data.toString()))
    writeFileSync(file, data)
  }
  if (data.length < COMPRESSION_MIN_BYTES) continue
  writeFileSync(new URL(path + '.gz', output), gzipSync(data, { level: 9 }))
  writeFileSync(new URL(path + '.br', output), brotliCompressSync(data, {
    params: { [constants.BROTLI_PARAM_QUALITY]: 9 }
  }))
}

writeFileSync(new URL('_headers', output), headers.join('\n') + '\n')
