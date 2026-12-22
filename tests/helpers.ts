import { randomUUID } from 'node:crypto'
// @ts-expect-error plain JS module
import { openDb } from '../local/db.mjs'

export async function setup() {
  const db = await openDb()
  const ids: Record<string, string> = {}
  // The first account becomes the owner.
  for (const name of ['owner1', 'admin1', 'mod1', 'alice', 'bob']) ids[name] = await db.createUser(`${name}@example.test`, name)
  const rpc = async (who: string | null, fn: string, args: Record<string, unknown> = {}) => {
    const keys = Object.keys(args)
    const { rows } = await db.as(who ? ids[who] : null,
      `select public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')}) as r`, keys.map((k) => args[k]))
    return rows[0]?.r
  }
  await rpc('owner1', 'assign_role', { p_user: ids.admin1, p_role: 'administrator' })
  await rpc('owner1', 'assign_role', { p_user: ids.mod1, p_role: 'moderator' })
  const channel = async (slug: string) => (await db.pg.query(`select id from channels where slug = $1`, [slug])).rows[0].id as string
  const general = await channel('general')
  const send = (who: string, content: string, extra: Record<string, unknown> = {}) =>
    rpc(who, 'send_message', { p_id: randomUUID(), p_channel: general, p_content: content, ...extra })
  /** Makes earlier messages old, so limits from one test do not leak into the next. */
  const rest = () => db.pg.exec(`update messages set created_at = created_at - interval '1 hour'; delete from app.strikes; delete from user_timeouts; delete from app.action_log;
    update profiles set created_at = now() - interval '1 day'`)
  const rows = async (who: string | null, sql: string, params: unknown[] = []) => (await db.as(who ? ids[who] : null, sql, params)).rows as any[]
  return { db, ids, rpc, send, rest, rows, channel, general }
}
export { randomUUID }
