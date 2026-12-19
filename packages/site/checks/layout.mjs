import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const page = readFileSync(new URL('../.output/public/index.html', import.meta.url), 'utf8')

test('workspace reserves space for every panel before hydration', () => {
  const section = page.split('<section id="workspace"')[1].split('</section>')[0]
  const controls = [...section.matchAll(/aria-controls="([^"]+)"/g)].map(match => match[1])
  const panels = section.match(/<[^>]*\binert:invisible\b[^>]*>/g)
  assert.equal(controls.length, 5)
  assert.deepEqual(panels.map(tag => tag.match(/id="([^"]+)"/)?.[1]), controls)
  assert.equal(panels.filter(tag => !/\sinert(?:\s|=|>)/.test(tag)).length, 1)
  for (const panel of panels) {
    assert.match(panel, /\bcol-start-1\b/)
    assert.match(panel, /\brow-start-1\b/)
    assert.match(panel, /\bgrid-rows-subgrid\b/)
    assert.match(panel, /\brow-span-2\b/)
    assert.doesNotMatch(panel, /\bhidden\b/)
  }
})

test('installation has one Docker command and links to the deployment guide', () => {
  const install = page.split('<section id="install"')[1].split('</section>')[0]
  assert.equal(install.match(/docker run/g)?.length, 1)
  assert.ok(install.includes('/docs/deployment'))
  assert.doesNotMatch(install, /team-url|Install the CLI|aria-controls=/)
})

test('all four connection methods are visible together', () => {
  const models = page.split('<section id="models"')[1].split('</section>')[0]
  assert.equal(models.match(/<li\b/g)?.length, 4)
  assert.doesNotMatch(models, /<button|\sinert\b/)
})

test('the cloud diagram has no interactive controls', () => {
  const cloud = page.split('id="example-session"')[1].split('id="example-remote"')[0]
  assert.doesNotMatch(cloud, /<button|aria-pressed|tabindex=/)
  for (const session of ['checkout', 'api', 'mobile']) {
    const group = cloud.split(`<g data-route="${session}"`)[1].split('</g>')[0]
    assert.ok(group.match(/class="cloud-pulse stroke-white"/g).length >= 2)
    assert.equal(group.match(/cloud-outbound/g).length, 1)
  }
})

test('Ask Agent is a passive annotation on the report', () => {
  const report = page.split('id="example-artifact"')[1].split('id="example-session"')[0]
  assert.match(report, /Ask Agent\s*<\/span>/)
  assert.doesNotMatch(report, /<textarea/)
})

test('workspace previews contain no controls or links', () => {
  const previews = page.split('id="example-artifact"')[1].split('</section>')[0]
  assert.doesNotMatch(previews, /<(button|input|textarea|select|a)\b|tabindex=/)
})

test('hero wordmark has no participant labels or model controls', () => {
  const word = page.split('<h1')[1].split('<h2')[0]
  assert.match(word, /<svg aria-hidden="true"/)
  assert.doesNotMatch(word, /<button|<select|aria-haspopup|data-model|collaborators|Mia|Alex/)
})

test('hero stripes sweep continuously between two endpoints', () => {
  const sweep = page.match(/<animateTransform[^>]*attributeName="gradientTransform"[^>]*>/)?.[0]
  assert.ok(sweep)
  assert.match(sweep, /from="-600 0" to="1200 0"/)
  assert.doesNotMatch(sweep, /keyTimes=|values=/)
})

test('documentation navigation resolves to complete static guides', () => {
  const header = page.split('</header>')[0]
  assert.match(header, /href="\/docs"/)
  assert.doesNotMatch(header, /Changelog/)
  const root = readFileSync(new URL('../.output/public/docs/index.html', import.meta.url), 'utf8')
  const paths = new Set([...root.matchAll(/href="(\/docs(?:\/[a-z-]+)?)"/g)].map(link => link[1]))
  assert.ok(paths.size >= 16)
  for (const path of paths) {
    const html = readFileSync(new URL(`../.output/public${path}/index.html`, import.meta.url), 'utf8')
    assert.match(html, /<article\b/)
    assert.match(html, /<h1\b/)
    assert.ok(html.includes('id="guide-list"'))
  }
})

test('static pages preload the local font without fetching another payload or speculative chunks', () => {
  for (const html of [page, readFileSync(new URL('../.output/public/docs/index.html', import.meta.url), 'utf8')]) {
    assert.match(html, /rel="preload" as="font"[^>]+cascadia-code-latin-wght-normal\.[\w-]+\.woff2/)
    assert.doesNotMatch(html, /_payload\.json|rel="prefetch"/)
    assert.match(html, /<select[^>]+aria-label="Choose language"/)
    assert.match(html, /i-lucide\\:globe\)\{[^}]*data:image\/svg/)
  }
  assert.match(page, /src="\/_nuxt\/mascot-cat\.[\w-]+\.svg"/)
})

test('canonical links and structured data identify each public page', () => {
  for (const path of ['/', '/docs', '/docs/deployment']) {
    const html = readFileSync(new URL('../.output/public' + path.replace(/\/$/, '') + '/index.html', import.meta.url), 'utf8')
    const url = 'https://harness.xlsft.com' + path
    assert.ok(html.includes(`rel="canonical" href="${url}"`))
    const schema = JSON.parse(html.match(/<script[^>]+type="application\/ld\+json"[^>]*>(.*?)<\/script>/)?.[1])
    assert.equal(schema.url, url)
    assert.equal(schema['@type'], path === '/' ? 'SoftwareApplication' : 'TechArticle')
    assert.equal(schema.inLanguage, 'en')
  }
})
