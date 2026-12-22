-- CHAT, migration 5 of 5: row level security, grants, realtime and storage.

-- ───────────────────────── Row level security ─────────────────────────

do $$
declare t text;
begin
  foreach t in array array['roles','permissions','role_permissions','profiles','user_settings','user_activity','channels','channel_members',
    'threads','messages','message_reactions','channel_reads','reports','moderation_logs','user_bans','user_timeouts','notifications','platform_settings'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
  -- Reading only, and only these tables. RLS narrows it further.
  foreach t in array array['roles','permissions','role_permissions','profiles','channels','channel_members','threads','messages',
    'message_reactions','reports','moderation_logs','user_bans','notifications'] loop
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;
alter table app.strikes enable row level security;
alter table app.action_log enable row level security;

create policy "members read roles" on public.roles for select to authenticated using (true);
create policy "members read permissions" on public.permissions for select to authenticated using (true);
create policy "members read role permissions" on public.role_permissions for select to authenticated using (true);
create policy "members read profiles" on public.profiles for select to authenticated
  using (id = (select auth.uid()) or not (select app.i_am_banned()));
create policy "read visible channels" on public.channels for select to authenticated using (id in (select app.my_channel_ids()));
create policy "read members of visible channels" on public.channel_members for select to authenticated using (channel_id in (select app.my_channel_ids()));
create policy "read visible threads" on public.threads for select to authenticated using (channel_id in (select app.my_channel_ids()));
create policy "read visible messages" on public.messages for select to authenticated using (channel_id in (select app.my_channel_ids()));
create policy "read visible reactions" on public.message_reactions for select to authenticated
  using (exists (select 1 from public.messages m where m.id = message_id));
create policy "moderators read reports" on public.reports for select to authenticated using ((select app.i_can('reports.manage')));
create policy "moderators read log" on public.moderation_logs for select to authenticated using ((select app.i_can('logs.view')));
create policy "read bans" on public.user_bans for select to authenticated using ((select app.i_can('users.ban')));
create policy "read own notifications" on public.notifications for select to authenticated using (user_id = (select auth.uid()));

-- ───────────────────────── Function permissions ─────────────────────────

do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'app' loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = any(array['public_info','username_available','bootstrap','update_profile','update_my_settings','get_profile',
      'heartbeat','go_offline','send_message','create_thread','edit_message','delete_message','toggle_reaction','set_pinned','moderate_thread',
      'set_typing','mark_read','mark_notifications_read','search_messages','create_report','timeout_user','remove_timeout','ban_user','unban_user',
      'reset_profile','handle_report','save_channel','delete_channel','reorder_channels','moderate_channel','assign_role','save_role','delete_role',
      'transfer_ownership','admin_stats','admin_users','get_platform_settings','update_platform_settings']) loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
grant execute on function public.public_info(), public.username_available(text) to anon;
-- Used inside policies. All three only ever answer about the caller.
grant execute on function app.my_channel_ids(), app.i_can(text), app.i_am_banned() to authenticated;

-- ───────────────────────────── Realtime ─────────────────────────────

alter publication supabase_realtime add table public.messages, public.message_reactions, public.threads, public.notifications;

-- Private topics: listen only. There is no INSERT policy, so clients can never broadcast.
create policy "listen to allowed topics" on realtime.messages for select to authenticated using (
  extension = 'broadcast' and (
    ((select realtime.topic()) = 'lobby' and not (select app.i_am_banned()))
    or (select realtime.topic()) = 'user:' || (select auth.uid())::text
    or (select realtime.topic()) in (select 'typing:' || id::text from app.my_channel_ids() id)
  )
);

-- ───────────────────────────── Storage ─────────────────────────────

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('avatars', 'avatars', true, 1048576, array['image/webp','image/png','image/jpeg']),
  ('banners', 'banners', true, 3145728, array['image/webp','image/png','image/jpeg'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- Old pictures are deleted when replaced; the cap stops anyone from filling the free storage.
create function app.may_upload() returns boolean
language sql stable security definer set search_path = '' as $$
  select app.i_can('profile.customize') and (
    select count(*) from storage.objects
    where bucket_id in ('avatars','banners') and (storage.foldername(name))[1] = auth.uid()::text) < 12;
$$;
revoke all on function app.may_upload() from public, anon;
grant execute on function app.may_upload() to authenticated;

create policy "read own pictures" on storage.objects for select to authenticated
  using (bucket_id in ('avatars','banners') and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "upload own pictures" on storage.objects for insert to authenticated
  with check (bucket_id in ('avatars','banners') and (storage.foldername(name))[1] = (select auth.uid())::text
    and name ~ '^[0-9a-f-]{36}/[A-Za-z0-9_-]{1,64}\.(webp|png|jpg)$' and (select app.may_upload()));
create policy "delete own pictures" on storage.objects for delete to authenticated
  using (bucket_id in ('avatars','banners') and (storage.foldername(name))[1] = (select auth.uid())::text);
