import { beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { randomUUID, setup } from './helpers'

let t: Awaited<ReturnType<typeof setup>>
beforeAll(async () => { t = await setup() }, 60_000)
beforeEach(() => t.rest())

const fails = async (p: Promise<unknown>, text: RegExp) => { await expect(p).rejects.toThrow(text) }
async function post(who: string, content: string) {
  const r = await t.send(who, content); expect(r).toMatchObject({ ok: true }); await t.rest()
  return r.message.id as string
}
async function privateRoom() {
  const c = await t.rows('owner1', `select * from save_channel(null, $1, '', 'chat', 'Staff', true, false, 0, array[$2]::uuid[])`, [`secret ${randomUUID().slice(0, 6)}`, t.ids.admin1])
  return c[0].id as string
}

describe('status line', () => {
  test('set, shown to everyone, cleared', async () => {
    expect(await t.rpc('alice', 'set_status', { p_status: '  Away until Monday ' })).toMatchObject({ status: 'Away until Monday' })
    expect((await t.rows('bob', `select status from profiles where id = $1`, [t.ids.alice]))[0].status).toBe('Away until Monday')
    expect(await t.rpc('alice', 'set_status', { p_status: '' })).toMatchObject({ status: '' })
  })
  test('one short line that follows the content rules', async () => {
    await fails(t.rpc('alice', 'set_status', { p_status: 'x'.repeat(81) }), /under 80/)
    await fails(t.rpc('alice', 'set_status', { p_status: 'two\nlines' }), /one line/)
    await t.rpc('admin1', 'update_platform_settings', { p_changes: { blocked_words: ['badword'] } })
    await fails(t.rpc('alice', 'set_status', { p_status: 'such a badword' }), /not allowed/)
    await t.rpc('admin1', 'update_platform_settings', { p_changes: { blocked_words: [] } })
  })
  test('a moderator reset clears it', async () => {
    await t.rpc('bob', 'set_status', { p_status: 'Hello' })
    await t.rpc('admin1', 'reset_profile', { p_user: t.ids.bob })
    expect((await t.rows('bob', `select status from profiles where id = $1`, [t.ids.bob]))[0].status).toBe('')
  })
  test('nobody can write it directly', async () => {
    await fails(t.rows('alice', `update profiles set status = 'hacked' where id = $1`, [t.ids.alice]), /permission denied/)
  })
})

describe('saved messages', () => {
  test('save, list and unsave', async () => {
    const id = await post('bob', 'worth keeping')
    expect(await t.rpc('alice', 'toggle_saved', { p_message: id })).toBe(true)
    const list = await t.rpc('alice', 'list_saved')
    expect(list[0]).toMatchObject({ id, content: 'worth keeping' })
    expect(list[0].saved_at).toBeTruthy()
    expect(await t.rpc('alice', 'toggle_saved', { p_message: id })).toBe(false)
    expect(await t.rpc('alice', 'list_saved')).toEqual([])
  })
  test('private to the person who saved', async () => {
    const id = await post('bob', 'saved by alice only')
    await t.rpc('alice', 'toggle_saved', { p_message: id })
    expect(await t.rows('bob', `select * from saved_messages`)).toEqual([])
    expect(await t.rpc('bob', 'list_saved')).toEqual([])
    expect((await t.rows('alice', `select * from saved_messages`)).length).toBeGreaterThan(0)
    await fails(t.rows('alice', `insert into saved_messages (user_id, message_id) values ($1, $2)`, [t.ids.bob, id]), /permission denied/)
  })
  test('cannot save what you cannot see, and deleted messages drop out', async () => {
    const room = await privateRoom()
    const r = await t.rpc('admin1', 'send_message', { p_id: randomUUID(), p_channel: room, p_content: 'staff only' }); await t.rest()
    await fails(t.rpc('alice', 'toggle_saved', { p_message: r.message.id }), /no longer exists/)
    const id = await post('alice', 'about to go')
    await t.rpc('bob', 'toggle_saved', { p_message: id })
    await t.rpc('alice', 'delete_message', { p_id: id })
    expect((await t.rpc('bob', 'list_saved')).some((m: { id: string }) => m.id === id)).toBe(false)
  })
})

describe('edit history', () => {
  test('keeps earlier versions in order', async () => {
    const id = await post('alice', 'first draft')
    await t.rpc('alice', 'edit_message', { p_id: id, p_content: 'second draft' })
    await t.rpc('alice', 'edit_message', { p_id: id, p_content: 'final words' })
    const h = await t.rpc('bob', 'message_history', { p_id: id })
    expect(h.map((v: { content: string }) => v.content)).toEqual(['first draft', 'second draft', 'final words'])
    expect(h.at(-1).current).toBe(true)
  })
  test('only for people who can see the message, never read directly', async () => {
    const room = await privateRoom()
    const r = await t.rpc('admin1', 'send_message', { p_id: randomUUID(), p_channel: room, p_content: 'secret v1' }); await t.rest()
    await t.rpc('admin1', 'edit_message', { p_id: r.message.id, p_content: 'secret v2' })
    await fails(t.rpc('alice', 'message_history', { p_id: r.message.id }), /no longer exists/)
    await fails(t.rows('admin1', `select * from message_edits`), /permission denied/)
  })
  test('deleting a message removes its history', async () => {
    const id = await post('alice', 'oops v1')
    await t.rpc('alice', 'edit_message', { p_id: id, p_content: 'oops v2' })
    await t.rpc('alice', 'delete_message', { p_id: id })
    expect((await t.db.pg.query(`select count(*)::int as n from message_edits where message_id = $1`, [id])).rows[0].n).toBe(0)
  })
})
