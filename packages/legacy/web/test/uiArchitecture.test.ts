import { basename, dirname } from 'node:path'
import { expect, it } from 'vitest'
import { capitalize, type Component } from 'vue'

// Nuxt registers Ui components by filename, without their directory prefix.
const components = import.meta.glob<Component>('../modules/ui/components/**/*.vue', { eager: true, import: 'default' })
const stories = import.meta.glob<{ title: string, component: Component }>('../modules/ui/components/**/*.stories.ts', { eager: true, import: 'default' })

it('provides one unambiguous Nuxt name per primitive', () => {
  const names = new Map<string, string>()
  for (const path of Object.keys(components)) {
    const name = basename(path, '.vue').toLowerCase()
    expect(names.get(name), path).toBeUndefined()
    names.set(name, path)
  }
})

it('groups each primitive and its Storybook examples by role and component', () => {
  expect(Object.keys(components).length).toBeGreaterThan(0)
  expect(Object.keys(stories)).toHaveLength(Object.keys(components).length)
  for (const [path, component] of Object.entries(components)) {
    const name = basename(path, '.vue')
    const directory = name.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase()
    const role = basename(dirname(dirname(path)))
    expect(path, name).toMatch(/^\.\.\/modules\/ui\/components\/[a-z-]+\/[^/]+\/[A-Z]\w+\.vue$/)
    expect(basename(dirname(path)), name).toBe(directory)

    const story = stories[path.replace('.vue', '.stories.ts')]
    expect(story?.title, path).toBe(`${capitalize(role)}/${name}`)
    expect(story?.component, path).toBe(component)
  }
})

it('keeps composables in the domain directories scanned by Nuxt', () => {
  const sources = Object.keys(import.meta.glob('../app/composables/**/*.ts'))
  const subjects = new Map<string, string>()
  expect(sources.length).toBeGreaterThan(0)
  for (const path of sources) {
    expect(path).toMatch(/^\.\.\/app\/composables\/[a-z-]+\/use[A-Z]\w*\.ts$/)
    const subject = basename(path, '.ts')
    expect(subjects.get(subject), path).toBeUndefined()
    subjects.set(subject, path)
  }
})
