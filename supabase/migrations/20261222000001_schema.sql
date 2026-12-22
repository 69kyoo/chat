-- CHAT, migration 1 of 5: tables, constraints and indexes.
-- Run against a NEW Supabase project; it creates its own public.profiles table.

create extension if not exists pg_trgm with schema extensions;

-- Internal helpers live here. The API never exposes this schema.
create schema if not exists app;
revoke all on schema app from public;
grant usage on schema app to authenticated;

-- ───────────────────────── Roles and permissions ─────────────────────────

create table public.roles (
  id          text primary key check (id ~ '^[a-z][a-z0-9_-]{1,31}$'),
  name        text not null check (char_length(name) between 2 and 32),
  rank        int  not null unique check (rank between 1 and 100),
  color       text not null check (color ~ '^#[0-9a-fA-F]{6}$'),
  is_system   boolean not null default false,
  created_at  timestamptz not null default now()
);

create table public.permissions (
  key         text primary key,
  label       text not null,
  description text not null,
  category    text not null,
  position    int  not null default 0
);

create table public.role_permissions (
  role_id        text not null references public.roles(id) on delete cascade,
  permission_key text not null references public.permissions(key) on delete cascade,
  primary key (role_id, permission_key)
);
create index role_permissions_key_idx on public.role_permissions (permission_key);

-- ───────────────────────────── People ─────────────────────────────

create table public.profiles (
  id           uuid primary key references auth.users(id) on delete cascade,
  username     text not null check (username ~ '^[a-z0-9_]{3,20}$'),
  display_name text not null check (char_length(display_name) between 1 and 32),
  bio          text not null default '' check (char_length(bio) <= 300),
  avatar_path  text check (char_length(avatar_path) <= 200),
  banner_path  text check (char_length(banner_path) <= 200),
  accent       text not null default '#ffc061' check (accent ~ '^#[0-9a-f]{6}$'),
  role_id      text not null default 'user' references public.roles(id),
  created_at   timestamptz not null default now()
);
create unique index profiles_username_key on public.profiles (username);
create index profiles_role_idx on public.profiles (role_id);
create index profiles_search_idx on public.profiles
  using gin ((username || ' ' || display_name) extensions.gin_trgm_ops);

-- Readable only by the person it belongs to. Everyone else goes through get_profile().
create table public.user_settings (
  user_id          uuid primary key references public.profiles(id) on delete cascade,
  presence         text not null default 'online' check (presence in ('online','away','dnd','invisible')),
  show_last_seen   boolean not null default true,
  show_activity    boolean not null default true,
  notify_mentions  boolean not null default true,
  notify_replies   boolean not null default true
);

-- No client access at all: last seen is private unless the person shares it.
create table public.user_activity (
  user_id      uuid primary key references public.profiles(id) on delete cascade,
  last_seen_at timestamptz not null default now(),
  is_online    boolean not null default false
);
create index user_activity_seen_idx on public.user_activity (last_seen_at desc);

-- ──────────────────────── Channels and messages ────────────────────────

create table public.channels (
  id                uuid primary key default gen_random_uuid(),
  slug              text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
  name              text not null check (char_length(name) between 1 and 40),
  topic             text not null default '' check (char_length(topic) <= 200),
  kind              text not null default 'chat' check (kind in ('chat','forum')),
  category          text not null default 'Community' check (char_length(category) between 1 and 32),
  is_private        boolean not null default false,
  is_locked         boolean not null default false,
  slow_mode_seconds int not null default 0 check (slow_mode_seconds between 0 and 21600),
  position          int not null default 0,
  created_by        uuid references public.profiles(id) on delete set null,
  created_at        timestamptz not null default now()
);
create index channels_position_idx on public.channels (position, created_at);
create index channels_created_by_idx on public.channels (created_by);

create table public.channel_members (
  channel_id uuid not null references public.channels(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  added_by   uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (channel_id, user_id)
);
create index channel_members_user_idx on public.channel_members (user_id);
create index channel_members_added_by_idx on public.channel_members (added_by);

create table public.threads (
  id               uuid primary key,
  channel_id       uuid not null references public.channels(id) on delete cascade,
  author_id        uuid references public.profiles(id) on delete set null,
  title            text not null check (char_length(title) between 3 and 120),
  excerpt          text not null default '',
  reply_count      int not null default 0,
  is_locked        boolean not null default false,
  is_pinned        boolean not null default false,
  deleted_at       timestamptz,
  created_at       timestamptz not null default now(),
  last_activity_at timestamptz not null default now()
);
create index threads_list_idx on public.threads (channel_id, is_pinned desc, last_activity_at desc) where deleted_at is null;
create index threads_author_idx on public.threads (author_id, created_at desc);

create table public.messages (
  id         uuid primary key,
  channel_id uuid not null references public.channels(id) on delete cascade,
  thread_id  uuid references public.threads(id) on delete cascade,
  author_id  uuid references public.profiles(id) on delete set null,
  content    text not null check (char_length(content) <= 8000),
  reply_to   uuid references public.messages(id) on delete set null,
  mentions   uuid[] not null default '{}',
  mentions_everyone boolean not null default false,
  pinned_at  timestamptz,
  pinned_by  uuid references public.profiles(id) on delete set null,
  edited_at  timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default clock_timestamp()
);
create index messages_channel_idx on public.messages (channel_id, created_at desc) where thread_id is null;
create index messages_thread_idx  on public.messages (thread_id, created_at desc) where thread_id is not null;
create index messages_unread_idx  on public.messages (channel_id, created_at desc);
create index messages_author_idx  on public.messages (author_id, created_at desc);
create index messages_created_idx on public.messages (created_at desc);
create index messages_pinned_idx  on public.messages (channel_id, pinned_at desc) where pinned_at is not null;
create index messages_reply_idx   on public.messages (reply_to) where reply_to is not null;
create index messages_pinned_by_idx on public.messages (pinned_by) where pinned_by is not null;
create index messages_search_idx  on public.messages using gin (content extensions.gin_trgm_ops);

create table public.message_reactions (
  message_id uuid not null references public.messages(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  emoji      text not null check (char_length(emoji) between 1 and 16),
  created_at timestamptz not null default clock_timestamp(),
  primary key (message_id, user_id, emoji)
);
create index message_reactions_user_idx on public.message_reactions (user_id, created_at desc);

create table public.channel_reads (
  user_id      uuid not null references public.profiles(id) on delete cascade,
  channel_id   uuid not null references public.channels(id) on delete cascade,
  last_read_at timestamptz not null default now(),
  primary key (user_id, channel_id)
);
create index channel_reads_channel_idx on public.channel_reads (channel_id);

-- ───────────────────────────── Moderation ─────────────────────────────

create table public.reports (
  id               uuid primary key default gen_random_uuid(),
  reporter_id      uuid references public.profiles(id) on delete set null,
  target_user_id   uuid references public.profiles(id) on delete set null,
  message_id       uuid references public.messages(id) on delete set null,
  channel_id       uuid references public.channels(id) on delete set null,
  message_snapshot text,
  reason           text not null check (reason in ('spam','harassment','hate','nsfw','impersonation','other')),
  details          text not null default '' check (char_length(details) <= 500),
  status           text not null default 'open' check (status in ('open','resolved','dismissed')),
  resolution_note  text not null default '' check (char_length(resolution_note) <= 500),
  handled_by       uuid references public.profiles(id) on delete set null,
  handled_at       timestamptz,
  created_at       timestamptz not null default now()
);
create index reports_status_idx on public.reports (status, created_at desc);
create index reports_reporter_idx on public.reports (reporter_id, created_at desc);
create index reports_target_idx on public.reports (target_user_id);
create index reports_message_idx on public.reports (message_id);
create index reports_channel_idx on public.reports (channel_id);
create index reports_handled_by_idx on public.reports (handled_by);

create table public.moderation_logs (
  id             bigint generated always as identity primary key,
  actor_id       uuid references public.profiles(id) on delete set null,
  action         text not null,
  target_user_id uuid references public.profiles(id) on delete set null,
  channel_id     uuid references public.channels(id) on delete set null,
  details        jsonb not null default '{}',
  created_at     timestamptz not null default now()
);
create index moderation_logs_created_idx on public.moderation_logs (created_at desc);
create index moderation_logs_actor_idx on public.moderation_logs (actor_id);
create index moderation_logs_target_idx on public.moderation_logs (target_user_id);
create index moderation_logs_channel_idx on public.moderation_logs (channel_id);

create table public.user_bans (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade,
  reason     text not null check (char_length(reason) between 1 and 300),
  banned_by  uuid references public.profiles(id) on delete set null,
  expires_at timestamptz,
  lifted_at  timestamptz,
  lifted_by  uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index user_bans_one_active on public.user_bans (user_id) where lifted_at is null;
create index user_bans_banned_by_idx on public.user_bans (banned_by);
create index user_bans_lifted_by_idx on public.user_bans (lifted_by);

create table public.user_timeouts (
  user_id    uuid primary key references public.profiles(id) on delete cascade,
  reason     text not null default '' check (char_length(reason) <= 300),
  issued_by  uuid references public.profiles(id) on delete set null,
  until      timestamptz not null,
  created_at timestamptz not null default now()
);
create index user_timeouts_issued_by_idx on public.user_timeouts (issued_by);

create table public.notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade,
  kind       text not null check (kind in ('mention','reply','role','moderation','report')),
  actor_id   uuid references public.profiles(id) on delete set null,
  channel_id uuid references public.channels(id) on delete cascade,
  thread_id  uuid references public.threads(id) on delete cascade,
  message_id uuid references public.messages(id) on delete cascade,
  body       text not null default '',
  read_at    timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);
create index notifications_unread_idx on public.notifications (user_id) where read_at is null;
create index notifications_actor_idx on public.notifications (actor_id);
create index notifications_channel_idx on public.notifications (channel_id);
create index notifications_thread_idx on public.notifications (thread_id);
create index notifications_message_idx on public.notifications (message_id);

create table public.platform_settings (
  id                    boolean primary key default true check (id),
  name                  text not null default 'CHAT' check (char_length(name) between 1 and 32),
  announcement          text not null default '' check (char_length(announcement) <= 200),
  registration_open     boolean not null default true,
  max_message_length    int not null default 2000 check (max_message_length between 100 and 8000),
  cooldown_ms           int not null default 600 check (cooldown_ms between 0 and 60000),
  rate_limit_count      int not null default 8 check (rate_limit_count between 1 and 100),
  rate_limit_seconds    int not null default 10 check (rate_limit_seconds between 1 and 600),
  duplicate_seconds     int not null default 45 check (duplicate_seconds between 0 and 3600),
  max_links             int not null default 4 check (max_links between 0 and 50),
  max_mentions          int not null default 6 check (max_mentions between 0 and 50),
  new_account_minutes   int not null default 10 check (new_account_minutes between 0 and 10080),
  auto_timeout_strikes  int not null default 5 check (auto_timeout_strikes between 0 and 50),
  auto_timeout_minutes  int not null default 5 check (auto_timeout_minutes between 1 and 1440),
  blocked_words         text[] not null default '{}' check (cardinality(blocked_words) <= 500)
);

-- Refused messages. Enough of them in a short time triggers an automatic timeout.
create table app.strikes (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  code       text not null,
  created_at timestamptz not null default clock_timestamp()
);
create index strikes_user_idx on app.strikes (user_id, created_at desc);

-- General limiter for everything that is not a message (reactions, reports, search…).
create table app.action_log (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  action     text not null,
  created_at timestamptz not null default clock_timestamp()
);
create index action_log_idx on app.action_log (user_id, action, created_at desc);
