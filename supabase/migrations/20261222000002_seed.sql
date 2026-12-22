-- CHAT, migration 2 of 5: built-in roles, permissions, settings and first channels.

insert into public.roles (id, name, rank, color, is_system) values
  ('user',          'User',          10,  '#8fa6ad', true),
  ('moderator',     'Moderator',     50,  '#4cc9b4', true),
  ('administrator', 'Administrator', 80,  '#ff8f7d', true),
  ('owner',         'Owner',         100, '#ffc061', true);

insert into public.permissions (key, label, description, category, position) values
  ('messages.send',          'Send messages',         'Write in channels they can see',                        'Members', 1),
  ('messages.edit_own',      'Edit own messages',     'Change their own messages after sending',               'Members', 2),
  ('messages.delete_own',    'Delete own messages',   'Remove their own messages',                             'Members', 3),
  ('messages.react',         'React to messages',     'Add emoji reactions',                                   'Members', 4),
  ('threads.create',         'Start threads',         'Open new threads in forum channels',                    'Members', 5),
  ('profile.customize',      'Customize profile',     'Change name, bio, colors and pictures',                 'Members', 6),
  ('reports.create',         'Report content',        'Send reports to the moderators',                        'Members', 7),
  ('messages.delete_any',    'Delete any message',    'Remove messages and threads written by others',         'Moderation', 10),
  ('messages.pin',           'Pin messages',          'Pin messages and threads for everyone',                 'Moderation', 11),
  ('messages.everyone',      'Mention everyone',      'Notify a whole channel with @everyone',                 'Moderation', 12),
  ('messages.bypass_limits', 'Skip spam limits',      'Not affected by cooldowns, slow mode or spam checks',   'Moderation', 13),
  ('channels.moderate',      'Moderate channels',     'Lock channels and threads, set slow mode',              'Moderation', 14),
  ('users.timeout',          'Time out members',      'Stop a member from writing for a while',                'Moderation', 15),
  ('reports.manage',         'Handle reports',        'Read and close reports',                                'Moderation', 16),
  ('logs.view',              'View moderation log',   'See what moderators did and when',                      'Moderation', 17),
  ('admin.access',           'Open the dashboard',    'See community statistics',                              'Administration', 20),
  ('users.manage',           'Manage members',        'Browse all members and reset their profiles',           'Administration', 21),
  ('users.ban',              'Ban members',           'Remove members from the community and let them back',   'Administration', 22),
  ('channels.manage',        'Manage channels',       'Create, edit and delete channels, including private ones', 'Administration', 23),
  ('roles.manage',           'Manage roles',          'Assign roles below their own and edit what they can do', 'Administration', 24),
  ('settings.moderation',    'Configure moderation',  'Change spam limits and blocked words',                  'Administration', 25),
  ('settings.platform',      'Configure platform',    'Change the name, announcement and registration',        'Ownership', 30);

insert into public.role_permissions (role_id, permission_key)
  select 'user', key from public.permissions where category = 'Members';
insert into public.role_permissions (role_id, permission_key)
  select 'moderator', key from public.permissions where category in ('Members','Moderation');
insert into public.role_permissions (role_id, permission_key)
  select 'administrator', key from public.permissions where category in ('Members','Moderation','Administration');
insert into public.role_permissions (role_id, permission_key)
  select 'owner', key from public.permissions;

insert into public.platform_settings (id) values (true);

insert into public.channels (slug, name, topic, kind, category, position, is_locked) values
  ('announcements', 'announcements', 'News from the team',                       'chat',  'Welcome',   0, true),
  ('general',       'general',       'Talk about anything',                      'chat',  'Community', 1, false),
  ('introductions', 'introductions', 'New here? Say hello',                      'chat',  'Community', 2, false),
  ('ideas',         'ideas',         'Longer discussions, one thread per topic', 'forum', 'Community', 3, false);
