// @ts-check
import featureImports from './scripts/feature-imports.mjs'
import withNuxt from './.nuxt/eslint.config.mjs'
import betterTailwindcss from 'eslint-plugin-better-tailwindcss'
import { getDefaultAttributes } from 'eslint-plugin-better-tailwindcss/api/defaults'

export default withNuxt(
  {
    files: ['app/**/*.vue', 'modules/ui/**/*.vue'],
    rules: {
      'no-restricted-globals': ['error', {
        checkGlobalObject: true,
        globals: [
          { name: 'fetch', message: 'Use a domain operation or platform adapter.' },
          { name: 'localStorage', message: 'Keep browser persistence in a composable or adapter.' },
          { name: 'sessionStorage', message: 'Keep browser persistence in a composable or adapter.' }
        ]
      }]
    }
  },
  {
    files: ['app/components/**/*.{vue,ts}'],
    plugins: { architecture: { rules: { 'feature-imports': featureImports } } },
    rules: { 'architecture/feature-imports': 'error' }
  },
  {
    files: ['app/**/*.vue', 'app/composables/**/*.ts'],
    rules: {
      'no-restricted-syntax': ['error',
        { selector: 'MemberExpression[object.name=/^(store|sessions|session)$/][property.name="transport"]', message: 'Use a named domain store action.' },
        { selector: 'ImportDeclaration[importKind!="type"][source.value=/modules\\/rpc\\//]', message: 'Only domain stores and adapters can import RPC implementations.' }
      ]
    }
  },
  {
    files: ['app/**/*.{vue,ts}'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [{
          group: ['**/modules/ui/components/**'],
          message: 'Render Ui components by their Nuxt names and import shared types from ~~/modules/ui/types.'
        }]
      }]
    }
  },
  {
    files: ['modules/ui/**/*.{vue,ts}'],
    rules: {
      'no-restricted-imports': ['error', { patterns: ['~/*', '~~/app/**', '~~/modules/rpc/**', '~~/modules/platform/**', 'pinia'] }],
      'no-restricted-syntax': ['error', { selector: 'CallExpression[callee.name=/^use.+Store$/]', message: 'Pass data and actions into shared primitives.' }]
    }
  },
  betterTailwindcss.configs['correctness-error'],
  {
    ignores: ['app/gen/**', 'testdata/**']
  },
  {
    // Nuxt prefixes local names with the domain directory.
    files: ['app/components/**/*.vue', 'modules/ui/components/**/*.vue'],
    rules: { 'vue/multi-word-component-names': 'off' }
  },
  {
    settings: {
      'better-tailwindcss': {
        entryPoint: 'app/assets/css/main.css',
        attributes: [
          ...getDefaultAttributes(),
          ['^v-bind:ui$', [{ match: 'objectValues' }]]
        ]
      }
    }
  }
)
