import { expect, it } from 'vitest'

// Nuxt registers Ui components by filename, without their directory prefix.
const components = Object.keys(import.meta.glob('../modules/ui/components/**/*.vue'))
const stories = new Set(Object.keys(import.meta.glob('../modules/ui/components/**/*.stories.ts')))

it('provides one unambiguous Nuxt name per primitive', () => {
  const names = new Map<string, string>()
  for (const path of components) {
    const name = path.split('/').pop()!.toLowerCase()
    expect(names.get(name), path).toBeUndefined()
    names.set(name, path)
  }
})

it('groups each primitive and its Storybook examples by role and component', () => {
  expect(components.length).toBeGreaterThan(0)
  for (const path of components) {
    const name = path.split('/').pop()!.replace('.vue', '')
    const directory = name.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase()
    expect(path, name).toMatch(/^\.\.\/modules\/ui\/components\/[a-z-]+\/[^/]+\/[A-Z]\w+\.vue$/)
    expect(path.split('/').at(-2), name).toBe(directory)
    expect(stories, name).toContain(path.replace('.vue', '.stories.ts'))
  }
})
