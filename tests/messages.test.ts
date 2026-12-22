import { beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { randomUUID, setup } from './helpers'

let t: Awaited<ReturnType<typeof setup>>
beforeAll(async () => { t = await setup() }, 60_000)
beforeEach(() => t.rest())
const old = () => t.db.pg.exec(`update messages set created_at = created_at - interval '2 seconds'`)

describe('spam protection', () => {
  test('cooldown between messages', async () => {
    expect(await t.send('alice', 'first message')).toMatchObject({ ok: true })
    expect(await t.send('alice', 'second message')).toMatchObject({ ok: false, code: 'cooldown' })
  })
  test('flood limit', async () => {
    for (let i = 0; i < 8; i++) { expect(await t.send('alice', `message ${i}`)).toMatchObject({ ok: true }); await t.db.pg.exec(`update messages set created_at = created_at - interval '700 milliseconds'`) }
    expect(await t.send('alice', 'one more')).toMatchObject({ ok: false, code: 'rate_limit' })
  })
  test('duplicates, ignoring case and spacing', async () => {
    await t.send('alice', 'Buy my  course now'); await old()
    expect(await t.send('alice', 'buy my course NOW')).toMatchObject({ ok: false, code: 'duplicate' })
  })
  test('links, repeats, shouting, blocked words, length, empty', async () => {
    await t.rpc('admin1', 'update_platform_settings', { p_changes: { blocked_words: ['badword', 'c++'] } })
    expect(await t.send('alice', 'https://a.b '.repeat(5))).toMatchObject({ code: 'links' })
    expect(await t.send('alice', 'a'.repeat(40))).toMatchObject({ code: 'repeat' })
    expect(await t.send('alice', 'THIS IS VERY LOUD AND NOBODY LIKES READING IT AT ALL')).toMatchObject({ code: 'caps' })
    expect(await t.send('alice', 'such a Bad\u200bWord!')).toMatchObject({ code: 'blocked_word' })
    await t.rest()
    expect(await t.send('alice', 'x'.repeat(10) + ' y'.repeat(1500))).toMatchObject({ code: 'too_long' })
    expect(await t.send('alice', ' \u200b\n ')).toMatchObject({ code: 'empty' })
    expect(await t.send('alice', 'badwordish is fine')).toMatchObject({ ok: true })
  })
  test('new accounts cannot post links', async () => {
    await t.db.pg.query(`update profiles set created_at = now() where id = $1`, [t.ids.bob])
    expect(await t.send('bob', 'see https://spam.test')).toMatchObject({ code: 'new_account_link' })
  })
  test('repeated refusals become an automatic timeout', async () => {
    let last; for (let i = 0; i < 5; i++) last = await t.send('bob', 'z'.repeat(40))
    expect(last).toMatchObject({ ok: false, code: 'timeout' })
    expect(await t.send('bob', 'a normal message')).toMatchObject({ code: 'timeout' })
    expect((await t.rows('mod1', `select * from moderation_logs where action = 'user.auto_timeout'`)).length).toBe(1)
  })
  test('slow mode and locked channels', async () => {
    await t.rpc('mod1', 'moderate_channel', { p_id: t.general, p_locked: false, p_slow_mode: 60 })
    await t.send('alice', 'slow one'); await old()
    expect(await t.send('alice', 'slow two')).toMatchObject({ code: 'slow_mode' })
    await t.rpc('mod1', 'moderate_channel', { p_id: t.general, p_locked: true, p_slow_mode: 0 })
    await expect(t.send('bob', 'locked?')).rejects.toThrow(/locked/)
    expect(await t.send('mod1', 'moderators may')).toMatchObject({ ok: true })
    await t.rpc('mod1', 'moderate_channel', { p_id: t.general, p_locked: false, p_slow_mode: 0 })
  })
  test('moderators skip the limits', async () => {
    for (let i = 0; i < 12; i++) expect(await t.send('mod1', 'same text here')).toMatchObject({ ok: true })
  })
})

describe('messages', () => {
  test('sending the same id twice is harmless, using the id of someone else fails', async () => {
    const p_id = randomUUID()
    expect(await t.send('alice', 'retry me', { p_id })).toMatchObject({ ok: true })
    expect(await t.send('alice', 'retry me', { p_id })).toMatchObject({ ok: true })
    await expect(t.send('bob', 'mine now', { p_id })).rejects.toThrow(/could not/)
  })
  test('only the author edits, and edits pass the same checks', async () => {
    const { message } = await t.send('alice', 'tpyo')
    await expect(t.rpc('owner1', 'edit_message', { p_id: message.id, p_content: 'changed' })).rejects.toThrow(/own messages/)
    expect(await t.rpc('alice', 'edit_message', { p_id: message.id, p_content: 'typo' })).toMatchObject({ ok: true, message: { content: 'typo' } })
    expect(await t.rpc('alice', 'edit_message', { p_id: message.id, p_content: 'q'.repeat(60) })).toMatchObject({ code: 'repeat' })
  })
  test('text is stored as is; markup is never interpreted by the database', async () => {
    const evil = `<img src=x onerror=alert(1)> '); drop table messages; --`
    expect((await t.send('alice', evil)).message.content).toBe(evil)
  })
  test('mentions and replies notify once, and settings are respected', async () => {
    const first = (await t.send('bob', 'question for later')).message
    await t.send('alice', 'sure @bob and @nobody_here, mail me@bob.com', { p_reply_to: first.id })
    const n = await t.rows('bob', `select kind from notifications where actor_id = $1`, [t.ids.alice])
    expect(n).toEqual([{ kind: 'reply' }])
    expect(await t.rows('alice', `select * from notifications where user_id = $1`, [t.ids.bob])).toEqual([])
    await t.rpc('bob', 'update_my_settings', { p_settings: { notify_mentions: false } }); await old()
    await t.send('alice', 'ping @bob again')
    expect((await t.rows('bob', `select * from notifications where actor_id = $1`, [t.ids.alice])).length).toBe(1)
  })
  test('@everyone needs permission', async () => {
    expect((await t.send('alice', 'hey @everyone')).message.mentions_everyone).toBe(false)
    expect((await t.send('mod1', 'hey @everyone')).message.mentions_everyone).toBe(true)
    expect((await t.rows('alice', `select * from notifications where actor_id = $1 and kind = 'mention'`, [t.ids.mod1])).length).toBe(1)
  })
  test('reactions toggle and only accept emoji', async () => {
    const { message } = await t.send('alice', 'react to this')
    const react = (e: string) => t.rpc('bob', 'toggle_reaction', { p_message: message.id, p_emoji: e })
    for (const e of ['👍', '❤️', '👩‍💻', '🇭🇺', '1️⃣']) expect(await react(e), e).toBe(true)
    expect(await react('👍')).toBe(false)
    for (const e of ['lol', '<b>', '12', '', ' ', 'привет']) await expect(react(e), e).rejects.toThrow(/emoji/)
  })
  test('unread and mention counts', async () => {
    await t.rpc('bob', 'mark_read', { p_channel: t.general })
    await t.rpc('bob', 'update_my_settings', { p_settings: { notify_mentions: true } })
    await t.db.pg.query(`update channel_reads set last_read_at = now() - interval '1 minute' where user_id = $1`, [t.ids.bob])
    await t.send('alice', 'unread for @bob')
    const get = async () => (await t.rpc('bob', 'bootstrap')).channels.find((c: any) => c.id === t.general)
    expect(await get()).toMatchObject({ unread: 1, mentions: 1 })
    await t.rpc('bob', 'mark_read', { p_channel: t.general })
    expect(await get()).toMatchObject({ unread: 0, mentions: 0 })
  })
  test('search treats wildcards as plain text', async () => {
    await t.send('alice', 'giving 100% today')
    expect((await t.rows('bob', `select content from search_messages('100%')`)).length).toBe(1)
    expect(await t.rows('bob', `select content from search_messages('%%%')`)).toEqual([])
  })
  test('forum threads: create, reply, count, lock, delete', async () => {
    const ideas = await t.channel('ideas'), id = randomUUID()
    await expect(t.send('alice', 'no thread', { p_channel: ideas })).rejects.toThrow(/thread/)
    expect(await t.rpc('alice', 'create_thread', { p_id: id, p_message_id: randomUUID(), p_channel: ideas, p_title: 'Dark mode  please', p_content: 'It would help.' })).toMatchObject({ ok: true })
    await t.send('bob', 'agreed', { p_channel: ideas, p_thread: id })
    const [th] = await t.rows('bob', `select * from threads where id = $1`, [id])
    expect(th).toMatchObject({ title: 'Dark mode please', reply_count: 1 })
    await expect(t.rpc('alice', 'moderate_thread', { p_thread: id, p_action: 'delete' })).rejects.toThrow(/moderator/)
    await expect(t.rpc('alice', 'moderate_thread', { p_thread: id, p_action: 'lock' })).rejects.toThrow(/permission/)
    await t.rpc('mod1', 'moderate_thread', { p_thread: id, p_action: 'lock' }); await old()
    await expect(t.send('bob', 'late reply', { p_channel: ideas, p_thread: id })).rejects.toThrow(/locked/)
    await t.rpc('mod1', 'moderate_thread', { p_thread: id, p_action: 'delete' })
    expect((await t.rows('bob', `select * from messages where thread_id = $1 and content <> ''`, [id]))).toEqual([])
  })
})
