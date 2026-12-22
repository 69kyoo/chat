export type Presence = 'online' | 'away' | 'dnd' | 'invisible'
export type Profile = { id: string; username: string; display_name: string; bio: string; avatar_path: string | null; banner_path: string | null; accent: string; role_id: string; status: string; created_at: string }
export type Role = { id: string; name: string; rank: number; color: string; is_system: boolean }
export type Settings = { presence: Presence; show_last_seen: boolean; show_activity: boolean; notify_mentions: boolean; notify_replies: boolean }
export type Channel = {
  id: string; slug: string; name: string; topic: string; kind: 'chat' | 'forum'; category: string; is_private: boolean; is_locked: boolean
  slow_mode_seconds: number; position: number; last_read_at: string; unread: number; mentions: number
}
export type Message = {
  id: string; channel_id: string; thread_id: string | null; author_id: string | null; content: string; reply_to: string | null; mentions: string[]; mentions_everyone: boolean
  pinned_at: string | null; pinned_by: string | null; edited_at: string | null; deleted_at: string | null; created_at: string
  /** Client only. */ state?: 'sending' | 'failed'; error?: string; fresh?: boolean
}
export type Reaction = { message_id: string; user_id: string; emoji: string; created_at: string }
export type Thread = { id: string; channel_id: string; author_id: string | null; title: string; excerpt: string; reply_count: number; is_locked: boolean; is_pinned: boolean; deleted_at: string | null; created_at: string; last_activity_at: string }
export type Notification = { id: string; kind: 'mention' | 'reply' | 'role' | 'moderation' | 'report'; actor_id: string | null; channel_id: string | null; thread_id: string | null; message_id: string | null; body: string; read_at: string | null; created_at: string }
export type Report = { id: string; reporter_id: string | null; target_user_id: string | null; message_id: string | null; channel_id: string | null; message_snapshot: string | null; reason: string; details: string; status: 'open' | 'resolved' | 'dismissed'; resolution_note: string; handled_by: string | null; handled_at: string | null; created_at: string }
export type LogEntry = { id: number; actor_id: string | null; action: string; target_user_id: string | null; channel_id: string | null; details: Record<string, unknown>; created_at: string }
export type Permission = { key: string; label: string; description: string; category: string; position: number }
export type Ban = { reason: string; expires_at: string | null }
export type Bootstrap = {
  ban: Ban | null; me: Profile; settings: Settings; timeout: { until: string; reason: string } | null; permissions: string[]; roles: Role[]
  platform: { name: string; announcement: string; max_message_length: number }; channels: Channel[]; unread_notifications: number; open_reports: number
}
export type SendResult = { ok: true; message: Message } | { ok: false; code: string; message: string; retry_after?: number }
export type ProfileDetails = {
  profile: Profile; presence: Presence | 'offline'; last_seen_at: string | null; banned: boolean; timeout_until: string | null
  activity: { messages: number; threads: number; reactions: number; days: { day: string; count: number }[] } | null
}
export type AdminUser = Profile & { last_seen_at: string | null; rank: number; ban: Ban | null; timeout_until: string | null; messages: number }
export type PlatformSettings = {
  name: string; announcement: string; registration_open: boolean; max_message_length: number; cooldown_ms: number; rate_limit_count: number; rate_limit_seconds: number
  duplicate_seconds: number; max_links: number; max_mentions: number; new_account_minutes: number; auto_timeout_strikes: number; auto_timeout_minutes: number; blocked_words: string[]
}
