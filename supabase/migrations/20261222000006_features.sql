-- CHAT, migration 6: status lines, saved messages and edit history.

-- ───────────────────────────── Status line ─────────────────────────────

alter table public.profiles add column status text not null default '' check (char_length(status) <= 80);

-- A short line under your name, such as "Away until Monday". Empty clears it.
create function public.set_status(p_status text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := app.require('profile.customize'); v_text text := app.clean(p_status); v_problem jsonb; v_row public.profiles;
begin
  perform app.throttle(v_uid, 'status', 20, interval '5 minutes');
  if char_length(v_text) > 80 or v_text ~ '\n' then perform app.fail('Keep your status to one line under 80 characters.'); end if;
  if v_text <> '' then
    v_problem := app.content_problem(v_uid, v_text);
    if v_problem is not null then perform app.fail(v_problem->>'message'); end if;
  end if;
  update public.profiles set status = v_text where id = v_uid returning * into v_row;
  perform app.emit('lobby', 'profile', jsonb_build_object('id', v_uid));
  return to_jsonb(v_row);
end $$;

-- Same as before, and now also clears the status line.
create or replace function public.reset_profile(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := app.require('users.manage');
begin
  perform app.require_outranks(v_uid, p_user);
  update public.profiles set display_name = username, bio = '', status = '', avatar_path = null, banner_path = null where id = p_user;
  perform app.log(v_uid, 'user.reset_profile', p_user);
  perform app.notify(p_user, 'moderation', null, 'A moderator reset your profile');
  perform app.emit('lobby', 'profile', jsonb_build_object('id', p_user));
  perform app.emit_user(p_user, 'refresh');
end $$;

-- ───────────────────────────── Saved messages ─────────────────────────────

-- Private bookmarks. Only the person who saved a message can see that they did.
create table public.saved_messages (
  user_id    uuid not null references public.profiles(id) on delete cascade,
  message_id uuid not null references public.messages(id) on delete cascade,
  created_at timestamptz not null default clock_timestamp(),
  primary key (user_id, message_id)
);
create index saved_messages_list_idx on public.saved_messages (user_id, created_at desc);
create index saved_messages_message_idx on public.saved_messages (message_id);
alter table public.saved_messages enable row level security;
revoke all on public.saved_messages from anon, authenticated;
grant select on public.saved_messages to authenticated;
create policy "read own saved" on public.saved_messages for select to authenticated using (user_id = (select auth.uid()));

create function public.toggle_saved(p_message uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := app.require(); m public.messages;
begin
  select * into m from public.messages where id = p_message and deleted_at is null;
  if m.id is null or not app.can_view(v_uid, m.channel_id) then perform app.fail('That message no longer exists.'); end if;
  perform app.throttle(v_uid, 'save', 40, interval '1 minute');
  delete from public.saved_messages where user_id = v_uid and message_id = p_message;
  if found then return false; end if;
  if (select count(*) from public.saved_messages where user_id = v_uid) >= 500 then
    perform app.fail('You can keep up to 500 saved messages. Remove some first.');
  end if;
  insert into public.saved_messages (user_id, message_id) values (v_uid, p_message) on conflict do nothing;
  return true;
end $$;

-- Your saved messages, newest first. Ones you can no longer see are left out.
create function public.list_saved(p_before timestamptz default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(m) || jsonb_build_object('saved_at', s.created_at) order by s.created_at desc), '[]')
  from (select * from public.saved_messages
        where user_id = auth.uid() and (p_before is null or created_at < p_before)
        order by created_at desc limit 50) s
  join public.messages m on m.id = s.message_id
  where m.deleted_at is null and app.can_view(auth.uid(), m.channel_id);
$$;

-- ───────────────────────────── Edit history ─────────────────────────────

-- Earlier versions of edited messages. Read only through message_history().
create table public.message_edits (
  id         bigint generated always as identity primary key,
  message_id uuid not null references public.messages(id) on delete cascade,
  content    text not null,
  written_at timestamptz not null
);
create index message_edits_message_idx on public.message_edits (message_id, written_at);
alter table public.message_edits enable row level security;
revoke all on public.message_edits from anon, authenticated;

create function app.keep_history() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.deleted_at is not null then
    -- A deleted message takes its history with it.
    delete from public.message_edits where message_id = old.id;
  elsif old.deleted_at is null and new.content is distinct from old.content then
    insert into public.message_edits (message_id, content, written_at) values (old.id, old.content, coalesce(old.edited_at, old.created_at));
    delete from public.message_edits where id in (
      select id from public.message_edits where message_id = old.id order by written_at desc offset 20);
  end if;
  return null;
end $$;
create trigger messages_keep_history after update of content, deleted_at on public.messages
  for each row execute function app.keep_history();

-- Every version of a message, oldest first, ending with the current text.
create function public.message_history(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := app.require(); m public.messages;
begin
  select * into m from public.messages where id = p_id and deleted_at is null;
  if m.id is null or not app.can_view(v_uid, m.channel_id) then perform app.fail('That message no longer exists.'); end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('content', content, 'at', written_at) order by written_at), '[]') from public.message_edits where message_id = p_id)
    || jsonb_build_array(jsonb_build_object('content', m.content, 'at', coalesce(m.edited_at, m.created_at), 'current', true));
end $$;

-- ───────────────────────────── Permissions ─────────────────────────────

revoke all on function app.keep_history() from public, anon, authenticated;
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = any(array['set_status','toggle_saved','list_saved','message_history']) loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
