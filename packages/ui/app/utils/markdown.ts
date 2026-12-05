// Math in assistant replies. KaTeX only reads $...$ and $$...$$, while people write \[...\], \(...\), and in
// practice also [ ... ] and ( ... ). Normalize those to dollars before MDC parses the text; code spans and
// fences, existing math and ordinary prose pass through untouched. rehypeMath then renders every math node with
// KaTeX or Temml, according to the font the theme (or Settings > Appearance) chose.
import { fromHtml } from 'hast-util-from-html'
import katex from 'katex'
import temml from 'temml'
import { DEFAULT_MATH_FONT, type MathFont } from '~/themes'

const COMMAND = /\\[a-zA-Z]+/
const KATEX_FONTS: readonly MathFont[] = ['computer-modern', 'katex-sans', 'katex-typewriter']

// A bracket expression is display math when it reads like an equation rather than a link label: `[^1]` is a
// footnote, `[see note]` is prose, `[x^2 - 5x + 6 = 0]` is math.
function isDisplayMath(source: string): boolean {
  const text = source.trim()
  if (!text || text.startsWith('^') || text.includes('://')) return false
  if (!/[A-Za-z0-9]/.test(text)) return false
  return COMMAND.test(text) || /[=<>^]/.test(text)
}

// Parentheses are math only when they hold an expression: `(x = 12)`, `(a_{10})`, `(x \in \mathbb{R})`.
// `(see below)`, `(src/foo.ts)` and `(foo_bar)` stay prose.
function isInlineMath(source: string): boolean {
  const text = source.trim()
  if (!text || text.length > 300 || /[\r\n]/.test(text)) return false
  if (text.includes('://') || !/[A-Za-z0-9]/.test(text)) return false
  return COMMAND.test(text) || /[=<>^]/.test(text) || /_\{?\d/.test(text)
}

// The index of the bracket that closes the one at `start`, counting nested pairs and skipping escaped ones.
function closingBracket(source: string, start: number, open: string, close: string): number {
  let depth = 0
  for (let i = start; i < source.length; i++) {
    const char = source[i]
    if (char === '\\') {
      i++
      continue
    }
    if (char === open) depth++
    else if (char === close && --depth === 0) return i
  }
  return -1
}

function closingDelimiter(source: string, from: number, delimiter: string): number {
  for (let i = from; i < source.length - 1; i++) {
    if (source.startsWith(delimiter, i)) return i
  }
  return -1
}

// `$$` used mid-line parses as inline math, which cannot span lines: collapse the line breaks a bracketed
// formula may carry. LaTeX treats them as spaces anyway.
function oneLine(source: string): string {
  return source.replace(/\s*\n\s*/g, ' ')
}

// `\[ ... \]` and `[ ... ]` become `$$ ... $$`; `\( ... \)` and `( ... )` become `$ ... $`. Display math
// gets `\displaystyle`, because `$$` used mid-line renders in text style with tiny fractions.
export function prepareMath(source: string): string {
  let out = ''
  let i = 0
  let fence: string | null = null

  while (i < source.length) {
    if (fence) {
      const end = source.indexOf('\n', i)
      const line = source.slice(i, end === -1 ? source.length : end + 1)
      const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1]
      if (marker && marker[0] === fence[0] && marker.length >= fence.length) fence = null
      out += line
      i += line.length
      continue
    }

    const lineStart = i === 0 || source[i - 1] === '\n'
    if (lineStart) {
      const marker = /^ {0,3}(`{3,}|~{3,})/.exec(source.slice(i))?.[1]
      if (marker) {
        fence = marker
        const end = source.indexOf('\n', i)
        const line = source.slice(i, end === -1 ? source.length : end + 1)
        out += line
        i += line.length
        continue
      }
    }

    const char = source[i]

    // Inline code: a run of backticks closes on the same run.
    if (char === '`') {
      const run = /^`+/.exec(source.slice(i))![0]
      const close = source.indexOf(run, i + run.length)
      if (close !== -1) {
        out += source.slice(i, close + run.length)
        i = close + run.length
        continue
      }
    }

    // Existing $...$ / $$...$$ math is already what remark-math wants.
    if (char === '$') {
      const run = source.startsWith('$$', i) ? '$$' : '$'
      const close = source.indexOf(run, i + run.length)
      if (close !== -1) {
        out += source.slice(i, close + run.length)
        i = close + run.length
        continue
      }
    }

    if (source.startsWith('\\[', i)) {
      const close = closingDelimiter(source, i + 2, '\\]')
      if (close !== -1) {
        out += `$$\\displaystyle ${oneLine(source.slice(i + 2, close))}$$`
        i = close + 2
        continue
      }
    }

    if (source.startsWith('\\(', i)) {
      const close = closingDelimiter(source, i + 2, '\\)')
      if (close !== -1) {
        out += `$${source.slice(i + 2, close)}$`
        i = close + 2
        continue
      }
    }

    if (char === '[') {
      const close = closingBracket(source, i, '[', ']')
      const after = close === -1 ? '' : source[close + 1]
      if (close !== -1 && source[i - 1] !== '!' && source[i - 1] !== '\\' && after !== '(' && after !== '[' && after !== ':' && isDisplayMath(source.slice(i + 1, close))) {
        out += `$$\\displaystyle ${oneLine(source.slice(i + 1, close))}$$`
        i = close + 1
        continue
      }
    }

    // `](` starts a link destination, not math.
    if (char === '(' && source[i - 1] !== '\\' && source[i - 1] !== ']') {
      const close = closingBracket(source, i, '(', ')')
      if (close !== -1 && isInlineMath(source.slice(i + 1, close))) {
        out += `$${source.slice(i + 1, close)}$`
        i = close + 1
        continue
      }
    }

    out += char
    i++
  }

  return out
}

interface HastNode {
  type: string
  tagName?: string
  properties?: Record<string, unknown>
  children?: HastNode[]
  value?: string
}

function classes(node: HastNode): string[] {
  const value = node.properties?.className
  if (Array.isArray(value)) return value.map(String)
  return typeof value === 'string' ? value.split(/\s+/) : []
}

function textContent(node: HastNode): string {
  if (node.type === 'text') return node.value ?? ''
  return (node.children ?? []).map(textContent).join('')
}

function renderFormula(tex: string, display: boolean, font: MathFont): string {
  if (KATEX_FONTS.includes(font)) {
    const source = font === 'katex-sans' ? `\\mathsf{${tex}}` : font === 'katex-typewriter' ? `\\mathtt{${tex}}` : tex
    return katex.renderToString(source, { displayMode: display, throwOnError: false, strict: false })
  }
  return temml.renderToString(tex, { displayMode: display, throwOnError: false, strict: false })
}

// Renders the math nodes remark-math leaves in the hast tree. KaTeX handles its three families; the OpenType
// fonts go through Temml, and each <math> carries the font key for the CSS in main.css to pick up.
export function rehypeMath(options: { font?: MathFont } = {}) {
  const font = options.font ?? DEFAULT_MATH_FONT
  return (tree: HastNode) => {
    const replace = (parent: HastNode, index: number, display: boolean, tex: string) => {
      const fragment = fromHtml(renderFormula(tex, display, font), { fragment: true })
      const rendered = (fragment.children as HastNode[]).filter(child => child.type === 'element')
      if (!KATEX_FONTS.includes(font)) {
        for (const child of rendered) {
          if (child.tagName === 'math') child.properties = { ...child.properties, 'data-math-font': font }
        }
      }
      parent.children!.splice(index, 1, ...rendered)
      return rendered.length - 1
    }

    const visit = (parent: HastNode) => {
      const children = parent.children
      if (!children) return
      for (let i = 0; i < children.length; i++) {
        const child = children[i]!
        if (child.tagName === 'pre') {
          const code = child.children?.find(node => node.tagName === 'code' && classes(node).includes('language-math'))
          if (code) {
            i += replace(parent, i, classes(code).includes('math-display'), textContent(code))
            continue
          }
        }
        if (child.tagName === 'code' && classes(child).includes('language-math')) {
          i += replace(parent, i, classes(child).includes('math-display'), textContent(child))
          continue
        }
        visit(child)
      }
    }

    visit(tree)
  }
}
