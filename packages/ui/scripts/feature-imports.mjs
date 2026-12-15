import { dirname, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const APP_ROOT = fileURLToPath(new URL('../app/', import.meta.url))
const COMPONENTS_ROOT = resolve(APP_ROOT, 'components')

/**
 * @param {string} path Absolute source path.
 * @returns The owning component directory, if any.
 */
function owner(path) {
  const [feature, file] = relative(COMPONENTS_ROOT, path).split(sep)
  if (file && feature !== '..') return feature
}

/**
 * Keep feature components independent of their siblings, including through Nuxt aliases.
 * @type {import('eslint').Rule.RuleModule}
 */
export default {
  meta: {
    type: 'problem',
    schema: [],
    messages: { sibling: 'Move shared presentation to modules/ui or compose both features in their common owner.' }
  },
  create(context) {
    const feature = owner(context.filename)
    if (!feature) return {}

    /** @param {import('estree').Literal} source Module specifier. */
    function check(source) {
      const specifier = source.value
      if (typeof specifier !== 'string') return
      const path = specifier.replace(/^(?:~|@|~~\/app|@@\/app)\//, () => APP_ROOT)
      if (path === specifier && !path.startsWith('.')) return
      const target = owner(resolve(dirname(context.filename), path))
      if (target && target !== feature) context.report({ node: source, messageId: 'sibling' })
    }

    return {
      ImportDeclaration(node) { check(node.source) },
      ExportNamedDeclaration(node) { if (node.source) check(node.source) },
      ExportAllDeclaration(node) { check(node.source) },
      ImportExpression(node) { if (node.source.type === 'Literal') check(node.source) }
    }
  }
}
