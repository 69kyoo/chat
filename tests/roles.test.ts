import { beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { setup } from './helpers'

let t: Awaited<ReturnType<typeof setup>>
beforeAll(async () => { t = await setup() }, 60_000)
beforeEach(() => t.rest())
const roleOf = async (who: string) => (await t.db.pg.query(`select role_id from profiles where id = $1`, [t.ids[who]])).rows[0].role_id

describe('privilege escalation', () => {
  test('first account is owner, the rest are users', async () => {
    expect(await roleOf('owner1')).toBe('owner')
    expect(await roleOf('alice')).toBe('user')
  })
  test('users and moderators cannot assign roles', async () => {
    for (const who of ['alice', 'mod1']) await expect(t.rpc(who, 'assign_role', { p_user: t.ids.bob, p_role: 'moderator' })).rejects.toThrow(/permission/)
  })
  test('administrators cannot promote to their own level, touch peers or themselves', async () => {
    await expect(t.rpc('admin1', 'assign_role', { p_user: t.ids.bob, p_role: 'administrator' })).rejects.toThrow(/below/)
    await expect(t.rpc('admin1', 'assign_role', { p_user: t.ids.bob, p_role: 'owner' })).rejects.toThrow(/below/)
    await expect(t.rpc('admin1', 'assign_role', { p_user: t.ids.admin1, p_role: 'user' })).rejects.toThrow(/yourself/)
    await expect(t.rpc('admin1', 'assign_role', { p_user: t.ids.owner1, p_role: 'user' })).rejects.toThrow(/lower role/)
    await expect(t.rpc('admin1', 'transfer_ownership', { p_user: t.ids.admin1 })).rejects.toThrow(/Only the owner/)
  })
  test('administrators cannot grant what they do not have, or edit their own role', async () => {
    await expect(t.rpc('admin1', 'save_role', { p_id: null, p_name: 'Sneaky', p_color: '#ffffff', p_rank: 60, p_permissions: ['settings.platform'] })).rejects.toThrow(/have yourself/)
    await expect(t.rpc('admin1', 'save_role', { p_id: null, p_name: 'Sneaky', p_color: '#ffffff', p_rank: 90, p_permissions: [] })).rejects.toThrow(/below your own/)
    await expect(t.rpc('admin1', 'save_role', { p_id: 'administrator', p_name: 'Administrator', p_color: '#ffffff', p_rank: 80, p_permissions: ['settings.platform'] })).rejects.toThrow(/below your own/)
    await expect(t.rpc('owner1', 'save_role', { p_id: 'owner', p_name: 'Owner', p_color: '#ffffff', p_rank: 100, p_permissions: [] })).rejects.toThrow(/always/)
  })
  test('permissions are configurable and take effect at once', async () => {
    const all = (await t.db.pg.query(`select array_agg(permission_key) a from role_permissions where role_id = 'user'`)).rows[0].a as string[]
    const save = (p: string[]) => t.rpc('admin1', 'save_role', { p_id: 'user', p_name: 'User', p_color: '#8fa6ad', p_rank: 10, p_permissions: p })
    await save(all.filter((k) => k !== 'messages.send'))
    await expect(t.send('alice', 'hello')).rejects.toThrow(/permission/)
    await save(all)
    expect(await t.send('alice', 'hello')).toMatchObject({ ok: true })
  })
  test('custom roles work and deleting one falls back to User', async () => {
    await t.rpc('admin1', 'save_role', { p_id: null, p_name: 'Helper', p_color: '#aabbcc', p_rank: 20, p_permissions: ['messages.send', 'messages.pin'] })
    const id = (await t.db.pg.query(`select id from roles where name = 'Helper'`)).rows[0].id
    await t.rpc('admin1', 'assign_role', { p_user: t.ids.bob, p_role: id })
    const { message } = await t.send('bob', 'pin me')
    await t.rpc('bob', 'set_pinned', { p_message: message.id, p_pinned: true })
    await t.rpc('admin1', 'delete_role', { p_id: id })
    expect(await roleOf('bob')).toBe('user')
    await expect(t.rpc('admin1', 'delete_role', { p_id: 'user' })).rejects.toThrow(/Built-in/)
  })
  test('ownership moves cleanly and there is always exactly one owner', async () => {
    await t.rpc('owner1', 'transfer_ownership', { p_user: t.ids.admin1 })
    expect([await roleOf('owner1'), await roleOf('admin1')]).toEqual(['administrator', 'owner'])
    await t.rpc('admin1', 'transfer_ownership', { p_user: t.ids.owner1 })
    expect((await t.db.pg.query(`select count(*)::int n from profiles where role_id = 'owner'`)).rows[0].n).toBe(1)
  })
})

describe('moderation', () => {
  test('timeouts stop writing, reacting and editing', async () => {
    const { message } = await t.send('alice', 'before the timeout')
    await expect(t.rpc('alice', 'timeout_user', { p_user: t.ids.bob, p_minutes: 5 })).rejects.toThrow(/permission/)
    await expect(t.rpc('mod1', 'timeout_user', { p_user: t.ids.admin1, p_minutes: 5 })).rejects.toThrow(/lower role/)
    await t.rpc('mod1', 'timeout_user', { p_user: t.ids.alice, p_minutes: 5, p_reason: 'cool off' })
    expect(await t.send('alice', 'still here')).toMatchObject({ ok: false, code: 'timeout' })
    await expect(t.rpc('alice', 'toggle_reaction', { p_message: message.id, p_emoji: '👍' })).rejects.toThrow(/timed out/)
    await expect(t.rpc('alice', 'edit_message', { p_id: message.id, p_content: 'x' })).rejects.toThrow(/timed out/)
    await t.rpc('mod1', 'remove_timeout', { p_user: t.ids.alice })
  })
  test('a ban cuts off everything and can be lifted', async () => {
    await expect(t.rpc('mod1', 'ban_user', { p_user: t.ids.bob, p_reason: 'x' })).rejects.toThrow(/permission/)
    await t.rpc('admin1', 'ban_user', { p_user: t.ids.bob, p_reason: 'spam', p_days: 1 })
    expect(await t.rpc('bob', 'bootstrap')).toMatchObject({ ban: { reason: 'spam' } })
    expect(await t.rows('bob', `select * from messages`)).toEqual([])
    expect(await t.rows('bob', `select * from channels`)).toEqual([])
    expect((await t.rows('bob', `select id from profiles`)).length).toBe(1)
    await expect(t.send('bob', 'let me in')).rejects.toThrow(/banned/)
    await t.rpc('admin1', 'unban_user', { p_user: t.ids.bob })
    expect((await t.rpc('bob', 'bootstrap')).ban).toBeNull()
  })
  test('expired bans end on their own', async () => {
    await t.rpc('admin1', 'ban_user', { p_user: t.ids.bob, p_reason: 'short', p_days: 1 })
    await t.db.pg.exec(`update user_bans set expires_at = now() - interval '1 second' where lifted_at is null`)
    expect((await t.rpc('bob', 'bootstrap')).ban).toBeNull()
  })
  test('moderators delete user messages but not those of administrators; everything is logged', async () => {
    const a = (await t.send('alice', 'rude words')).message, b = (await t.send('admin1', 'official')).message
    await expect(t.rpc('bob', 'delete_message', { p_id: a.id })).rejects.toThrow(/own messages/)
    await expect(t.rpc('mod1', 'delete_message', { p_id: b.id })).rejects.toThrow(/lower role/)
    await t.rpc('mod1', 'delete_message', { p_id: a.id })
    expect((await t.rows('bob', `select content from messages where id = $1`, [a.id]))[0].content).toBe('')
    const log = await t.rows('mod1', `select * from moderation_logs where action = 'message.delete'`)
    expect(log[0]).toMatchObject({ actor_id: t.ids.mod1, target_user_id: t.ids.alice, details: { content: 'rude words' } })
  })
  test('reports: one open report per target, moderators notified, nobody judges themselves', async () => {
    const { message } = await t.send('mod1', 'something odd')
    await t.rpc('alice', 'create_report', { p_reason: 'harassment', p_details: 'see here', p_message: message.id })
    await expect(t.rpc('alice', 'create_report', { p_reason: 'spam', p_details: '', p_message: message.id })).rejects.toThrow(/already/)
    const [r] = await t.rows('admin1', `select * from reports where message_id = $1`, [message.id])
    expect(r.message_snapshot).toBe('something odd')
    await expect(t.rpc('mod1', 'handle_report', { p_report: r.id, p_status: 'dismissed' })).rejects.toThrow(/about you/)
    await t.rpc('admin1', 'handle_report', { p_report: r.id, p_status: 'resolved', p_note: 'ok' })
    expect((await t.rows('admin1', `select * from notifications where kind = 'report'`)).length).toBeGreaterThan(0)
  })
  test('dashboard functions need their permission', async () => {
    for (const [who, fn] of [['mod1', 'admin_stats'], ['mod1', 'admin_users'], ['alice', 'get_platform_settings']]) await expect(t.rpc(who, fn), fn).rejects.toThrow(/permission/)
    expect(await t.rpc('admin1', 'admin_stats')).toMatchObject({ users: 5 })
    expect((await t.rpc('admin1', 'admin_users', { p_search: 'ali' })).total).toBe(1)
    await expect(t.rpc('admin1', 'update_platform_settings', { p_changes: { name: 'Mine' } })).rejects.toThrow(/permission/)
    await expect(t.rpc('admin1', 'update_platform_settings', { p_changes: { cooldown_ms: -5 } })).rejects.toThrow(/range/)
    await expect(t.rpc('owner1', 'update_platform_settings', { p_changes: { id: false } })).rejects.toThrow(/Unknown/)
    await t.rpc('admin1', 'update_platform_settings', { p_changes: { max_links: 3 } })
  })
})
