-- CHAT, migration 4 of 5: moderation and administration functions.

-- ───────────────────────── Timeouts and bans ─────────────────────────

create function public.timeout_user(p_user uuid, p_minutes int, p_reason text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := app.require('users.timeout'); v_reason text := left(app.clean(p_reason), 300);
begin
  perform app.require_outranks(v_uid, p_user);
  if p_minutes is null or p_minutes not between 1 and 40320 then perform app.fail('Timeouts last between 1 minute and 28 days.'); end if;
  insert into public.user_timeouts (user_id, reason, issued_by, until) values (p_user, v_reason, v_uid, now() + make_interval(mins => p_minutes))
    on conflict (user_id) do update set reason = excluded.reason, issued_by = excluded.issued_by, until = excluded.until, created_at = now();
  perform app.log(v_uid, 'user.timeout', p_user, null, jsonb_build_object('minutes', p_minutes, 'reason', v_reason));
  perform app.notify(p_user, 'moderation', null, 'You were timed out' || case when v_reason <> '' then ': ' || v_reason else '' end);
  perform app.emit_user(p_user, 'refresh');
end $$;

create function public.remove_timeout(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := app.require('users.timeout');
begin
  perform app.require_outranks(v_uid, p_user);
  delete from public.user_timeouts where user_id = p_user;
  if found then
    perform app.log(v_uid, 'user.timeout_remove', p_user);
    perform app.emit_user(p_user, 'refresh');
  end if;
end $$;

create function public.ban_user(p_user uuid, p_reason text, p_days int default null, p_delete_messages boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := app.require('users.ban'); v_reason text := left(app.clean(p_reason), 300);
begin
  perform app.require_outranks(v_uid, p_user);
  if v_reason = '' then perform app.fail('Give a reason for the ban.'); end if;
  if p_days is not null and p_days not between 1 and 3650 then perform app.fail('Bans last between 1 day and 10 years, or forever.'); end if;
  update public.user_bans set lifted_at = now(), lifted_by = v_uid where user_id = p_user and lifted_at is null;
  insert into public.user_bans (user_id, reason, banned_by, expires_at)
    values (p_user, v_reason, v_uid, now() + make_interval(days => p_days));
  if p_delete_messages then
    delete from public.message_reactions r using public.messages m where m.id = r.message_id and m.author_id = p_user and m.created_at > now() - interval '7 days';
    update public.messages set content = '', mentions = '{}', deleted_at = now(), pinned_at = null, pinned_by = null
      where author_id = p_user and deleted_at is null and created_at > now() - interval '7 days';
  end if;
  update public.user_activity set is_online = false where user_id = p_user;
  perform app.log(v_uid, 'user.ban', p_user, null, jsonb_build_object('reason', v_reason, 'days', p_days, 'deleted_messages', p_delete_messages));
  perform app.emit_user(p_user, 'refresh');
  perform app.emit('lobby', 'presence', '{}');
end $$;

create function public.unban_user(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := app.require('users.ban');
begin
  perform app.require_outranks(v_uid, p_user);
  update public.user_bans set lifted_at = now(), lifted_by = v_uid where user_id = p_user and lifted_at is null;
  if not found then perform app.fail('That member is not banned.'); end if;
  perform app.log(v_uid, 'user.unban', p_user);
  perform app.emit_user(p_user, 'refresh');
end $$;

create function public.reset_profile(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := app.require('users.manage');
begin
  perform app.require_outranks(v_uid, p_user);
  update public.profiles set display_name = username, bio = '', avatar_path = null, banner_path = null where id = p_user;
  perform app.log(v_uid, 'user.reset_profile', p_user);
  perform app.notify(p_user, 'moderation', null, 'A moderator reset your profile');
  perform app.emit('lobby', 'profile', jsonb_build_object('id', p_user));
  perform app.emit_user(p_user, 'refresh');
end $$;

create function public.handle_report(p_report uuid, p_status text, p_note text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := app.require('reports.manage'); r public.reports;
begin
  if p_status is null or p_status not in ('open','resolved','dismissed') then perform app.fail('Unknown status.'); end if;
  select * into r from public.reports where id = p_report for update;
  if r.id is null then perform app.fail('That report no longer exists.'); end if;
  if r.target_user_id = v_uid then perform app.fail('Someone else has to handle a report about you.', '42501'); end if;
  update public.reports set status = p_status, resolution_note = left(app.clean(p_note), 500),
    handled_by = case when p_status = 'open' then null else v_uid end, handled_at = case when p_status = 'open' then null else now() end
  where id = p_report;
  perform app.log(v_uid, 'report.' || p_status, r.target_user_id, r.channel_id, jsonb_build_object('reason', r.reason, 'note', left(p_note, 200)));
end $$;

-- ───────────────────────────── Channels ─────────────────────────────

create function public.save_channel(p_id uuid, p_name text, p_topic text, p_kind text, p_category text,
  p_private boolean, p_locked boolean, p_slow_mode int, p_members uuid[] default '{}') returns public.channels
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := app.require('channels.manage'); c public.channels;
  v_slug text := btrim(regexp_replace(lower(translate(app.clean(p_name), 'áéíóöőúüűÁÉÍÓÖŐÚÜŰ', 'aeiooouuuaeiooouuu')), '[^a-z0-9]+', '-', 'g'), '-');
  v_category text := left(app.squash_title(p_category), 32); v_new boolean := p_id is null;
begin
  v_slug := rtrim(left(v_slug, 40), '-');
  if v_slug = '' then perform app.fail('Channel names need at least one letter or number.'); end if;
  if exists (select 1 from public.channels where slug = v_slug and id is distinct from p_id) then perform app.fail('A channel with that name already exists.'); end if;
  if p_slow_mode is null or p_slow_mode not between 0 and 21600 then perform app.fail('Slow mode can be at most 6 hours.'); end if;
  if v_category = '' then v_category := 'Community'; end if;
  if v_new then
    if p_kind is null or p_kind not in ('chat','forum') then perform app.fail('Unknown channel type.'); end if;
    if (select count(*) from public.channels) >= 200 then perform app.fail('You have reached the limit of 200 channels.'); end if;
    insert into public.channels (slug, name, topic, kind, category, is_private, is_locked, slow_mode_seconds, position, created_by)
    values (v_slug, v_slug, left(app.clean(p_topic), 200), p_kind, v_category, coalesce(p_private, false), coalesce(p_locked, false), p_slow_mode,
      (select coalesce(max(position), 0) + 1 from public.channels), v_uid) returning * into c;
    if c.is_private then insert into public.channel_members (channel_id, user_id, added_by) values (c.id, v_uid, v_uid); end if;
  else
    update public.channels set slug = v_slug, name = v_slug, topic = left(app.clean(p_topic), 200), category = v_category,
      is_private = coalesce(p_private, false), is_locked = coalesce(p_locked, false), slow_mode_seconds = p_slow_mode
    where id = p_id returning * into c;
    if c.id is null then perform app.fail('That channel no longer exists.'); end if;
  end if;
  if c.is_private then
    delete from public.channel_members where channel_id = c.id and user_id <> all(coalesce(p_members, '{}')) and user_id <> v_uid;
    insert into public.channel_members (channel_id, user_id, added_by)
      select c.id, id, v_uid from public.profiles where id = any(coalesce(p_members, '{}')) on conflict do nothing;
  else
    delete from public.channel_members where channel_id = c.id;
  end if;
  perform app.log(v_uid, case when v_new then 'channel.create' else 'channel.update' end, null, c.id,
    jsonb_build_object('name', c.name, 'private', c.is_private, 'locked', c.is_locked, 'slow_mode', c.slow_mode_seconds));
  perform app.emit('lobby', 'refresh', '{}');
  return c;
end $$;

create function public.delete_channel(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := app.require('channels.manage'); v_name text;
begin
  if (select count(*) from public.channels) <= 1 then perform app.fail('Keep at least one channel.'); end if;
  delete from public.channels where id = p_id returning name into v_name;
  if v_name is null then perform app.fail('That channel no longer exists.'); end if;
  perform app.log(v_uid, 'channel.delete', null, null, jsonb_build_object('name', v_name));
  perform app.emit('lobby', 'refresh', '{}');
end $$;

create function public.reorder_channels(p_ids uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require('channels.manage');
  update public.channels c set position = o.n from unnest(p_ids) with ordinality o(id, n) where c.id = o.id;
  perform app.emit('lobby', 'refresh', '{}');
end $$;

-- For moderators who may lock and slow a channel but not otherwise edit it.
create function public.moderate_channel(p_id uuid, p_locked boolean, p_slow_mode int) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := app.require('channels.moderate');
begin
  if not app.can_view(v_uid, p_id) then perform app.fail('You do not have access to that channel.', '42501'); end if;
  if p_locked is null or p_slow_mode is null or p_slow_mode not between 0 and 21600 then perform app.fail('Slow mode can be at most 6 hours.'); end if;
  update public.channels set is_locked = p_locked, slow_mode_seconds = p_slow_mode where id = p_id;
  perform app.log(v_uid, 'channel.moderate', null, p_id, jsonb_build_object('locked', p_locked, 'slow_mode', p_slow_mode));
  perform app.emit('lobby', 'refresh', '{}');
end $$;

-- ───────────────────────────── Roles ─────────────────────────────

create function public.assign_role(p_user uuid, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := app.require('roles.manage'); v_role public.roles; v_old text;
begin
  -- Serialises role changes, so two of them cannot race past the rank checks.
  perform pg_advisory_xact_lock(424202);
  perform app.require('roles.manage');
  perform app.require_outranks(v_uid, p_user);
  select * into v_role from public.roles where id = p_role;
  if v_role.id is null then perform app.fail('That role no longer exists.'); end if;
  if v_role.rank >= app.rank_of(v_uid) then perform app.fail('You can only give roles below your own.', '42501'); end if;
  select role_id into v_old from public.profiles where id = p_user;
  if v_old = p_role then return; end if;
  update public.profiles set role_id = p_role where id = p_user;
  perform app.log(v_uid, 'role.assign', p_user, null, jsonb_build_object('from', v_old, 'to', p_role));
  perform app.notify(p_user, 'role', v_uid, 'Your role is now ' || v_role.name);
  perform app.emit('lobby', 'profile', jsonb_build_object('id', p_user));
  perform app.emit_user(p_user, 'refresh');
end $$;

create function public.save_role(p_id text, p_name text, p_color text, p_rank int, p_permissions text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := app.require('roles.manage'); v_my int; v_role public.roles; v_id text := p_id; v_name text := app.squash_title(p_name); v_key text;
begin
  perform pg_advisory_xact_lock(424202);
  perform app.require('roles.manage');
  v_my := app.rank_of(v_uid);
  if p_id = 'owner' then perform app.fail('The owner role always has every permission.', '42501'); end if;
  if char_length(v_name) not between 2 and 32 then perform app.fail('Role names use 2 to 32 characters.'); end if;
  if p_color is null or p_color !~ '^#[0-9a-fA-F]{6}$' then perform app.fail('Pick a valid color.'); end if;
  if p_id is not null then
    select * into v_role from public.roles where id = p_id;
    if v_role.id is null then perform app.fail('That role no longer exists.'); end if;
    if v_role.rank >= v_my then perform app.fail('You can only edit roles below your own.', '42501'); end if;
  end if;
  if v_role.is_system is not true then
    if p_rank is null or p_rank not between 11 and 99 or p_rank >= v_my then perform app.fail('Choose a level above User and below your own role.', '42501'); end if;
    if exists (select 1 from public.roles where rank = p_rank and id is distinct from p_id) then perform app.fail('Another role already has that level.'); end if;
  end if;
  -- Only permissions the caller holds can be granted or taken away.
  for v_key in
    select key from public.permissions k
    where (k.key = any(coalesce(p_permissions, '{}'))) <> exists (select 1 from public.role_permissions rp where rp.role_id = p_id and rp.permission_key = k.key)
  loop
    if not app.has_perm(v_uid, v_key) then perform app.fail('You can only change permissions you have yourself.', '42501'); end if;
  end loop;
  if p_id is null then
    if (select count(*) from public.roles) >= 25 then perform app.fail('You have reached the limit of 25 roles.'); end if;
    v_id := 'r' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12);
    insert into public.roles (id, name, color, rank) values (v_id, v_name, lower(p_color), p_rank);
  else
    update public.roles set name = v_name, color = lower(p_color), rank = case when is_system then rank else p_rank end where id = p_id;
  end if;
  delete from public.role_permissions where role_id = v_id and permission_key <> all(coalesce(p_permissions, '{}'));
  insert into public.role_permissions (role_id, permission_key)
    select v_id, key from public.permissions where key = any(coalesce(p_permissions, '{}')) on conflict do nothing;
  perform app.log(v_uid, case when p_id is null then 'role.create' else 'role.update' end, null, null, jsonb_build_object('name', v_name, 'permissions', p_permissions));
  perform app.emit('lobby', 'refresh', '{}');
end $$;

create function public.delete_role(p_id text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := app.require('roles.manage'); v_role public.roles;
begin
  perform pg_advisory_xact_lock(424202);
  select * into v_role from public.roles where id = p_id;
  if v_role.id is null then perform app.fail('That role no longer exists.'); end if;
  if v_role.is_system then perform app.fail('Built-in roles cannot be deleted.', '42501'); end if;
  if v_role.rank >= app.rank_of(v_uid) then perform app.fail('You can only delete roles below your own.', '42501'); end if;
  update public.profiles set role_id = 'user' where role_id = p_id;
  delete from public.roles where id = p_id;
  perform app.log(v_uid, 'role.delete', null, null, jsonb_build_object('name', v_role.name));
  perform app.emit('lobby', 'refresh', '{}');
end $$;

create function public.transfer_ownership(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := app.require();
begin
  perform pg_advisory_xact_lock(424202);
  if (select role_id from public.profiles where id = v_uid) <> 'owner' then perform app.fail('Only the owner can do that.', '42501'); end if;
  perform app.require_outranks(v_uid, p_user);
  if app.is_banned(p_user) then perform app.fail('That member is banned.'); end if;
  update public.profiles set role_id = 'administrator' where id = v_uid;
  update public.profiles set role_id = 'owner' where id = p_user;
  perform app.log(v_uid, 'role.transfer_ownership', p_user);
  perform app.notify(p_user, 'role', v_uid, 'You are now the owner of this community');
  perform app.emit('lobby', 'profile', jsonb_build_object('id', v_uid));
  perform app.emit('lobby', 'profile', jsonb_build_object('id', p_user));
  perform app.emit_user(v_uid, 'refresh');
  perform app.emit_user(p_user, 'refresh');
end $$;

-- ───────────────────────────── Dashboard ─────────────────────────────

create function public.admin_stats() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require('admin.access');
  return jsonb_build_object(
    'users', (select count(*) from public.profiles),
    'users_week', (select count(*) from public.profiles where created_at > now() - interval '7 days'),
    'messages', (select count(*) from public.messages where deleted_at is null),
    'messages_day', (select count(*) from public.messages where created_at > now() - interval '24 hours' and deleted_at is null),
    'active_day', (select count(*) from public.user_activity where last_seen_at > now() - interval '24 hours'),
    'online', (select count(*) from public.user_activity where is_online and last_seen_at > now() - interval '100 seconds'),
    'open_reports', (select count(*) from public.reports where status = 'open'),
    'active_bans', (select count(*) from public.user_bans where lifted_at is null and (expires_at is null or expires_at > now())),
    'daily', (
      select jsonb_agg(jsonb_build_object('day', d::date,
        'messages', (select count(*) from public.messages m where m.created_at >= d and m.created_at < d + interval '1 day' and m.deleted_at is null),
        'signups', (select count(*) from public.profiles p where p.created_at >= d and p.created_at < d + interval '1 day')) order by d)
      from generate_series(date_trunc('day', now()) - interval '29 days', date_trunc('day', now()), interval '1 day') d),
    'top_channels', (
      select coalesce(jsonb_agg(x), '[]') from (
        select c.name, count(m.id) as messages from public.channels c
        join public.messages m on m.channel_id = c.id and m.created_at > now() - interval '30 days' and m.deleted_at is null
        where not c.is_private or c.id in (select app.my_channel_ids())
        group by c.id order by 2 desc limit 6) x)
  );
end $$;

create function public.admin_users(p_search text default '', p_role text default null, p_state text default null, p_offset int default 0) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare q text := '%' || replace(replace(replace(btrim(coalesce(p_search, '')), '\', '\\'), '%', '\%'), '_', '\_') || '%';
begin
  perform app.require('users.manage');
  return (
    with f as (
      select p.*, a.last_seen_at, r.rank,
        (select jsonb_build_object('reason', b.reason, 'expires_at', b.expires_at) from public.user_bans b
          where b.user_id = p.id and b.lifted_at is null and (b.expires_at is null or b.expires_at > now())) as ban,
        (select t.until from public.user_timeouts t where t.user_id = p.id and t.until > now()) as timeout_until
      from public.profiles p join public.roles r on r.id = p.role_id left join public.user_activity a on a.user_id = p.id
      where (p.username || ' ' || p.display_name) ilike q and (p_role is null or p.role_id = p_role)
    ), g as (
      select * from f where p_state is null or (p_state = 'banned' and ban is not null) or (p_state = 'timeout' and timeout_until is not null)
    )
    select jsonb_build_object('total', (select count(*) from g), 'users', coalesce((
      select jsonb_agg(to_jsonb(x) || jsonb_build_object('messages', (select count(*) from public.messages m where m.author_id = x.id and m.deleted_at is null)))
      from (select * from g order by rank desc, created_at offset greatest(p_offset, 0) limit 25) x), '[]'))
  );
end $$;

create function public.get_platform_settings() returns public.platform_settings
language plpgsql stable security definer set search_path = '' as $$
declare s public.platform_settings;
begin
  if not (app.i_can('settings.moderation') or app.i_can('settings.platform')) then perform app.fail('You do not have permission to do that.', '42501'); end if;
  select * into s from public.platform_settings;
  return s;
end $$;

create function public.update_platform_settings(p_changes jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := app.require(); s public.platform_settings; v_key text;
  c_platform constant text[] := array['name','announcement','registration_open'];
  c_moderation constant text[] := array['max_message_length','cooldown_ms','rate_limit_count','rate_limit_seconds','duplicate_seconds',
    'max_links','max_mentions','new_account_minutes','auto_timeout_strikes','auto_timeout_minutes','blocked_words'];
begin
  for v_key in select jsonb_object_keys(p_changes) loop
    if v_key = any(c_platform) then perform app.require('settings.platform');
    elsif v_key = any(c_moderation) then perform app.require('settings.moderation');
    else perform app.fail('Unknown setting.'); end if;
  end loop;
  select * into s from public.platform_settings for update;
  s := jsonb_populate_record(s, p_changes);
  s.name := app.squash_title(s.name);
  s.announcement := app.squash_title(s.announcement);
  s.blocked_words := (select coalesce(array_agg(distinct w), '{}') from (select left(lower(btrim(x)), 60) w from unnest(s.blocked_words) x) y where w <> '');
  begin
    update public.platform_settings set name = s.name, announcement = s.announcement, registration_open = s.registration_open,
      max_message_length = s.max_message_length, cooldown_ms = s.cooldown_ms, rate_limit_count = s.rate_limit_count,
      rate_limit_seconds = s.rate_limit_seconds, duplicate_seconds = s.duplicate_seconds, max_links = s.max_links,
      max_mentions = s.max_mentions, new_account_minutes = s.new_account_minutes, auto_timeout_strikes = s.auto_timeout_strikes,
      auto_timeout_minutes = s.auto_timeout_minutes, blocked_words = s.blocked_words;
  exception when check_violation or not_null_violation then
    perform app.fail('One of the values is outside the allowed range.');
  end;
  perform app.log(v_uid, 'settings.update', null, null, p_changes);
  perform app.emit('lobby', 'refresh', '{}');
end $$;
