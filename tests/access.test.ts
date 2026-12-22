import { beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { randomUUID, setup } from './helpers'

let t: Awaited<ReturnType<typeof setup>>
beforeAll(async () => { t = await setup() }, 60_000)
beforeEach(() => t.rest())

const tables = ['roles', 'permissions', 'role_permissions', 'profiles', 'user_settings', 'user_activity', 'channels', 'channel_members', 'threads', 'messages',
  'message_reactions', 'channel_reads', 'reports', 'moderation_logs', 'user_bans', 'user_timeouts', 'notifications', 'platform_settings']

describe('direct table access', () => {
  test('every public table has row level security', async () => {
    const { rows } = await t.db.pg.query(`select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity`)
    expect(rows).toEqual([])
  })
  test('nobody can write to any table directly, not even the owner', async () => {
    for (const table of tables) for (const who of ['alice', 'owner1']) {
      await expect(t.rows(who, `delete from ${table}`), table).rejects.toThrow(/permission denied/)
      await expect(t.rows(who, `insert into ${table} default values`), table).rejects.toThrow(/permission denied/)
    }
    await expect(t.rows('alice', `update profiles set role_id = 'owner' where id = $1`, [t.ids.alice])).rejects.toThrow(/permission denied/)
  })
  test('visitors who are not signed in can read nothing', async () => {
    for (const table of tables) await expect(t.rows(null, `select * from ${table}`), table).rejects.toThrow(/permission denied/)
    await expect(t.rpc(null, 'bootstrap')).rejects.toThrow(/permission denied/)
    expect(await t.rpc(null, 'public_info')).toMatchObject({ registration_open: true })
  })
  test('internal helpers cannot be called', async () => {
    for (const call of [`app.notify('${t.ids.bob}','role',null,'x')`, `app.log(null,'x')`, `app.emit('lobby','x')`, `app.is_banned('${t.ids.bob}')`, `app.handle_new_user()`])
      await expect(t.rows('owner1', `select ${call}`), call).rejects.toThrow(/permission denied/)
  })
  test('settings and last seen of others are not readable', async () => {
    for (const table of ['user_settings', 'user_activity', 'platform_settings']) await expect(t.rows('alice', `select * from ${table}`)).rejects.toThrow(/permission denied/)
  })
  test('members cannot read reports, bans or the log', async () => {
    await t.rpc('bob', 'create_report', { p_reason: 'spam', p_details: '', p_user: t.ids.alice })
    for (const table of ['reports', 'moderation_logs', 'user_bans']) expect(await t.rows('alice', `select * from ${table}`)).toEqual([])
    expect((await t.rows('mod1', `select * from reports`)).length).toBe(1)
    expect((await t.rows('mod1', `select * from moderation_logs`)).length).toBeGreaterThan(0)
  })
})

describe('accounts', () => {
  test('sign-up data cannot set a role', async () => {
    const id = await t.db.createUser('evil@example.test', 'evil', { role_id: 'owner', role: 'owner', rank: 100 })
    expect((await t.rows('alice', `select role_id from profiles where id = $1`, [id]))[0].role_id).toBe('user')
  })
  test('bad, reserved and taken usernames are refused', async () => {
    for (const name of ['ab', 'has space', 'admin', 'everyone', 'alice', 'ALICE', '<b>x</b>'])
      await expect(t.db.createUser(`${randomUUID()}@example.test`, name), name).rejects.toThrow()
  })
  test('closed registration blocks new accounts', async () => {
    await t.rpc('owner1', 'update_platform_settings', { p_changes: { registration_open: false } })
    await expect(t.db.createUser('late@example.test', 'late')).rejects.toThrow(/closed/)
    await t.rpc('owner1', 'update_platform_settings', { p_changes: { registration_open: true } })
  })
  test('profile pictures must be in the own folder', async () => {
    const base = { p_username: 'alice', p_display_name: 'Alice', p_bio: '', p_accent: '#ffc061', p_banner_path: null }
    await expect(t.rpc('alice', 'update_profile', { ...base, p_avatar_path: `${t.ids.bob}/a.webp` })).rejects.toThrow(/not yours/)
    await expect(t.rpc('alice', 'update_profile', { ...base, p_avatar_path: 'https://evil.test/x.png' })).rejects.toThrow(/not yours/)
    await t.rpc('alice', 'update_profile', { ...base, p_avatar_path: `${t.ids.alice}/a.webp` })
  })
  test('privacy: last seen, activity and invisibility are respected', async () => {
    await t.rpc('alice', 'heartbeat')
    expect(await t.rpc('bob', 'heartbeat')).toHaveProperty(t.ids.alice, 'online')
    await t.rpc('alice', 'update_my_settings', { p_settings: { show_last_seen: false, show_activity: false, presence: 'invisible' } })
    expect(await t.rpc('bob', 'heartbeat')).not.toHaveProperty(t.ids.alice)
    expect(await t.rpc('bob', 'get_profile', { p_username: 'alice' })).toMatchObject({ presence: 'offline', last_seen_at: null, activity: null })
    expect((await t.rpc('alice', 'get_profile', { p_username: 'alice' })).last_seen_at).not.toBeNull()
  })
})

describe('private channels', () => {
  let secret: string
  beforeAll(async () => {
    const c = await t.rows('admin1', `select * from save_channel(null, 'Secret Ügyek', '', 'chat', 'Staff', true, false, 0, array[$1]::uuid[])`, [t.ids.alice])
    secret = c[0].id
    expect(c[0].slug).toBe('secret-ugyek')
    expect(await t.send('alice', 'the hidden treasure', { p_channel: secret })).toMatchObject({ ok: true })
  })
  test('members see it; others, moderators included, do not', async () => {
    const count = async (who: string) => (await t.rows(who, `select * from messages where channel_id = $1`, [secret])).length
    expect(await count('alice')).toBe(1)
    expect(await count('admin1')).toBe(1)
    expect(await count('bob')).toBe(0)
    expect(await count('mod1')).toBe(0)
    expect(await t.rows('bob', `select * from channels where id = $1`, [secret])).toEqual([])
    expect(await t.rows('bob', `select * from channel_members where channel_id = $1`, [secret])).toEqual([])
  })
  test('it does not leak through search, sending, reacting, reporting or mentions', async () => {
    const [{ id }] = await t.rows('alice', `select id from messages where channel_id = $1`, [secret])
    expect(await t.rows('bob', `select * from search_messages('treasure')`)).toEqual([])
    expect((await t.rows('alice', `select * from search_messages('treasure')`)).length).toBe(1)
    await expect(t.send('bob', 'hi', { p_channel: secret })).rejects.toThrow(/access/)
    await expect(t.rpc('bob', 'toggle_reaction', { p_message: id, p_emoji: '👍' })).rejects.toThrow(/no longer/)
    await expect(t.rpc('bob', 'create_report', { p_reason: 'spam', p_details: '', p_message: id })).rejects.toThrow(/no longer/)
    await expect(t.rpc('mod1', 'delete_message', { p_id: id })).rejects.toThrow(/no longer/)
    await t.rest()
    await t.send('alice', 'hey @bob look', { p_channel: secret })
    expect(await t.rows('bob', `select * from notifications where channel_id = $1`, [secret])).toEqual([])
  })
  test('live topics follow the same rules, and clients can never broadcast', async () => {
    const listen = async (who: string, topic: string) => {
      await t.db.pg.query(`insert into realtime.messages (topic, extension) values ($1, 'broadcast')`, [topic])
      return (await t.db.as(t.ids[who], `select 1 from realtime.messages limit 1`, [], topic)).rows.length > 0
    }
    expect(await listen('alice', `typing:${secret}`)).toBe(true)
    expect(await listen('bob', `typing:${secret}`)).toBe(false)
    expect(await listen('bob', 'lobby')).toBe(true)
    expect(await listen('bob', `user:${t.ids.bob}`)).toBe(true)
    expect(await listen('bob', `user:${t.ids.alice}`)).toBe(false)
    await expect(t.db.as(t.ids.owner1, `insert into realtime.messages (topic, extension) values ('lobby', 'broadcast')`, [], 'lobby')).rejects.toThrow(/row-level security/)
  })
})

describe('storage', () => {
  const put = (who: string, bucket: string, name: string) => t.rows(who, `insert into storage.objects (bucket_id, name) values ($1, $2)`, [bucket, name])
  test('people can only write pictures into their own folder', async () => {
    await put('alice', 'avatars', `${t.ids.alice}/one.webp`)
    await expect(put('alice', 'avatars', `${t.ids.bob}/one.webp`)).rejects.toThrow(/row-level security/)
    await expect(put('alice', 'avatars', `${t.ids.alice}/x.svg`)).rejects.toThrow(/row-level security/)
    await expect(put('alice', 'avatars', `${t.ids.alice}/../${t.ids.bob}/x.webp`)).rejects.toThrow(/row-level security/)
    await t.rows('bob', `delete from storage.objects where name = $1`, [`${t.ids.alice}/one.webp`])
    expect((await t.rows('alice', `select * from storage.objects`)).length).toBe(1)
  })
  test('uploads are capped', async () => {
    for (let i = 0; i < 12; i++) await put('bob', 'avatars', `${t.ids.bob}/p${i}.webp`)
    await expect(put('bob', 'avatars', `${t.ids.bob}/more.webp`)).rejects.toThrow(/row-level security/)
  })
})
