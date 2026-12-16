import { fileURLToPath } from 'node:url'
import { Linter } from 'eslint'
import { expect, it } from 'vitest'
import featureImports from '../scripts/feature-imports.mjs'

const filename = fileURLToPath(new URL('../app/components/tasks/Pane.js', import.meta.url))

function lint(source: string) {
  return new Linter().verify(source, {
    plugins: { architecture: { rules: { 'feature-imports': featureImports } } },
    rules: { 'architecture/feature-imports': 'error' }
  }, filename)
}

it.each([
  'import Panel from "~/components/agents/Pane.vue"',
  'export { default } from "@/components/agents/Pane.vue"',
  'export * from "~~/app/components/agents/Pane.vue"',
  'import("../agents/Pane.vue")'
])('rejects sibling component dependencies in %s', (source) => {
  expect(lint(source).map(issue => issue.ruleId)).toEqual(['architecture/feature-imports'])
})

it('allows local views and shared domain contracts', () => {
  expect(lint('import Output from "./Output.vue"; import { task } from "~/lib/session/types"')).toEqual([])
})

it.each([
  'import { openExternal } from "~~/modules/platform/desktop"',
  'export { isIde } from "@@/modules/platform/ide"',
  'export * from "../../../modules/platform/web"',
  'import("~/../modules/platform/download")'
])('keeps host access behind a feature action in %s', (source) => {
  expect(lint(source).map(issue => issue.messageId)).toEqual(['platform'])
})

it('allows platform composables and similarly named external packages', () => {
  expect(lint('import { useCopyText } from "~/composables/platform/useCopyText"; import "@vendor/modules/platform"')).toEqual([])
})
