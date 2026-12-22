# CHAT

A real-time chat and community forum. React, TypeScript, Vite, Tailwind and Motion on the front, Supabase (free plan) behind it, hosted on GitHub Pages.

- **Chat:** live messages, public and private channels, threads, replies, mentions, reactions, pins, search, typing, presence, unread marks, notifications
- **People:** profiles with picture, banner, bio and a personal color that lights the interface, badges, activity, privacy settings
- **Safety:** four built-in roles plus your own, 22 permissions, reports, timeouts, bans, spam protection, moderation log
- **Dashboard:** statistics, members, roles, channels, reports, bans, log, configuration

## Put it online

You do this once. It takes no paid plan.

### 1. Create the database

1. On [supabase.com](https://supabase.com) create a **new project**. Do not reuse one that belongs to another app; the tables would collide.
2. Open **SQL Editor**. For each file in [`supabase/migrations`](supabase/migrations), in order from `…0001` to `…0005`: paste the whole file, press **Run**, and wait for “Success”.
3. Under **Authentication → URL Configuration** set
   - Site URL: `https://txt.richardatkari.hu`
   - Redirect URLs: `https://txt.richardatkari.hu/**`

4. Choose how email works. **Until you do this, only you can register:** Supabase's built-in email only reaches members of your own Supabase team, about two messages per hour.
   - *Quickest:* under **Authentication → Sign In / Providers → Email**, turn off **Confirm email**. Anyone can register at once, but forgotten passwords cannot be reset by email yet.
   - *Best for a real community:* connect an email sender under **Authentication → Emails → SMTP Settings**. This works on the free plan and makes password resets work for everyone.

### 2. Tell GitHub which project to use

In this repository, **Settings → Secrets and variables → Actions → Variables**, add two *variables*:

| Name | Where to find it in Supabase |
| --- | --- |
| `VITE_SUPABASE_URL` | Project Settings → API: Project URL |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Project Settings → API Keys: the **publishable** key |

Both are meant to be public. **Never use the secret or `service_role` key here.** The site does not need it.

### 3. Publish

1. **Settings → Pages → Source:** choose **GitHub Actions**.
2. **Actions → Deploy → Run workflow.** After that every push to `main` publishes by itself.

### 4. Register first

**The first account to register becomes the Owner.** Do it right after publishing, before you share the address.

## Develop

Needs Node 22 or newer. No Supabase account is needed: `dev:local` runs the real migrations in an embedded Postgres with example data.

```sh
npm install
npm run dev:local   # http://127.0.0.1:5173
```

Sign in as `nora@example.test` (owner), `daniel@…` (administrator), `mira@…` (moderator) or `tom@…` (member). The shared password is in [`local/seed.mjs`](local/seed.mjs) and exists only in that local database.

To work against a real project instead, copy `.env.example` to `.env`, fill it in and use `npm run dev`.

| Command | What it does |
| --- | --- |
| `npm test` | Database security and logic tests, text rendering tests |
| `npm run e2e` | Drives the built site with several browser users (needs Chrome or Edge) |
| `npm run build` | Type check and production build in `dist` |

## How it is protected

The browser is never trusted.

- Browsers cannot write to any table. Every change goes through a database function that checks who is asking, their permissions, bans and timeouts.
- Row-level security decides what each person can read. Messages of private channels never reach people outside them, not in lists, search or live updates.
- Nobody can act on someone of equal or higher rank, give away a role at or above their own, or grant a permission they do not have.
- Rate limits, cooldowns, duplicate checks, link and mention limits, blocked words and automatic timeouts run in the database.
- Messages are rendered as text, never as HTML, under a strict Content-Security-Policy.
- Presence and typing come from the database, so nobody can appear as someone else.

## Where things are

| Path | |
| --- | --- |
| `supabase/migrations` | Tables, policies, functions, storage and realtime rules |
| `src/store` | State and live updates |
| `src/chat`, `src/pages`, `src/layout`, `src/ui` | Interface |
| `local` | Local backend, example data, browser tests |
| `tests` | Automated tests |
