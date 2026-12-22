// Local stand-in for a Supabase project: Auth, REST, Realtime and Storage over the real migrations.
// For development and tests on this computer only. It listens on 127.0.0.1 and must never be deployed.
import { createServer } from 'node:http'
import { createHmac, randomBytes, scryptSync, timingSafeEqual, randomUUID } from 'node:crypto'
import { WebSocketServer } from 'ws'
import { openDb } from './db.mjs'

const PORT = Number(process.env.PORT ?? 54321)
const SECRET = process.env.LOCAL_JWT_SECRET ?? randomBytes(32).toString('hex')
const db = await openDb(process.env.DATA_DIR)
const files = new Map()
const refreshTokens = new Map()

const b64 = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url')
const sign = (s) => createHmac('sha256', SECRET).update(s).digest('base64url')
const hash = (pw, salt = randomBytes(16).toString('hex')) => `${salt}:${scryptSync(pw, salt, 32).toString('hex')}`
const matches = (pw, stored) => timingSafeEqual(Buffer.from(hash(pw, stored.split(':')[0])), Buffer.from(stored))
function verify(token) {
  const [h, p, s] = (token ?? '').split('.')
  if (!s || sign(`${h}.${p}`) !== s) return null
  const claims = JSON.parse(Buffer.from(p, 'base64url'))
  return claims.exp > Date.now() / 1000 ? claims.sub : null
}
const userJson = (u) => ({ id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email, email_confirmed_at: u.created_at,
  app_metadata: { provider: 'email' }, user_metadata: u.raw_user_meta_data, identities: [], created_at: u.created_at })
function session(u) {
  const exp = Math.floor(Date.now() / 1000) + 3600, refresh_token = randomUUID()
  refreshTokens.set(refresh_token, u.id)
  const body = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: u.id, email: u.email, role: 'authenticated', aud: 'authenticated', exp, session_id: randomUUID() })}`
  return { access_token: `${body}.${sign(body)}`, token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token, user: userJson(u) }
}
const one = async (sql, params) => (await db.pg.query(sql, params)).rows[0]
const httpError = (status, message, code = 'error') => Object.assign(new Error(message), { status, code })

// ───────── Auth ─────────
async function auth(path, method, body, uid, query) {
  if (path === 'signup') {
    if ((body.password ?? '').length < 8) throw httpError(422, 'Password should be at least 8 characters.', 'weak_password')
    if (await one(`select 1 from auth.users where email = $1`, [body.email.toLowerCase()])) throw httpError(422, 'User already registered', 'user_already_exists')
    try { return session(await one(`insert into auth.users (email, password, raw_user_meta_data) values ($1, $2, $3) returning *`, [body.email.toLowerCase(), hash(body.password), body.data ?? {}])) }
    catch { throw httpError(500, 'Database error saving new user', 'unexpected_failure') }
  }
  if (path === 'token' && query.get('grant_type') === 'password') {
    const u = await one(`select * from auth.users where email = $1`, [(body.email ?? '').toLowerCase()])
    if (!u || !matches(body.password ?? '', u.password)) throw httpError(400, 'Invalid login credentials', 'invalid_credentials')
    return session(u)
  }
  if (path === 'token') {
    const id = refreshTokens.get(body.refresh_token)
    if (!id) throw httpError(400, 'Invalid Refresh Token: Refresh Token Not Found', 'refresh_token_not_found')
    return session(await one(`select * from auth.users where id = $1`, [id]))
  }
  if (path === 'recover') {
    const u = await one(`select * from auth.users where email = $1`, [(body.email ?? '').toLowerCase()])
    if (u) {
      const s = session(u)
      lastRecovery = `${query.get('redirect_to')}#access_token=${s.access_token}&refresh_token=${s.refresh_token}&expires_in=3600&expires_at=${s.expires_at}&token_type=bearer&type=recovery`
      console.log(`\nPassword reset link for ${u.email}:\n${lastRecovery}\n`)
    }
    return {}
  }
  if (path === 'logout') return null
  if (path === 'user') {
    if (!uid) throw httpError(401, 'Invalid token', 'bad_jwt')
    if (method === 'PUT' && body.password) {
      if (body.password.length < 8) throw httpError(422, 'Password should be at least 8 characters.', 'weak_password')
      await db.pg.query(`update auth.users set password = $1 where id = $2`, [hash(body.password), uid])
    }
    return userJson(await one(`select * from auth.users where id = $1`, [uid]))
  }
  throw httpError(404, 'Not found')
}
let lastRecovery = null

// ───────── REST ─────────
const ident = (s) => { if (!/^[a-z_][a-z0-9_]*$/.test(s)) throw httpError(400, `Bad identifier ${s}`); return `"${s}"` }
const ops = { eq: '=', neq: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=' }
function where(col, value, params) {
  if (value.startsWith('not.')) return `not (${where(col, value.slice(4), params)})`
  const dot = value.indexOf('.'), op = value.slice(0, dot), arg = value.slice(dot + 1)
  if (op === 'is') return `${ident(col)} is ${arg === 'null' ? 'null' : arg === 'true' ? 'true' : 'false'}`
  if (op === 'in') { const list = arg.slice(1, -1).split(',').filter(Boolean).map((v) => v.replace(/^"|"$/g, '')); params.push(list); return `${ident(col)}::text = any($${params.length})` }
  if (op === 'ilike') { params.push(arg.replaceAll('*', '%')); return `${ident(col)} ilike $${params.length}` }
  if (!ops[op]) throw httpError(400, `Unsupported operator ${op}`)
  params.push(arg); return `${ident(col)} ${ops[op]} $${params.length}`
}
async function rest(path, method, body, uid, query, headers) {
  const single = (headers.accept ?? '').includes('vnd.pgrst.object')
  const pick = (rows) => { if (!single) return rows; if (rows.length !== 1) throw httpError(406, 'Cannot coerce the result to a single JSON object', 'PGRST116'); return rows[0] }
  if (path.startsWith('rpc/')) {
    const fn = path.slice(4), args = body ?? {}, keys = Object.keys(args)
    const meta = await one(`select p.proretset, t.typtype, t.typname, coalesce(array_to_json(p.proargnames), '[]') names, array_to_json(array(select format_type(x, null) from unnest(p.proargtypes) x)) types
      from pg_proc p join pg_type t on t.oid = p.prorettype where p.pronamespace = 'public'::regnamespace and p.proname = $1`, [fn])
    if (!meta) throw httpError(404, `Could not find the function public.${fn}`, 'PGRST202')
    const list = keys.map((k, i) => { const type = meta.types[meta.names.indexOf(k)]; if (!type) throw httpError(404, `No argument ${k}`, 'PGRST202'); return `${ident(k)} => $${i + 1}::${type}` }).join(', ')
    const values = keys.map((k) => args[k])
    const composite = meta.proretset || meta.typtype === 'c'
    const { rows } = await db.as(uid, `select ${composite ? '*' : `x`} from public.${ident(fn)}(${list}) x`, values)
    if (meta.typname === 'void') return null
    if (meta.proretset) return pick(rows)
    return composite ? rows[0] : rows[0].x
  }
  if (method !== 'GET') throw httpError(405, 'Only reads are used by this app')
  const params = [], conds = []
  for (const [k, v] of query) {
    if (['select', 'order', 'limit', 'offset'].includes(k)) continue
    conds.push(where(k, v, params))
  }
  const cols = query.get('select') ?? '*'
  const order = (query.get('order') ?? '').split(',').filter(Boolean).map((o) => { const [c, ...f] = o.split('.'); return `${ident(c)} ${f.includes('desc') ? 'desc' : 'asc'}` }).join(', ')
  const sql = `select ${cols === '*' ? '*' : cols.split(',').map(ident).join(', ')} from public.${ident(path)}${conds.length ? ` where ${conds.join(' and ')}` : ''}${order ? ` order by ${order}` : ''} limit ${Number(query.get('limit') ?? 1000)} offset ${Number(query.get('offset') ?? 0)}`
  return pick((await db.as(uid, sql, params)).rows)
}

// ───────── Storage ─────────
async function storage(path, method, raw, uid, headers) {
  const [, access, bucket, name] = path.match(/^object\/(?:(public)\/)?([^/]+)\/?(.*)$/) ?? []
  if (method === 'GET' && access) { const f = files.get(`${bucket}/${name}`); if (!f) throw httpError(404, 'Object not found'); return f }
  if (method === 'POST') {
    const b = await one(`select * from storage.buckets where id = $1`, [bucket])
    let type = headers['content-type'], data = raw
    if (type?.startsWith('multipart/form-data')) {
      const form = await new Response(raw, { headers: { 'content-type': type } }).formData()
      const file = [...form.values()].find((v) => typeof v !== 'string'); type = file.type; data = Buffer.from(await file.arrayBuffer())
    }
    if (!b.allowed_mime_types.includes(type)) throw httpError(415, `mime type ${type} is not supported`)
    if (data.length > Number(b.file_size_limit)) throw httpError(413, 'The object exceeded the maximum allowed size')
    await db.as(uid, `insert into storage.objects (bucket_id, name, owner) values ($1, $2, $3)`, [bucket, name, uid])
    files.set(`${bucket}/${name}`, { type, data }); return { Key: `${bucket}/${name}`, path: name, Id: randomUUID() }
  }
  if (method === 'DELETE') {
    const { rows } = await db.as(uid, `delete from storage.objects where bucket_id = $1 and name = any($2) returning name`, [bucket, JSON.parse(raw).prefixes])
    rows.forEach((r) => files.delete(`${bucket}/${r.name}`)); return rows
  }
  throw httpError(404, 'Not found')
}

// ───────── Realtime ─────────
const sockets = new Set()
const wss = new WebSocketServer({ noServer: true })
wss.on('connection', (ws, req) => {
  const v1 = new URL(req.url, 'http://x').searchParams.get('vsn') === '1.0.0'
  const client = { channels: new Map(), send: (join, ref, topic, event, payload) => ws.send(JSON.stringify(v1 ? { join_ref: join, ref, topic, event, payload } : [join, ref, topic, event, payload])) }
  sockets.add(client); ws.on('close', () => sockets.delete(client)); ws.on('error', () => {})
  ws.on('message', async (raw, binary) => {
    if (binary) return
    const m = JSON.parse(raw), [join, ref, topic, event, payload] = v1 ? [m.join_ref, m.ref, m.topic, m.event, m.payload] : m
    const reply = (status, response) => client.send(join, ref, topic, 'phx_reply', { status, response })
    if (event === 'heartbeat') return reply('ok', {})
    if (event === 'access_token') { const c = client.channels.get(topic); if (c) c.uid = verify(payload.access_token); return }
    if (event === 'phx_leave') { client.channels.delete(topic); return reply('ok', {}) }
    if (event !== 'phx_join') return
    const uid = verify(payload.access_token), name = topic.replace(/^realtime:/, ''), config = payload.config ?? {}
    if (config.private) {
      const allowed = await db.pg.transaction(async (tx) => {
        await tx.query(`insert into realtime.messages (topic, extension) values ($1, 'broadcast')`, [name])
        await tx.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('realtime.topic', $2, true)`, [uid ?? '', name])
        await tx.exec(`set local role authenticated`)
        const ok = (await tx.query(`select 1 from realtime.messages limit 1`)).rows.length > 0
        await tx.rollback(); return ok
      }).catch(() => false)
      if (!allowed) return reply('error', { reason: 'Unauthorized: You do not have permissions to read from this Channel topic: ' + name })
    }
    const changes = (config.postgres_changes ?? []).map((c, i) => ({ ...c, id: i + 1 }))
    client.channels.set(topic, { uid, join, name, private: !!config.private, changes })
    reply('ok', { postgres_changes: changes })
    if (changes.length) client.send(join, null, topic, 'system', { channel: name, extension: 'postgres_changes', message: 'Subscribed to PostgreSQL', status: 'ok' })
  })
})
const keys = { message_reactions: ['message_id', 'user_id', 'emoji'] }
let draining = Promise.resolve()
const drain = () => (draining = draining.then(async () => {
  const { rows } = await db.pg.query(`delete from local.outbox returning *`)
  const casts = (await db.pg.query(`delete from realtime.messages where event is not null returning *`)).rows
  for (const r of rows.sort((a, b) => a.id - b.id)) {
    const pk = keys[r.tbl] ?? ['id'], record = r.new ?? r.old
    for (const c of sockets) for (const [topic, ch] of c.channels) {
      const ids = ch.changes.filter((x) => x.table === r.tbl && (x.event === '*' || x.event === r.op)
        && (!x.filter || (([col, v]) => String(record[col]) === v)(x.filter.split('=eq.')))).map((x) => x.id)
      if (!ids.length) continue
      // Like the real service: rows are checked against RLS for each listener; deletes only carry the key.
      if (r.new && !(await db.as(ch.uid, `select 1 from public.${r.tbl} where ${pk.map((k, i) => `${k}::text = $${i + 1}`).join(' and ')}`, pk.map((k) => r.new[k])).catch(() => ({ rows: [] }))).rows.length) continue
      c.send(ch.join, null, topic, 'postgres_changes', { ids, data: { schema: 'public', table: r.tbl, commit_timestamp: new Date().toISOString(), type: r.op, errors: null,
        columns: Object.keys(record).map((name) => ({ name, type: 'text' })), record: r.new ?? {}, old_record: Object.fromEntries(pk.map((k) => [k, record[k]])) } })
    }
  }
  for (const b of casts.sort((a, b) => a.id - b.id)) for (const c of sockets) for (const [topic, ch] of c.channels)
    if (ch.name === b.topic && ch.private === b.private) c.send(ch.join, null, topic, 'broadcast', { type: 'broadcast', event: b.event, payload: b.payload })
}).catch((e) => console.error('realtime', e)))

// ───────── HTTP ─────────
const statusOf = { 42501: 403, 28000: 401 }
export const server = createServer(async (req, res) => {
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' }
  if (req.method === 'OPTIONS') { res.writeHead(204, { ...cors, 'access-control-allow-headers': req.headers['access-control-request-headers'] ?? '*' }); return res.end() }
  try {
    const url = new URL(req.url, 'http://localhost'), chunks = []
    for await (const c of req) chunks.push(c)
    const raw = Buffer.concat(chunks), uid = verify(req.headers.authorization?.replace(/^Bearer /, ''))
    const [, service, path] = url.pathname.match(/^\/(auth|rest|storage)\/v1\/(.*)$/) ?? []
    if (url.pathname === '/local/recovery') { res.writeHead(200, cors); return res.end(lastRecovery ?? '') }
    const json = service !== 'storage' && raw.length ? JSON.parse(raw) : {}
    const out = service === 'auth' ? await auth(path, req.method, json, uid, url.searchParams)
      : service === 'rest' ? await rest(path, req.method, json, uid, url.searchParams, req.headers)
      : service === 'storage' ? await storage(decodeURIComponent(path), req.method, raw, uid, req.headers) : (() => { throw httpError(404, 'Not found') })()
    if (out?.data instanceof Buffer) { res.writeHead(200, { ...cors, 'content-type': out.type }); return res.end(out.data) }
    if (out === null) { res.writeHead(204, cors); return res.end() }
    res.writeHead(200, { ...cors, 'content-type': 'application/json' }); res.end(JSON.stringify(out))
  } catch (e) {
    const status = e.status ?? statusOf[e.code] ?? 400
    if (!e.status && !['42501', '28000', 'P0001', '54000'].includes(e.code)) console.error(req.method, req.url, e.code, e.message)
    res.writeHead(status, { ...cors, 'content-type': 'application/json' }); res.end(JSON.stringify({ code: e.code, error_code: e.code, message: e.message, msg: e.message, details: null, hint: null }))
  } finally { drain() }
})
server.on('upgrade', (req, socket, head) => wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req)))

if (process.env.SEED !== '0') await (await import('./seed.mjs')).seed(db, hash)
server.listen(PORT, '127.0.0.1', () => console.log(`Local backend on http://127.0.0.1:${PORT}`))
