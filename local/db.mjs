// A real Postgres (PGlite) with just enough of Supabase's own schemas for our migrations to run unchanged.
import { readdir, readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm'

const migrations = new URL('../supabase/migrations/', import.meta.url)

const platform = `
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema extensions; grant usage on schema extensions to anon, authenticated;
grant usage on schema public to anon, authenticated;
-- Supabase grants everything on new objects by default. Copied here so tests prove we take it back.
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant all on functions to anon, authenticated;

create schema auth; grant usage on schema auth to anon, authenticated;
create table auth.users (id uuid primary key default gen_random_uuid(), email text unique not null, password text,
  raw_user_meta_data jsonb not null default '{}', created_at timestamptz not null default now());
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;

create schema realtime; grant usage on schema realtime to anon, authenticated;
create table realtime.messages (id bigint generated always as identity primary key, topic text, extension text, event text, payload jsonb, private boolean);
alter table realtime.messages enable row level security; grant select, insert on realtime.messages to authenticated;
create function realtime.topic() returns text language sql stable as $$ select nullif(current_setting('realtime.topic', true), '') $$;
create function realtime.send(payload jsonb, event text, topic text, private boolean default true) returns void language sql as
  $$ insert into realtime.messages (topic, extension, event, payload, private) values (topic, 'broadcast', event, payload, private) $$;
create publication supabase_realtime;

create schema storage; grant usage on schema storage to anon, authenticated;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id), name text, owner uuid, unique (bucket_id, name));
alter table storage.objects enable row level security; grant select, insert, update, delete on storage.objects to authenticated;
create function storage.foldername(name text) returns text[] language sql immutable as
  $$ select (string_to_array(name, '/'))[1:cardinality(string_to_array(name, '/')) - 1] $$;
`

// Stand-in for the replication stream that Supabase Realtime reads.
const outbox = `
create schema local;
create table local.outbox (id bigint generated always as identity primary key, tbl text, op text, new jsonb, old jsonb);
create function local.capture() returns trigger language plpgsql security definer as $$
begin insert into local.outbox (tbl, op, new, old) values (tg_table_name, tg_op,
  case when tg_op <> 'DELETE' then to_jsonb(new) end, case when tg_op = 'DELETE' then to_jsonb(old) end); return null; end $$;
do $$ declare t text; begin
  for t in select tablename from pg_publication_tables where pubname = 'supabase_realtime' loop
    execute format('create trigger local_capture after insert or update or delete on public.%I for each row execute function local.capture()', t);
  end loop; end $$;
`

export async function openDb(dataDir) {
  const pg = await PGlite.create({ dataDir, extensions: { pg_trgm } })
  const ready = (await pg.query(`select to_regclass('public.platform_settings') is not null as ok`)).rows[0].ok
  if (!ready) {
    await pg.exec(platform)
    for (const file of (await readdir(migrations)).filter((f) => f.endsWith('.sql')).sort()) {
      try { await pg.exec(await readFile(new URL(file, migrations), 'utf8')) }
      catch (e) { e.message = `${file}: ${e.message}`; throw e }
    }
    await pg.exec(outbox)
  }

  /** Runs SQL exactly as Supabase's API would for this person: their role, their JWT, RLS on. */
  const as = (uid, sql, params = [], topic = '') => pg.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('realtime.topic', $2, true)`, [uid ?? '', topic])
    await tx.exec(`set local role ${uid ? 'authenticated' : 'anon'}`)
    return tx.query(sql, params)
  })

  const createUser = async (email, username, meta = {}) =>
    (await pg.query(`insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id`, [email, { username, ...meta }])).rows[0].id

  return { pg, as, createUser }
}
