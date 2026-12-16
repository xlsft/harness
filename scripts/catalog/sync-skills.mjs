import { writeFile, rename } from 'node:fs/promises'
import { setTimeout as wait } from 'node:timers/promises'

const token = process.env.SKILLS_SH_TOKEN || process.env.VERCEL_OIDC_TOKEN
if (!token) throw new Error('Set SKILLS_SH_TOKEN or VERCEL_OIDC_TOKEN')
const skills = new Map()
const links = new Map()
let skipped = 0
async function read(path) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const response = await fetch('https://skills.sh/api/v1/skills' + path, {
      redirect: 'error', headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
      signal: AbortSignal.timeout(30000)
    }).catch(() => undefined)
    if (response?.ok) return response.json()
    if (response && response.status < 500 && response.status !== 429) throw new Error('skills.sh HTTP ' + response.status)
    await wait(response?.status === 429 ? (Number(response.headers.get('retry-after')) || 60) * 1000 : 1000 * 2 ** attempt)
  }
  throw new Error('skills.sh retry limit reached')
}
function add(item) {
  const {source, slug, name, installs} = item
  const url = URL.parse(item.url)
  if (item.sourceType !== 'github' || item.id !== source + '/' + slug || !/^[\w.-]+\/[\w.-]+\/[\w.-]+$/.test(item.id)) {
    if (url && ['https://skills.sh', 'https://www.skills.sh'].includes(url.origin) && !url.username && !url.password && !url.search && !url.hash && url.pathname.length > 1) {
      links.set(url.pathname, url.origin + url.pathname)
    } else skipped++
    return
  }
  if (item.id.includes('..') || item.id.split('/').includes('.') || !Number.isSafeInteger(installs) || installs < 0) {
    skipped++
    return
  }
  if (!skills.has(item.id)) skills.set(item.id, {id:item.id, installs, ...(name && name !== slug && typeof name === 'string' ? {name} : {})})
}
async function listing(view, page) {
  const result = await read('?view=' + view + '&per_page=500&page=' + page)
  if (result.pagination?.page !== page || !Array.isArray(result.data)) throw new Error('Invalid page ' + page)
  result.data.forEach(add)
  return result.pagination
}
for (const view of ['all-time', 'trending', 'hot']) {
  const first = await listing(view, 0)
  console.log(view, first)
  const pages = Math.ceil(first.total / first.perPage)
  if (!Number.isSafeInteger(pages) || pages > 500) throw new Error('Unexpected page count')
  let last = first
  for (let i = 1; i < pages && last.hasMore; i += 9) {
    const batch = Array.from({length: Math.min(9, pages - i)}, (_, j) => i + j)
    last = (await Promise.all(batch.map(page => listing(view, page)))).at(-1)
    if (i % 27 === 1) console.log(view, i, skills.size)
    await wait(1200)
  }
  for (let page = pages; last.hasMore && page < 500; page++) last = await listing(view, page)
}
const curated = await read('/curated')
for (const owner of curated.data) owner.skills.forEach(add)
if (!skills.size) throw new Error('No skills found')
const external = new URL('../../packages/server/src/skills/skills-sh-links.json',import.meta.url)
const file = new URL('../../packages/server/src/skills/skills-sh.json', import.meta.url)
const rows = [...skills.values()].sort((a,b) => a.id < b.id ? -1 : 1)
await writeFile(new URL(file.href + '.tmp'), '[\n' + rows.map(row => JSON.stringify(row)).join(',\n') + '\n]\n')
await rename(new URL(file.href + '.tmp'), file)
await writeFile(external, JSON.stringify([...links.values()].sort(), null, 2) + '\n')
console.log('Saved', skills.size, 'Additional links', links.size, 'Skipped', skipped)
