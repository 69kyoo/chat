// Example community for local development. Sign in as nora, daniel, mira, tom, lena, oskar, june or felix
// at <name>@example.test. The password is below; it only exists in this local database.
export const DEV_PASSWORD = 'local-dev-only'
const people = [
  ['nora', 'Nóra Vass', '#ffc061', 'owner', 'Keeps the lights on around here. Architect by day, sourdough by night.'],
  ['daniel', 'Daniel Okafor', '#6db9ff', 'administrator', 'Backend person. Ask me about indexes.'],
  ['mira', 'Mira Holt', '#4cd3c2', 'moderator', 'Moderator. Also: birds.'],
  ['tom', 'Tom Reyes', '#93d26e', 'user', 'Film photography and long walks to the lab.'],
  ['lena', 'Lena Brandt', '#f58bb8', 'user', 'Type designer in Leipzig.'],
  ['oskar', 'Oskar Lind', '#a99bff', 'user', 'Synths, solder, repeat.'],
  ['june', 'June Park', '#ff8a7a', 'user', ''],
  ['felix', 'Felix Moreau', '#b9c6cc', 'user', 'Cyclist. Slow one.'],
]
const talk = [
  ['tom', 'First roll back from the lab. The night shots by the river actually worked'],
  ['tom', 'I metered for the windows and let everything else fall into shadow'],
  ['lena', 'The one with the tram is lovely. What film is it?'],
  ['tom', 'CineStill 800T, pushed one stop. Grain is heavy but I like it'],
  ['oskar', '> let everything else fall into shadow\nThis is also my approach to housekeeping'],
  ['mira', 'Reminder that **photo walk signups** close on Thursday. Details are pinned'],
  ['june', '@tom could you bring the medium format one? I have never seen one up close'],
  ['tom', 'Sure, I will pack it. Mind the shutter, it sounds like a door'],
  ['daniel', 'Search is faster now. If you still see delays, tell me the time it happened and I will look at the logs'],
  ['felix', 'Can confirm, it found a message of mine from the first week in no time'],
  ['lena', 'Working on numerals today. `font-variant-numeric: tabular-nums` will finally do something in our typeface'],
  ['nora', 'We passed one hundred conversations this week. Thank you all for making this a good place to be'],
]
export async function seed({ pg }, hash) {
  if ((await pg.query(`select 1 from profiles limit 1`)).rows.length) return
  const ids = {}
  for (const [u, name, accent, role, bio] of people) {
    ids[u] = (await pg.query(`insert into auth.users (email, password, raw_user_meta_data) values ($1, $2, $3) returning id`, [`${u}@example.test`, hash(DEV_PASSWORD), { username: u, display_name: name }])).rows[0].id
    await pg.query(`update profiles set accent = $2, role_id = $3, bio = $4, created_at = now() - (random() * 60 + 20) * interval '1 day' where id = $1`, [ids[u], accent, role, bio])
  }
  const ch = Object.fromEntries((await pg.query(`select slug, id from channels`)).rows.map((r) => [r.slug, r.id]))
  const say = async (who, channel, text, minutesAgo, thread = null) => (await pg.query(
    `insert into messages (id, channel_id, thread_id, author_id, content, mentions, created_at) values (gen_random_uuid(), $1, $2, $3, $4, app.find_mentions($4), now() - $5 * interval '1 minute') returning id`,
    [ch[channel], thread, ids[who], text, minutesAgo])).rows[0].id
  // Older history, so scrolling back has something to load.
  const small = ['Morning all', 'Anyone up for lunch near the canal?', 'That talk was better than I expected', 'I fixed the noisy key on the Juno', 'Rain again', 'Does anyone have a spare 52mm filter?', 'The new bakery is open', 'Agreed', 'I will be there at six', 'Try turning the contrast down first']
  const names = people.map((p) => p[0])
  for (let i = 130; i > 0; i--) await say(names[(i * 7) % 8], 'general', small[(i * 3) % small.length], 1500 + i * 190)
  const made = []
  for (const [i, [who, text]] of talk.entries()) made.push(await say(who, 'general', text, (talk.length - i) * 6 + (i > 1 ? 0 : 4)))
  await pg.query(`update messages set reply_to = $1 where id = $2`, [made[1], made[2]])
  await pg.query(`update messages set pinned_at = now(), pinned_by = author_id where id = $1`, [made[5]])
  for (const [m, emoji, who] of [[0, '🔥', ['lena', 'mira', 'june', 'nora']], [0, '🎞️', ['oskar']], [4, '😂', ['tom', 'lena', 'felix', 'daniel', 'mira']], [11, '❤️', names.slice(1)], [11, '🎉', ['tom', 'june']], [8, '⚡', ['felix', 'nora']]])
    for (const w of who) await pg.query(`insert into message_reactions (message_id, user_id, emoji) values ($1, $2, $3)`, [made[m], ids[w], emoji])
  await say('nora', 'announcements', 'Welcome to our new home. Have a look around, set up your profile and pick a color you like.', 4000)
  await say('nora', 'announcements', 'Forum threads are here. Use **#ideas** for anything that needs more than a few lines.', 900)
  await say('june', 'introductions', 'Hi, I am June. I draw comics about public transport.', 700)
  await say('oskar', 'introductions', 'Welcome! There is a tram discussion with your name on it', 690)
  for (const [who, title, first, replies, pin] of [
    ['mira', 'Photo walk: Saturday along the river', 'Meeting at the old lock at 15:00, then upstream until the light goes. Bring any camera, phones count.\n\nWe end at the café with the green door.', [['tom', 'In. I will bring two spare rolls'], ['june', 'Count me in'], ['lena', 'Joining from the bridge, I finish at three']], true],
    ['oskar', 'A shared library of field recordings', 'I have about forty hours of trains, rain and refrigerators. Would anyone use them if I sorted them?', [['felix', 'The refrigerators, yes']], false],
    ['lena', 'Which typeface should the zine use?', 'We need something that survives a bad photocopier. I have three candidates and strong opinions.', [], false]]) {
    const id = (await pg.query(`insert into threads (id, channel_id, author_id, title, excerpt, reply_count, is_pinned, last_activity_at) values (gen_random_uuid(), $1, $2, $3, $4, $5, $6, now() - $7 * interval '1 hour') returning id`,
      [ch.ideas, ids[who], title, first, replies.length, pin, replies.length ? 2 : 9])).rows[0].id
    await say(who, 'ideas', first, 1300, id)
    for (const [i, [w, text]] of replies.entries()) await say(w, 'ideas', text, 400 - i * 60, id)
  }
  await pg.query(`insert into reports (reporter_id, target_user_id, message_id, channel_id, message_snapshot, reason, details) values ($1, $2, $3, $4, $5, 'spam', 'Posted the same thing in three channels')`, [ids.lena, ids.felix, made[9], ch.general, talk[9][1]])
  await pg.query(`update channel_reads set last_read_at = now() where user_id <> all($1)`, [[ids.tom]])
  await pg.query(`update channel_reads set last_read_at = now() - interval '25 minutes'`)
  await pg.query(`update user_activity set is_online = true, last_seen_at = now() + interval '1 day' where user_id = any($1)`, [[ids.lena, ids.oskar, ids.mira, ids.daniel]])
  await pg.query(`update user_settings set presence = 'dnd' where user_id = $1`, [ids.oskar]); await pg.query(`update user_settings set presence = 'away' where user_id = $1`, [ids.daniel])
  await pg.exec(`delete from local.outbox; delete from realtime.messages`)
}
