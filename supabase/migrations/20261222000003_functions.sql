-- CHAT, migration 3 of 5: every write goes through one of these functions.
-- Clients have no INSERT/UPDATE/DELETE rights on any table.

-- ───────────────────────────── Helpers ─────────────────────────────

-- Expected refusals. The client shows MESSAGE as it is.
create function app.fail(p_message text, p_code text default 'P0001') returns void
language plpgsql set search_path = '' as $$
begin
  raise exception using message = p_message, errcode = p_code;
end $$;

create function app.is_banned(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.user_bans
    where user_id = p_user and lifted_at is null and (expires_at is null or expires_at > now())
  );
$$;

create function app.rank_of(p_user uuid) returns int
language sql stable security definer set search_path = '' as $$
  select coalesce((select r.rank from public.profiles p join public.roles r on r.id = p.role_id where p.id = p_user), 0);
$$;

create function app.has_perm(p_user uuid, p_key text) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_user is not null and not app.is_banned(p_user) and exists (
    select 1 from public.profiles p
    left join public.role_permissions rp on rp.role_id = p.role_id and rp.permission_key = p_key
    where p.id = p_user and (p.role_id = 'owner' or rp.permission_key is not null)
  );
$$;

-- For RLS policies: asks about the caller only, so nobody can probe other people.
create function app.i_can(p_key text) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.has_perm(auth.uid(), p_key);
$$;

create function app.i_am_banned() returns boolean
language sql stable security definer set search_path = '' as $$
  select app.is_banned(auth.uid());
$$;

create function app.channel_ids_for(p_user uuid) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select c.id from public.channels c
  where p_user is not null
    and exists (select 1 from public.profiles where id = p_user)
    and not app.is_banned(p_user)
    and (
      not c.is_private
      or exists (select 1 from public.channel_members m where m.channel_id = c.id and m.user_id = p_user)
      or app.has_perm(p_user, 'channels.manage')
    );
$$;

create function app.my_channel_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select app.channel_ids_for(auth.uid());
$$;

create function app.can_view(p_user uuid, p_channel uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from app.channel_ids_for(p_user) x where x = p_channel);
$$;

-- Signed in, has a profile, not banned. Optionally holds a permission.
create function app.require(p_perm text default null) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null or not exists (select 1 from public.profiles where id = v_uid) then
    perform app.fail('Sign in to continue.', '28000');
  end if;
  if app.is_banned(v_uid) then perform app.fail('You are banned from this community.', '42501'); end if;
  if p_perm is not null and not app.has_perm(v_uid, p_perm) then
    perform app.fail('You do not have permission to do that.', '42501');
  end if;
  return v_uid;
end $$;

-- Nobody may act on themselves or on someone of the same or a higher rank.
create function app.require_outranks(p_actor uuid, p_target uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.profiles where id = p_target) then perform app.fail('That member no longer exists.'); end if;
  if p_actor = p_target then perform app.fail('You cannot do that to yourself.', '42501'); end if;
  if app.rank_of(p_target) >= app.rank_of(p_actor) then
    perform app.fail('You can only do that to members with a lower role than yours.', '42501');
  end if;
end $$;

create function app.require_writable(p_user uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
declare v_until timestamptz;
begin
  select until into v_until from public.user_timeouts where user_id = p_user and until > now();
  if v_until is not null then perform app.fail('You are timed out and cannot do that yet.', '42501'); end if;
end $$;

create function app.throttle(p_user uuid, p_action text, p_max int, p_window interval) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(p_user::text || p_action, 7));
  delete from app.action_log where user_id = p_user and action = p_action and created_at < clock_timestamp() - p_window;
  if (select count(*) from app.action_log where user_id = p_user and action = p_action) >= p_max then
    perform app.fail('You are doing that too often. Wait a moment and try again.', '54000');
  end if;
  insert into app.action_log (user_id, action) values (p_user, p_action);
end $$;

create function app.log(p_actor uuid, p_action text, p_target uuid default null, p_channel uuid default null, p_details jsonb default '{}')
returns void language sql security definer set search_path = '' as $$
  insert into public.moderation_logs (actor_id, action, target_user_id, channel_id, details)
  values (p_actor, p_action, p_target, p_channel, coalesce(p_details, '{}'));
$$;

create function app.notify(p_user uuid, p_kind text, p_actor uuid, p_body text,
  p_channel uuid default null, p_thread uuid default null, p_message uuid default null)
returns void language sql security definer set search_path = '' as $$
  insert into public.notifications (user_id, kind, actor_id, body, channel_id, thread_id, message_id)
  values (p_user, p_kind, p_actor, left(p_body, 200), p_channel, p_thread, p_message);
$$;

-- Server-sent live events. Clients can listen but never send, so they cannot be faked.
create function app.emit(p_topic text, p_event text, p_payload jsonb default '{}') returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform realtime.send(p_payload, p_event, p_topic, true);
end $$;

create function app.emit_user(p_user uuid, p_event text) returns void
language sql security definer set search_path = '' as $$
  select app.emit('user:' || p_user::text, p_event);
$$;

-- Drops control, zero-width and text-direction characters, which are used for spoofing and filter evasion.
-- U+200D (joiner) stays because many emoji need it.
create function app.clean(p_text text) returns text
language sql immutable set search_path = '' as $$
  select btrim(regexp_replace(
    regexp_replace(replace(coalesce(p_text, ''), E'\r\n', E'\n'),
      '[\u0001-\u0008\u000B-\u001F\u007F\u200B\u200C\u200E\u200F\u202A-\u202E\u2060-\u2069\uFEFF]', '', 'g'),
    '\n{4,}', E'\n\n\n', 'g'), E' \n\t');
$$;

create function app.squash(p_text text) returns text
language sql immutable set search_path = '' as $$
  select regexp_replace(lower(p_text), '\s+', ' ', 'g');
$$;

-- Content rules. Returns null when fine, otherwise {code, message}.
create function app.content_problem(p_user uuid, p_text text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  s public.platform_settings;
  v_links int; v_word text; v_low text := lower(p_text);
begin
  select * into s from public.platform_settings;
  if p_text = '' then return jsonb_build_object('code','empty','message','Write something first.'); end if;
  if char_length(p_text) > s.max_message_length then
    return jsonb_build_object('code','too_long','message', format('Keep messages under %s characters.', s.max_message_length));
  end if;
  if app.has_perm(p_user, 'messages.bypass_limits') then return null; end if;

  foreach v_word in array s.blocked_words loop
    if v_word <> '' and v_low ~ ('(^|[^[:alnum:]])' || regexp_replace(lower(v_word), '([.^$*+?()\[\]{}|\\-])', '\\\1', 'g') || '($|[^[:alnum:]])') then
      return jsonb_build_object('code','blocked_word','message','That message contains a word that is not allowed here.');
    end if;
  end loop;

  select count(*) into v_links from regexp_matches(v_low, '(https?://|www\.)', 'g');
  if v_links > s.max_links then
    return jsonb_build_object('code','links','message', format('Use at most %s links in one message.', s.max_links));
  end if;
  if v_links > 0 and exists (select 1 from public.profiles where id = p_user and created_at > now() - make_interval(mins => s.new_account_minutes)) then
    return jsonb_build_object('code','new_account_link','message', format('New accounts can post links after %s minutes.', s.new_account_minutes));
  end if;
  if p_text ~ '([^\s])\1{24,}' then
    return jsonb_build_object('code','repeat','message','That looks like spam: too many repeated characters.');
  end if;
  if char_length(p_text) >= 40
     and char_length(regexp_replace(p_text, '[^[:alpha:]]', '', 'g')) >= 30
     and char_length(regexp_replace(p_text, '[^[:upper:]]', '', 'g')) > 0.8 * char_length(regexp_replace(p_text, '[^[:alpha:]]', '', 'g')) then
    return jsonb_build_object('code','caps','message','Too many capital letters. Try again without shouting.');
  end if;
  return null;
end $$;

-- Records a refused message; repeated refusals become an automatic timeout.
create function app.strike(p_user uuid, p_problem jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.platform_settings; v_count int;
begin
  select * into s from public.platform_settings;
  delete from app.strikes where user_id = p_user and created_at < clock_timestamp() - interval '2 minutes';
  insert into app.strikes (user_id, code) values (p_user, p_problem->>'code');
  select count(*) into v_count from app.strikes where user_id = p_user;
  if s.auto_timeout_strikes > 0 and v_count >= s.auto_timeout_strikes then
    insert into public.user_timeouts (user_id, reason, issued_by, until)
    values (p_user, 'Automatic: too many refused messages', null, now() + make_interval(mins => s.auto_timeout_minutes))
    on conflict (user_id) do update set reason = excluded.reason, issued_by = null, created_at = now(),
      until = greatest(public.user_timeouts.until, excluded.until);
    delete from app.strikes where user_id = p_user;
    perform app.log(null, 'user.auto_timeout', p_user, null, jsonb_build_object('minutes', s.auto_timeout_minutes, 'last', p_problem->>'code'));
    perform app.emit_user(p_user, 'refresh');
    return jsonb_build_object('ok', false, 'code', 'timeout',
      'message', format('Too many refused messages. You can write again in %s min.', s.auto_timeout_minutes),
      'retry_after', s.auto_timeout_minutes * 60);
  end if;
  return p_problem || '{"ok": false}';
end $$;

-- ───────────────────────────── Accounts ─────────────────────────────

create function app.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_username text := lower(btrim(coalesce(new.raw_user_meta_data->>'username', '')));
  v_display  text := left(app.clean(coalesce(new.raw_user_meta_data->>'display_name', '')), 32);
  v_first    boolean;
begin
  perform pg_advisory_xact_lock(424201);
  v_first := not exists (select 1 from public.profiles);
  if not v_first and not (select registration_open from public.platform_settings) then
    raise exception 'Registration is closed.';
  end if;
  if v_username = '' then v_username := 'member_' || substr(replace(new.id::text, '-', ''), 1, 8); end if;
  if v_username !~ '^[a-z0-9_]{3,20}$' or v_username in ('everyone','here','admin','system','owner','moderator') then
    raise exception 'That username is not allowed.';
  end if;
  if exists (select 1 from public.profiles where username = v_username) then
    raise exception 'That username is taken.';
  end if;
  if v_display = '' then v_display := v_username; end if;
  -- The very first account owns the platform. User metadata can never set a role.
  insert into public.profiles (id, username, display_name, role_id)
  values (new.id, v_username, v_display, case when v_first then 'owner' else 'user' end);
  insert into public.user_settings (user_id) values (new.id);
  insert into public.user_activity (user_id) values (new.id);
  insert into public.channel_reads (user_id, channel_id) select new.id, id from public.channels;
  perform app.emit('lobby', 'profile', jsonb_build_object('id', new.id));
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function app.handle_new_user();

-- Callable before sign-in.
create function public.public_info() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('name', name, 'registration_open', registration_open or not exists (select 1 from public.profiles))
  from public.platform_settings;
$$;

create function public.username_available(p_username text) returns boolean
language sql stable security definer set search_path = '' as $$
  select lower(p_username) ~ '^[a-z0-9_]{3,20}$'
    and lower(p_username) not in ('everyone','here','admin','system','owner','moderator')
    and not exists (select 1 from public.profiles where username = lower(p_username));
$$;

-- Everything the app needs to start, in one round trip.
create function public.bootstrap() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_ban jsonb;
begin
  if v_uid is null or not exists (select 1 from public.profiles where id = v_uid) then
    perform app.fail('Sign in to continue.', '28000');
  end if;
  select jsonb_build_object('reason', reason, 'expires_at', expires_at) into v_ban from public.user_bans
    where user_id = v_uid and lifted_at is null and (expires_at is null or expires_at > now());
  if v_ban is not null then return jsonb_build_object('ban', v_ban); end if;
  return jsonb_build_object(
    'ban', null,
    'me', (select to_jsonb(p) from public.profiles p where id = v_uid),
    'settings', (select to_jsonb(s) - 'user_id' from public.user_settings s where user_id = v_uid),
    'timeout', (select jsonb_build_object('until', until, 'reason', reason) from public.user_timeouts where user_id = v_uid and until > now()),
    'permissions', (select coalesce(jsonb_agg(key), '[]') from public.permissions where app.has_perm(v_uid, key)),
    'roles', (select jsonb_agg(to_jsonb(r) order by r.rank desc) from public.roles r),
    'platform', (select jsonb_build_object('name', name, 'announcement', announcement, 'max_message_length', max_message_length) from public.platform_settings),
    'channels', (
      select coalesce(jsonb_agg(to_jsonb(c) || jsonb_build_object(
        'last_read_at', coalesce(r.last_read_at, '-infinity'::timestamptz),
        'unread', (select count(*) from (
          select 1 from public.messages m where m.channel_id = c.id and m.deleted_at is null
            and m.author_id is distinct from v_uid and m.created_at > coalesce(r.last_read_at, '-infinity') limit 100) x),
        'mentions', (select count(*) from public.notifications n
          where n.user_id = v_uid and n.channel_id = c.id and n.read_at is null and n.kind in ('mention','reply'))
      ) order by c.position, c.created_at), '[]')
      from public.channels c left join public.channel_reads r on r.channel_id = c.id and r.user_id = v_uid
      where c.id in (select app.channel_ids_for(v_uid))),
    'unread_notifications', (select count(*) from public.notifications where user_id = v_uid and read_at is null),
    'open_reports', case when app.has_perm(v_uid, 'reports.manage') then (select count(*) from public.reports where status = 'open') else 0 end
  );
end $$;

create function public.update_profile(p_username text, p_display_name text, p_bio text, p_accent text,
  p_avatar_path text, p_banner_path text) returns public.profiles
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := app.require('profile.customize'); v_row public.profiles;
  v_username text := lower(btrim(p_username)); v_name text := app.clean(p_display_name); v_bio text := app.clean(p_bio); v_path text;
begin
  perform app.throttle(v_uid, 'profile', 15, interval '5 minutes');
  if v_username !~ '^[a-z0-9_]{3,20}$' then perform app.fail('Usernames use 3 to 20 letters, numbers or underscores.'); end if;
  if v_username in ('everyone','here','admin','system','owner','moderator') then perform app.fail('That username is reserved.'); end if;
  if exists (select 1 from public.profiles where username = v_username and id <> v_uid) then perform app.fail('That username is taken.'); end if;
  if char_length(v_name) not between 1 and 32 or v_name ~ '\n' then perform app.fail('Display names use 1 to 32 characters.'); end if;
  if char_length(v_bio) > 300 then perform app.fail('Keep your bio under 300 characters.'); end if;
  if lower(p_accent) !~ '^#[0-9a-f]{6}$' then perform app.fail('Pick a valid color.'); end if;
  foreach v_path in array array_remove(array[p_avatar_path, p_banner_path], null) loop
    if v_path !~ ('^' || v_uid::text || '/[A-Za-z0-9_-]{1,64}\.(webp|png|jpg)$') then perform app.fail('That picture is not yours.', '42501'); end if;
  end loop;
  update public.profiles set username = v_username, display_name = v_name, bio = v_bio, accent = lower(p_accent),
    avatar_path = p_avatar_path, banner_path = p_banner_path
  where id = v_uid returning * into v_row;
  perform app.emit('lobby', 'profile', jsonb_build_object('id', v_uid));
  return v_row;
end $$;

create function public.update_my_settings(p_settings jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := app.require();
begin
  if coalesce(p_settings->>'presence', 'online') not in ('online','away','dnd','invisible') then perform app.fail('Unknown status.'); end if;
  update public.user_settings set
    presence        = coalesce(p_settings->>'presence', presence),
    show_last_seen  = coalesce((p_settings->>'show_last_seen')::boolean, show_last_seen),
    show_activity   = coalesce((p_settings->>'show_activity')::boolean, show_activity),
    notify_mentions = coalesce((p_settings->>'notify_mentions')::boolean, notify_mentions),
    notify_replies  = coalesce((p_settings->>'notify_replies')::boolean, notify_replies)
  where user_id = v_uid;
  if p_settings ? 'presence' then
    perform app.throttle(v_uid, 'presence', 20, interval '1 minute');
    perform app.emit('lobby', 'presence', '{}');
  end if;
end $$;

-- A profile as others may see it: private fields come back as null.
create function public.get_profile(p_username text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := app.require(); p public.profiles; s public.user_settings; a public.user_activity; v_full boolean; v_online boolean;
begin
  select * into p from public.profiles where username = lower(p_username);
  if p.id is null then return null; end if;
  select * into s from public.user_settings where user_id = p.id;
  select * into a from public.user_activity where user_id = p.id;
  v_full := p.id = v_uid;
  v_online := a.is_online and a.last_seen_at > now() - interval '100 seconds' and s.presence <> 'invisible';
  return jsonb_build_object(
    'profile', to_jsonb(p),
    'presence', case when v_online then s.presence else 'offline' end,
    'last_seen_at', case when v_full or (s.show_last_seen and s.presence <> 'invisible') then a.last_seen_at end,
    'activity', case when v_full or s.show_activity then jsonb_build_object(
      'messages', (select count(*) from public.messages where author_id = p.id and deleted_at is null),
      'threads', (select count(*) from public.threads where author_id = p.id and deleted_at is null),
      'reactions', (select count(*) from public.message_reactions r join public.messages m on m.id = r.message_id where m.author_id = p.id),
      'days', (select coalesce(jsonb_agg(jsonb_build_object('day', d::date, 'count', (
          select count(*) from public.messages m where m.author_id = p.id and m.deleted_at is null and m.created_at >= d and m.created_at < d + interval '1 day'
        )) order by d), '[]') from generate_series(date_trunc('day', now()) - interval '83 days', date_trunc('day', now()), interval '1 day') d)
    ) end,
    'banned', app.is_banned(p.id),
    'timeout_until', case when app.has_perm(v_uid, 'users.timeout') then (select until from public.user_timeouts where user_id = p.id and until > now()) end
  );
end $$;

-- Marks the caller as here and returns who else is. Invisible people are never included.
create function public.heartbeat() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := app.require(); v_was boolean;
begin
  select is_online and last_seen_at > now() - interval '100 seconds' into v_was from public.user_activity where user_id = v_uid;
  if v_was is not true or exists (select 1 from public.user_activity where user_id = v_uid and last_seen_at < now() - interval '15 seconds') then
    update public.user_activity set last_seen_at = now(), is_online = true where user_id = v_uid;
  end if;
  if v_was is not true and (select presence from public.user_settings where user_id = v_uid) <> 'invisible' then
    perform app.emit('lobby', 'presence', '{}');
  end if;
  return (select coalesce(jsonb_object_agg(a.user_id, s.presence), '{}')
    from public.user_activity a join public.user_settings s on s.user_id = a.user_id
    where a.is_online and a.last_seen_at > now() - interval '100 seconds'
      and (s.presence <> 'invisible' or a.user_id = v_uid) and not app.is_banned(a.user_id));
end $$;

create function public.go_offline() returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := app.require();
begin
  update public.user_activity set is_online = false, last_seen_at = now() where user_id = v_uid and is_online;
  if found and (select presence from public.user_settings where user_id = v_uid) <> 'invisible' then
    perform app.emit('lobby', 'presence', '{}');
  end if;
end $$;

-- ───────────────────────────── Messages ─────────────────────────────

create function app.apply_mentions(p_message public.messages) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.notifications (user_id, kind, actor_id, body, channel_id, thread_id, message_id)
  select p.id, 'mention', p_message.author_id, left(p_message.content, 200), p_message.channel_id, p_message.thread_id, p_message.id
  from public.profiles p join public.user_settings s on s.user_id = p.id
  where (p.id = any(p_message.mentions) or p_message.mentions_everyone)
    and p.id <> p_message.author_id and s.notify_mentions and app.can_view(p.id, p_message.channel_id)
    and not exists (select 1 from public.notifications n where n.user_id = p.id and n.message_id = p_message.id);
end $$;

create function app.find_mentions(p_content text) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct p.id), '{}')
  from regexp_matches(lower(p_content), '(?:^|[^a-z0-9_@/])@([a-z0-9_]{3,20})(?![a-z0-9_])', 'g') m
  join public.profiles p on p.username = m[1];
$$;

-- Returns {ok:true,message} or {ok:false,code,message,retry_after}. Spam refusals must not
-- raise, because an exception would roll the recorded strike back.
create function app.post(p_uid uuid, p_id uuid, p_channel uuid, p_content text, p_reply_to uuid, p_thread uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  s public.platform_settings; c public.channels; t public.threads; r public.messages; m public.messages;
  v_text text := app.clean(p_content); v_problem jsonb; v_free boolean; v_last timestamptz; v_until timestamptz;
  v_count int; v_oldest timestamptz; v_mentions uuid[]; v_wait numeric;
begin
  -- One message at a time per person, so parallel requests cannot slip past the limits.
  perform pg_advisory_xact_lock(hashtextextended(p_uid::text, 1));
  select * into m from public.messages where id = p_id;
  if m.id is not null then
    if m.author_id = p_uid and m.deleted_at is null then return jsonb_build_object('ok', true, 'message', to_jsonb(m)); end if;
    perform app.fail('That message could not be sent.');
  end if;

  select until into v_until from public.user_timeouts where user_id = p_uid and until > now();
  if v_until is not null then
    return jsonb_build_object('ok', false, 'code', 'timeout', 'message', 'You are timed out and cannot write yet.',
      'retry_after', ceil(extract(epoch from v_until - now())));
  end if;
  if p_id is null or not app.can_view(p_uid, p_channel) then perform app.fail('You do not have access to that channel.', '42501'); end if;
  select * into c from public.channels where id = p_channel;
  if c.is_locked and not app.has_perm(p_uid, 'channels.moderate') then perform app.fail('This channel is locked.', '42501'); end if;
  if c.kind = 'forum' and p_thread is null then perform app.fail('Start a thread to post here.'); end if;
  if p_thread is not null then
    select * into t from public.threads where id = p_thread and channel_id = p_channel and deleted_at is null;
    if t.id is null then perform app.fail('That thread no longer exists.'); end if;
    if t.is_locked and not app.has_perm(p_uid, 'channels.moderate') then perform app.fail('This thread is locked.', '42501'); end if;
  end if;
  if p_reply_to is not null then
    select * into r from public.messages where id = p_reply_to and channel_id = p_channel
      and thread_id is not distinct from p_thread and deleted_at is null;
    if r.id is null then perform app.fail('The message you are replying to was deleted.'); end if;
  end if;

  select * into s from public.platform_settings;
  v_free := app.has_perm(p_uid, 'messages.bypass_limits');
  v_problem := app.content_problem(p_uid, v_text);
  if v_problem is not null then
    if v_problem->>'code' in ('empty','too_long') then return v_problem || '{"ok": false}'; end if;
    return app.strike(p_uid, v_problem);
  end if;

  if not v_free then
    select max(created_at) into v_last from public.messages where author_id = p_uid;
    v_wait := s.cooldown_ms / 1000.0 - extract(epoch from clock_timestamp() - v_last);
    if v_wait > 0 then
      return app.strike(p_uid, jsonb_build_object('code','cooldown','message','You are sending messages too fast.','retry_after', ceil(v_wait)));
    end if;
    select count(*), min(created_at) into v_count, v_oldest from public.messages
      where author_id = p_uid and created_at > clock_timestamp() - make_interval(secs => s.rate_limit_seconds);
    if v_count >= s.rate_limit_count then
      return app.strike(p_uid, jsonb_build_object('code','rate_limit','message','Slow down a little.',
        'retry_after', greatest(1, ceil(s.rate_limit_seconds - extract(epoch from clock_timestamp() - v_oldest)))));
    end if;
    if c.slow_mode_seconds > 0 then
      select max(created_at) into v_last from public.messages where author_id = p_uid and channel_id = p_channel;
      v_wait := c.slow_mode_seconds - extract(epoch from clock_timestamp() - v_last);
      if v_wait > 0 then
        return jsonb_build_object('ok', false, 'code','slow_mode','message','Slow mode is on in this channel.','retry_after', ceil(v_wait));
      end if;
    end if;
    -- Short replies such as "ok" may repeat.
    if s.duplicate_seconds > 0 and char_length(v_text) >= 6 and exists (
      select 1 from public.messages where author_id = p_uid
        and created_at > clock_timestamp() - make_interval(secs => s.duplicate_seconds)
        and app.squash(content) = app.squash(v_text)) then
      return app.strike(p_uid, jsonb_build_object('code','duplicate','message','You already sent that message.'));
    end if;
  end if;

  v_mentions := app.find_mentions(v_text);
  if not v_free and cardinality(v_mentions) > s.max_mentions then
    return app.strike(p_uid, jsonb_build_object('code','mentions','message', format('Mention at most %s people at once.', s.max_mentions)));
  end if;

  insert into public.messages (id, channel_id, thread_id, author_id, content, reply_to, mentions, mentions_everyone)
  values (p_id, p_channel, p_thread, p_uid, v_text, p_reply_to, v_mentions,
    v_text ~* '(^|\s)@everyone($|[^a-z0-9_])' and app.has_perm(p_uid, 'messages.everyone'))
  returning * into m;

  if r.author_id is not null and r.author_id <> p_uid and app.can_view(r.author_id, p_channel)
     and (select notify_replies from public.user_settings where user_id = r.author_id) then
    perform app.notify(r.author_id, 'reply', p_uid, v_text, p_channel, p_thread, m.id);
  end if;
  perform app.apply_mentions(m);
  insert into public.channel_reads (user_id, channel_id, last_read_at) values (p_uid, p_channel, m.created_at)
    on conflict (user_id, channel_id) do update set last_read_at = greatest(public.channel_reads.last_read_at, excluded.last_read_at);
  return jsonb_build_object('ok', true, 'message', to_jsonb(m));
end $$;

create function public.send_message(p_id uuid, p_channel uuid, p_content text, p_reply_to uuid default null, p_thread uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := app.require('messages.send'); v_result jsonb;
begin
  v_result := app.post(v_uid, p_id, p_channel, p_content, p_reply_to, p_thread);
  if p_thread is not null and (v_result->>'ok')::boolean then
    update public.threads set last_activity_at = now(),
      reply_count = (select greatest(count(*) - 1, 0) from public.messages where thread_id = p_thread and deleted_at is null)
    where id = p_thread;
  end if;
  return v_result;
end $$;

create function public.create_thread(p_id uuid, p_message_id uuid, p_channel uuid, p_title text, p_content text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := app.require('threads.create'); v_title text := app.squash_title(p_title); v_result jsonb; v_problem jsonb;
begin
  if char_length(v_title) not between 3 and 120 then perform app.fail('Titles use 3 to 120 characters.'); end if;
  if not app.can_view(v_uid, p_channel) then perform app.fail('You do not have access to that channel.', '42501'); end if;
  if not exists (select 1 from public.channels where id = p_channel and kind = 'forum') then perform app.fail('Threads belong in forum channels.'); end if;
  v_problem := app.content_problem(v_uid, v_title);
  if v_problem is not null then return app.strike(v_uid, v_problem); end if;
  perform app.throttle(v_uid, 'thread', 5, interval '10 minutes');
  insert into public.threads (id, channel_id, author_id, title, excerpt) values (p_id, p_channel, v_uid, v_title, left(app.clean(p_content), 240));
  v_result := app.post(v_uid, p_message_id, p_channel, p_content, null, p_id);
  if not (v_result->>'ok')::boolean then delete from public.threads where id = p_id; end if;
  return v_result;
end $$;

create function app.squash_title(p_text text) returns text
language sql immutable set search_path = '' as $$
  select btrim(regexp_replace(app.clean(p_text), '\s+', ' ', 'g'));
$$;

create function public.edit_message(p_id uuid, p_content text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := app.require('messages.edit_own'); m public.messages; v_text text := app.clean(p_content); v_problem jsonb; v_mentions uuid[];
begin
  perform app.require_writable(v_uid);
  select * into m from public.messages where id = p_id and deleted_at is null for update;
  if m.id is null or not app.can_view(v_uid, m.channel_id) then perform app.fail('That message no longer exists.'); end if;
  if m.author_id is distinct from v_uid then perform app.fail('You can only edit your own messages.', '42501'); end if;
  if v_text = m.content then return jsonb_build_object('ok', true, 'message', to_jsonb(m)); end if;
  perform app.throttle(v_uid, 'edit', 20, interval '1 minute');
  v_problem := app.content_problem(v_uid, v_text);
  if v_problem is not null then
    if v_problem->>'code' in ('empty','too_long') then return v_problem || '{"ok": false}'; end if;
    return app.strike(v_uid, v_problem);
  end if;
  v_mentions := app.find_mentions(v_text);
  if not app.has_perm(v_uid, 'messages.bypass_limits') and cardinality(v_mentions) > (select max_mentions from public.platform_settings) then
    return app.strike(v_uid, jsonb_build_object('code','mentions','message','Too many mentions.'));
  end if;
  update public.messages set content = v_text, edited_at = now(), mentions = v_mentions where id = p_id returning * into m;
  perform app.apply_mentions(m);
  if m.thread_id is not null and not exists (select 1 from public.messages where thread_id = m.thread_id and created_at < m.created_at) then
    update public.threads set excerpt = left(v_text, 240) where id = m.thread_id;
  end if;
  return jsonb_build_object('ok', true, 'message', to_jsonb(m));
end $$;

create function public.delete_message(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := app.require(); m public.messages;
begin
  select * into m from public.messages where id = p_id and deleted_at is null for update;
  if m.id is null or not app.can_view(v_uid, m.channel_id) then perform app.fail('That message no longer exists.'); end if;
  if m.author_id = v_uid then
    if not app.has_perm(v_uid, 'messages.delete_own') then perform app.fail('You do not have permission to do that.', '42501'); end if;
  else
    if not app.has_perm(v_uid, 'messages.delete_any') then perform app.fail('You can only delete your own messages.', '42501'); end if;
    if app.rank_of(m.author_id) >= app.rank_of(v_uid) then
      perform app.fail('You can only do that to members with a lower role than yours.', '42501');
    end if;
    perform app.log(v_uid, 'message.delete', m.author_id, m.channel_id, jsonb_build_object('content', left(m.content, 500)));
  end if;
  -- The text is really removed, so it cannot be read back through the API.
  update public.messages set content = '', mentions = '{}', deleted_at = now(), pinned_at = null, pinned_by = null where id = p_id;
  delete from public.message_reactions where message_id = p_id;
  delete from public.notifications where message_id = p_id;
  if m.thread_id is not null then
    update public.threads set reply_count = (select greatest(count(*) - 1, 0) from public.messages where thread_id = m.thread_id and deleted_at is null)
    where id = m.thread_id;
  end if;
end $$;

create function public.toggle_reaction(p_message uuid, p_emoji text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := app.require('messages.react'); m public.messages;
begin
  perform app.require_writable(v_uid);
  if p_emoji is null or char_length(p_emoji) not between 1 and 16 or p_emoji ~ '^[0-9#*]+$'
     or p_emoji !~ '^[0-9#*\u00A9\u00AE\u200D\u203C-\u2BFF\u3030\u303D\u3297\u3299\uFE0F\U0001F000-\U0001FAFF\U000E0020-\U000E007F]+$' then
    perform app.fail('Pick an emoji.');
  end if;
  select * into m from public.messages where id = p_message and deleted_at is null;
  if m.id is null or not app.can_view(v_uid, m.channel_id) then perform app.fail('That message no longer exists.'); end if;
  perform app.throttle(v_uid, 'react', 25, interval '20 seconds');
  delete from public.message_reactions where message_id = p_message and user_id = v_uid and emoji = p_emoji;
  if found then return false; end if;
  if (select count(distinct emoji) from public.message_reactions where message_id = p_message) >= 20
     and not exists (select 1 from public.message_reactions where message_id = p_message and emoji = p_emoji) then
    perform app.fail('This message has the maximum number of different reactions.');
  end if;
  insert into public.message_reactions (message_id, user_id, emoji) values (p_message, v_uid, p_emoji) on conflict do nothing;
  return true;
end $$;

create function public.set_pinned(p_message uuid, p_pinned boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := app.require('messages.pin'); m public.messages;
begin
  select * into m from public.messages where id = p_message and deleted_at is null;
  if m.id is null or not app.can_view(v_uid, m.channel_id) then perform app.fail('That message no longer exists.'); end if;
  if p_pinned and (select count(*) from public.messages where channel_id = m.channel_id and pinned_at is not null) >= 50 then
    perform app.fail('A channel can have at most 50 pinned messages.');
  end if;
  update public.messages set pinned_at = case when p_pinned then now() end, pinned_by = case when p_pinned then v_uid end where id = p_message;
  perform app.log(v_uid, case when p_pinned then 'message.pin' else 'message.unpin' end, m.author_id, m.channel_id, '{}');
end $$;

create function public.moderate_thread(p_thread uuid, p_action text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := app.require(); t public.threads;
begin
  select * into t from public.threads where id = p_thread and deleted_at is null;
  if t.id is null or not app.can_view(v_uid, t.channel_id) then perform app.fail('That thread no longer exists.'); end if;
  if p_action in ('lock','unlock') then
    perform app.require('channels.moderate');
    update public.threads set is_locked = p_action = 'lock' where id = p_thread;
  elsif p_action in ('pin','unpin') then
    perform app.require('messages.pin');
    update public.threads set is_pinned = p_action = 'pin' where id = p_thread;
  elsif p_action = 'delete' then
    if t.author_id is distinct from v_uid then
      perform app.require('messages.delete_any');
      if app.rank_of(t.author_id) >= app.rank_of(v_uid) then
        perform app.fail('You can only do that to members with a lower role than yours.', '42501');
      end if;
    elsif t.reply_count > 0 and not app.has_perm(v_uid, 'messages.delete_any') then
      perform app.fail('Others have replied, so only a moderator can delete this thread.', '42501');
    else
      perform app.require('messages.delete_own');
    end if;
    delete from public.notifications where thread_id = p_thread;
    delete from public.message_reactions where message_id in (select id from public.messages where thread_id = p_thread);
    update public.messages set content = '', mentions = '{}', deleted_at = now(), pinned_at = null, pinned_by = null
      where thread_id = p_thread and deleted_at is null;
    update public.threads set deleted_at = now(), excerpt = '' where id = p_thread;
  else
    perform app.fail('Unknown action.');
  end if;
  if not (p_action = 'delete' and t.author_id = v_uid) then
    perform app.log(v_uid, 'thread.' || p_action, t.author_id, t.channel_id, jsonb_build_object('title', t.title));
  end if;
end $$;

create function public.set_typing(p_channel uuid, p_thread uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := app.require('messages.send');
begin
  if not app.can_view(v_uid, p_channel) then return; end if;
  if exists (select 1 from public.user_timeouts where user_id = v_uid and until > now()) then return; end if;
  if (select presence from public.user_settings where user_id = v_uid) = 'invisible' then return; end if;
  perform app.throttle(v_uid, 'typing', 30, interval '1 minute');
  perform app.emit('typing:' || p_channel::text, 'typing', jsonb_build_object('user_id', v_uid, 'thread_id', p_thread));
end $$;

create function public.mark_read(p_channel uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := app.require();
begin
  if not app.can_view(v_uid, p_channel) then return; end if;
  insert into public.channel_reads (user_id, channel_id, last_read_at) values (v_uid, p_channel, clock_timestamp())
    on conflict (user_id, channel_id) do update set last_read_at = excluded.last_read_at;
  update public.notifications set read_at = now() where user_id = v_uid and channel_id = p_channel and read_at is null;
end $$;

create function public.mark_notifications_read(p_id uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := app.require();
begin
  update public.notifications set read_at = now() where user_id = v_uid and read_at is null and (p_id is null or id = p_id);
end $$;

create function public.search_messages(p_query text, p_channel uuid default null, p_author uuid default null, p_before timestamptz default null)
returns setof public.messages
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := app.require(); v_like text; q text := btrim(coalesce(p_query, ''));
begin
  if char_length(q) < 2 then return; end if;
  perform app.throttle(v_uid, 'search', 40, interval '1 minute');
  v_like := '%' || replace(replace(replace(left(q, 100), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  return query
    select m.* from public.messages m
    where m.content ilike v_like and m.deleted_at is null
      and m.channel_id in (select app.channel_ids_for(v_uid))
      and (p_channel is null or m.channel_id = p_channel)
      and (p_author is null or m.author_id = p_author)
      and (p_before is null or m.created_at < p_before)
    order by m.created_at desc limit 25;
end $$;

create function public.create_report(p_reason text, p_details text, p_message uuid default null, p_user uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := app.require('reports.create'); m public.messages; v_target uuid := p_user;
begin
  if p_message is not null then
    select * into m from public.messages where id = p_message and deleted_at is null;
    if m.id is null or not app.can_view(v_uid, m.channel_id) then perform app.fail('That message no longer exists.'); end if;
    v_target := m.author_id;
  end if;
  if v_target is null or not exists (select 1 from public.profiles where id = v_target) then perform app.fail('Choose what to report.'); end if;
  if v_target = v_uid then perform app.fail('You cannot report yourself.'); end if;
  if exists (select 1 from public.reports where reporter_id = v_uid and status = 'open' and target_user_id = v_target and message_id is not distinct from p_message) then
    perform app.fail('You already reported this. A moderator will look at it.');
  end if;
  perform app.throttle(v_uid, 'report', 5, interval '10 minutes');
  insert into public.reports (reporter_id, target_user_id, message_id, channel_id, message_snapshot, reason, details)
  values (v_uid, v_target, p_message, m.channel_id, left(m.content, 1000), p_reason, left(app.clean(p_details), 500));
  insert into public.notifications (user_id, kind, actor_id, body)
    select id, 'report', null, 'A new report is waiting for review' from public.profiles where app.has_perm(id, 'reports.manage') and id <> v_uid;
end $$;
