import { fromHtml } from 'hast-util-from-html'
import katex from 'katex'
import temml from 'temml'
import { DEFAULT_MATH_FONT, type MathFont } from '~/themes'

const KATEX_FONTS: readonly MathFont[] = ['computer-modern', 'katex-sans', 'katex-typewriter']

// Single dollars in prices and shell variables must not span the text up to the next amount or variable.
function inlineEnd(source: string, start: number) {
  if (/\s/.test(source[start + 1] ?? '')) return -1
  for (let i = start + 1; i < source.length; i++) {
    const char = source[i]
    if (char === '\n' || char === '`') return -1
    if (char === '\\') {
      i++
      continue
    }
    if (char !== '$') continue
    if (source[i + 1] === '$' || /\s/.test(source[i - 1]!) || /[\p{L}\p{N}_]/u.test(source[i + 1] ?? '')) return -1
    return i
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

/**
 * @param source Markdown message, possibly still streaming.
 * @returns Explicit math normalized for remark-math. Ordinary brackets and parentheses stay literal.
 */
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

    if (char === '\\' && (source[i + 1] === '$' || source[i + 1] === '\\')) {
      out += source.slice(i, i + 2)
      i += 2
      continue
    }

    if (char === '$') {
      const display = source[i + 1] === '$'
      const close = display ? source.indexOf('$$', i + 2) : inlineEnd(source, i)
      if (close === -1) {
        out += display ? '$$' : '\\$'
        i += display ? 2 : 1
      } else {
        const end = close + (display ? 2 : 1)
        out += source.slice(i, end)
        i = end
      }
      continue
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
