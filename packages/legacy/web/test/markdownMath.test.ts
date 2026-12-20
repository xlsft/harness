import { describe, expect, it } from 'vitest'
import { parseMarkdown } from '@nuxtjs/mdc/runtime'
import remarkMath from 'remark-math'
import { MATH_FONTS, themeById, type MathFont } from '~/themes'
import { prepareMath, rehypeMath } from '~/utils/markdown'

// The math the issue asks the renderer to draw, as people write it in a message.
const EXAMPLES = [
  '\\[ \\sqrt{144} + 2^5 - 3^3 = 12 + 32 - 27 = 17 \\]',
  '\\[ \\frac{2}{3} : \\frac{4}{9} = \\frac{2}{3} \\cdot \\frac{9}{4} = \\frac{18}{12} = \\frac{3}{2} = 1{,}5 \\]',
  '\\(x = 12\\)',
  '\\[ x^2 - 5x + 6 = 0 \\]',
  '\\(x_1 = 2\\)',
  '\\[ 2x^2 + 3x - 2 = 0 \\]',
  '\\[ D = 9 + 16 = 25,\\quad x = \\frac{-3 \\pm 5}{4} \\]',
  '\\(a_{10} = 3 + 9 \\cdot 4 = 39\\)',
  '\\(S_{10} = \\frac{(3 + 39) \\cdot 10}{2} = 210\\)',
  '\\[ c = \\sqrt{6^2 + 8^2} = \\sqrt{100} = 10 \\]',
  '\\(x \\in (-\\infty;, -3)\\)'
]

const mdc = (font: MathFont) => ({
  remark: { plugins: { 'remark-math': { instance: remarkMath } } },
  rehype: { plugins: { 'rehype-math': { instance: rehypeMath, options: { font } } } }
})

const render = async (source: string, font: MathFont = 'computer-modern') => {
  const { body } = await parseMarkdown(prepareMath(source), mdc(font))
  return JSON.stringify(body)
}

describe('math in Markdown', () => {
  it('turns the delimiters people write into dollars', () => {
    expect(prepareMath('\\(x = 12\\)')).toBe('$x = 12$')
    expect(prepareMath('(x = 12)')).toBe('(x = 12)')
    expect(prepareMath('\\[\\sqrt{144}\\]')).toContain('$$\\displaystyle \\sqrt{144}$$')
    expect(prepareMath('[ \\sqrt{144} ]')).toBe('[ \\sqrt{144} ]')
  })

  it('keeps existing math, code and ordinary prose alone', () => {
    const source = [
      '$a = b$ and $$c^2$$',
      '`[ x^2 = 1 ]` and `(x = 1)`',
      '```',
      '[ x^2 = 1 ]',
      '(x = 1)',
      '```',
      '[docs](https://example.com/a_b?x=1)',
      '![figure](img.png)',
      '[^1]',
      '[see note]',
      '(see below)',
      '(src/foo.ts)',
      '(foo_bar)'
    ].join('\n')
    expect(prepareMath(source)).toBe(source)
  })

  it('counts nested brackets and parentheses', () => {
    expect(prepareMath('\\(x \\in (-\\infty;, -3)\\)')).toBe('$x \\in (-\\infty;, -3)$')
    expect(prepareMath('[ S = \\frac{(3 + 39) \\cdot 10}{2} ]')).toContain('\\frac{(3 + 39) \\cdot 10}{2}')
    expect(prepareMath('\\[ a = b\nc = d \\]')).toBe('$$\\displaystyle  a = b c = d $$')
  })

  it.each([
    'Результат (status=ok, count_1 > 0) [id=42]',
    'Путь (C:\\Users\\demo) и (foo_123)',
    'Цены $5 и $10, затем $15–$20',
    'Echo $HOME/$USER and $PATH',
    'Сравнение (a < b) и (a => b)',
    'См. [a=b](https://example.org/?a=b) и `$x$`'
  ])('does not typeset ordinary text: %s', async (text) => {
    const body = await render(text)
    expect(body).not.toContain('katex')
    expect(body).not.toContain('"tag":"math"')
  })

  it('keeps explicit math between prices and leaves code unchanged', async () => {
    expect(prepareMath('`$5, $10`')).toBe('`$5, $10`')
    const body = await render('$5 and $x^2$ and $10')
    expect(body).toContain('katex')
    expect(body).toContain('$5 and ')
    expect(body).toContain(' and $10')
  })

  it('renders every example with every formula font', async () => {
    for (const font of MATH_FONTS) {
      for (const example of EXAMPLES) {
        const body = await render(example, font)
        expect(body, `${font}: ${example}`).toContain('math')
      }
    }
  })

  it('uses KaTeX for its families and MathML for the OpenType fonts', async () => {
    expect(await render('$x = 12$', 'computer-modern')).toContain('"className":["katex"]')
    expect(await render('$x = 12$', 'katex-sans')).toContain('"className":["katex"]')
    expect(await render('$x = 12$', 'katex-typewriter')).toContain('"className":["katex"]')
    for (const font of ['stix-two', 'libertinus', 'latin-modern', 'fira'] as const) {
      const body = await render('$x = 12$', font)
      expect(body).toContain('"tag":"math"')
      expect(body).toContain(`"data-math-font":"${font}"`)
      expect(body).not.toContain('"className":["katex"]')
    }
  })

  it('follows the theme: Typewriter on Cloudy Morning and macOS, Computer Modern elsewhere', () => {
    expect(themeById('cloudy-morning-dark', 'dark').math).toBe('katex-typewriter')
    expect(themeById('cloudy-morning-light', 'light').math).toBe('katex-typewriter')
    expect(themeById('macos-dark', 'dark').math).toBe('katex-typewriter')
    expect(themeById('macos-light', 'light').math).toBe('katex-typewriter')
    expect(themeById('xlsft-dark', 'dark').math).toBe('computer-modern')
    expect(themeById('colorblind-red-green-light', 'light').math).toBe('computer-modern')
  })
})
