import { renderToStaticMarkup } from 'react-dom/server'
import { expect, test } from 'vitest'
import { isEmojiOnly, renderRich, safeUrl } from '../src/lib/richtext'

const html = (text: string) => renderToStaticMarkup(<>{renderRich(text, { mention: (n) => (n === 'tom' ? <b>@Tom</b> : null), channel: () => null })}</>)

test('markup in a message stays text', () => {
  const out = html('<script>alert(1)</script> <img src=x onerror=alert(1)>')
  expect(out).not.toMatch(/<script|<img/)
  expect(out).toContain('&lt;script&gt;')
})
test('only web links become links, and they are isolated', () => {
  expect(html('javascript:alert(1) data:text/html,x')).not.toContain('<a')
  expect(html('see https://example.com/a?b=1.')).toMatch(/href="https:\/\/example\.com\/a\?b=1"/)
  expect(html('https://example.com')).toMatch(/rel="[^"]*noopener[^"]*"/)
  expect(safeUrl('javascript:alert(1)')).toBeFalsy()
})
test('formatting, code and mentions', () => {
  expect(html('**bold** and `a < b`')).toMatch(/<strong[^>]*>bold<\/strong>.*a &lt; b/)
  expect(html('hi @tom and @nobody')).toContain('<b>@Tom</b>')
  expect(html('hi @nobody')).toContain('@nobody')
  expect(html('`@tom`')).not.toContain('<b>')
})
test('long hostile input stays fast', () => { const t = Date.now(); html('*_`['.repeat(1000)); html('@'.repeat(4000)); expect(Date.now() - t).toBeLessThan(500) })
test('emoji only', () => { expect(isEmojiOnly('🎉🎉')).toBe(true); expect(isEmojiOnly('42')).toBe(false); expect(isEmojiOnly('ok 🎉')).toBe(false) })
