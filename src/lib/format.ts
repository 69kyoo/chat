const time = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' })
const dayMonth = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long' })
const short = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
const full = new Intl.DateTimeFormat(undefined, { dateStyle: 'full', timeStyle: 'short' })
const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })
const number = new Intl.NumberFormat('en')

export const formatTime = (d: string) => time.format(new Date(d))
export const formatDate = (d: string) => short.format(new Date(d))
export const formatFull = (d: string) => full.format(new Date(d))
export const formatNumber = (n: number) => number.format(n)
export const isSameDay = (a: string, b: string) => new Date(a).toDateString() === new Date(b).toDateString()

export function formatDay(d: string) {
  const now = new Date(), yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
  if (isSameDay(d, now.toISOString())) return 'Today'
  if (isSameDay(d, yesterday.toISOString())) return 'Yesterday'
  return new Date(d).getFullYear() === now.getFullYear() ? dayMonth.format(new Date(d)) : short.format(new Date(d))
}
export function timeAgo(d: string) {
  const s = Math.min(0, new Date(d).getTime() - Date.now()) / 1000, a = Math.abs(s)
  if (a < 45) return 'just now'
  if (a < 3600) return relative.format(Math.round(s / 60), 'minute')
  if (a < 86400) return relative.format(Math.round(s / 3600), 'hour')
  if (a < 86400 * 30) return relative.format(Math.round(s / 86400), 'day')
  return formatDate(d)
}
export function duration(seconds: number) {
  if (seconds < 60) return `${Math.max(1, Math.ceil(seconds))} s`
  if (seconds < 3600) return `${Math.ceil(seconds / 60)} min`
  if (seconds < 86400) return `${Math.ceil(seconds / 3600)} h`
  return `${Math.ceil(seconds / 86400)} days`
}
export const plural = (n: number, word: string) => `${formatNumber(n)} ${word}${n === 1 ? '' : 's'}`
export const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ')
