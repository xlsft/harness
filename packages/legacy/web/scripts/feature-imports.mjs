import { dirname, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const APP_ROOT = fileURLToPath(new URL('../app/', import.meta.url))
const PACKAGE_ROOT = fileURLToPath(new URL('../', import.meta.url))
const PLATFORM_ROOT = resolve(PACKAGE_ROOT, 'modules/platform')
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
 * Keep feature views independent of sibling implementations and host adapters.
 * @type {import('eslint').Rule.RuleModule}
 */
export default {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      platform: 'Expose the host operation through a feature composable or store.',
      sibling: 'Move shared presentation to modules/ui or compose both features in their common owner.'
    }
  },
  create(context) {
    const feature = owner(context.filename)
    if (!feature) return {}

    /**
     * @param {import('estree').Literal} source Module specifier.
     * @param {boolean} typeOnly Whether the declaration is erased at runtime.
     */
    function check(source, typeOnly = false) {
      const specifier = source.value
      if (typeof specifier !== 'string') return
      const path = specifier
        .replace(/^(?:~~|@@)\//, () => PACKAGE_ROOT)
        .replace(/^(?:~|@)\//, () => APP_ROOT)
      if (path === specifier && !path.startsWith('.')) return
      const file = resolve(dirname(context.filename), path)
      if (!typeOnly && (file === PLATFORM_ROOT || file.startsWith(PLATFORM_ROOT + sep))) {
        context.report({ node: source, messageId: 'platform' })
        return
      }
      const target = owner(file)
      if (target && target !== feature) context.report({ node: source, messageId: 'sibling' })
    }

    return {
      ImportDeclaration(node) { check(node.source, 'importKind' in node && node.importKind === 'type') },
      ExportNamedDeclaration(node) { if (node.source) check(node.source, 'exportKind' in node && node.exportKind === 'type') },
      ExportAllDeclaration(node) { check(node.source, 'exportKind' in node && node.exportKind === 'type') },
      ImportExpression(node) { if (node.source.type === 'Literal') check(node.source) }
    }
  }
}
