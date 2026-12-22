import { Fragment, type ReactNode } from 'react'

/** Small, safe formatting: builds React elements and never HTML strings, so message text cannot inject markup. */
export type RichContext = { mention: (username: string) => ReactNode | null; channel: (slug: string) => ReactNode | null }

const inline = /(`[^`\n]+`)|(\*\*[^\n]+?\*\*)|(~~[^\n]+?~~)|(\*[^*\n]+?\*)|(https?:\/\/[^\s<>"']+)|((?<![A-Za-z0-9_@/])@[A-Za-z0-9_]{3,20}(?![A-Za-z0-9_]))|((?<![A-Za-z0-9_&/])#[a-z0-9][a-z0-9-]{0,39})/g

export function safeUrl(raw: string): string | null {
  try { const u = new URL(raw); return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null } catch { return null }
}

function renderInline(text: string, ctx: RichContext, depth = 0): ReactNode[] {
  const out: ReactNode[] = []
  let last = 0
  for (const match of text.matchAll(inline)) {
    const [raw, code, bold, strike, italic, link, mention, channel] = match
    let end = match.index + raw.length, node: ReactNode = raw
    const nested = (n: number) => (depth > 3 ? raw.slice(n, -n) : renderInline(raw.slice(n, -n), ctx, depth + 1))
    if (code) node = <code className="rounded-md bg-press px-1.5 py-0.5 font-mono text-[.88em]">{raw.slice(1, -1)}</code>
    else if (bold) node = <strong className="font-bold">{nested(2)}</strong>
    else if (strike) node = <s className="opacity-70">{nested(2)}</s>
    else if (italic) node = <em>{nested(1)}</em>
    else if (link) {
      const trimmed = raw.replace(/[.,!?;:)\]}]+$/, (t) => (raw.includes('(') && t.startsWith(')') ? ')' : ''))
      const href = safeUrl(trimmed)
      end = match.index + trimmed.length
      node = href ? <a href={href} target="_blank" rel="noopener noreferrer nofollow ugc" className="tint break-all underline decoration-current/40 underline-offset-2 transition-colors hover:decoration-current">{trimmed.replace(/^https?:\/\//, '')}</a> : trimmed
    } else if (mention) node = ctx.mention(raw.slice(1).toLowerCase()) ?? raw
    else if (channel) node = ctx.channel(raw.slice(1)) ?? raw
    if (match.index > last) out.push(text.slice(last, match.index))
    out.push(<Fragment key={match.index}>{node}</Fragment>)
    last = end
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

export function renderRich(text: string, ctx: RichContext): ReactNode {
  return text.split(/(```[\s\S]+?```)/g).map((block, i) => {
    if (i % 2) return <pre key={i} className="my-1.5 max-w-full overflow-x-auto rounded-[9px] border border-line bg-hover p-3 font-mono text-[13px] leading-relaxed">{block.slice(3, -3).replace(/^[a-z0-9]*\n/i, '').trimEnd()}</pre>
    if (!block) return null
    const groups: { quote: boolean; lines: string[] }[] = []
    for (const line of (i ? block.replace(/^\n/, '') : block).split('\n')) {
      const quote = /^>\s/.test(line), g = groups.at(-1)
      if (g && g.quote === quote) g.lines.push(quote ? line.slice(2) : line); else groups.push({ quote, lines: [quote ? line.slice(2) : line] })
    }
    return groups.map((g, j) => g.quote
      ? <blockquote key={`${i}-${j}`} className="my-1 border-l-[3px] border-line-strong pl-3 text-muted">{renderInline(g.lines.join('\n'), ctx)}</blockquote>
      : <Fragment key={`${i}-${j}`}>{renderInline(g.lines.join('\n'), ctx)}</Fragment>)
  })
}

const emojiOnly = /^(?:\p{Extended_Pictographic}|\p{Emoji_Component}|\s)+$/u
export const isEmojiOnly = (t: string) => t.length <= 24 && emojiOnly.test(t) && /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(t)
