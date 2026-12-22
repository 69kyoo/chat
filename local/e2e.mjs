// Drives the built site with real browsers against the local backend: npm run e2e
// Pass --shots <folder> to also save screenshots of every page.
import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { DEV_PASSWORD } from './seed.mjs'

const API = 'http://127.0.0.1:54329', SITE = 'http://127.0.0.1:4174'
const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null
if (shots) mkdirSync(shots, { recursive: true })
const env = { ...process.env, VITE_SUPABASE_URL: API, VITE_SUPABASE_PUBLISHABLE_KEY: 'local', PORT: '54329' }, vite = 'node_modules/vite/bin/vite.js'
const built = spawnSync(process.execPath, [vite, 'build', '--outDir', 'dist-e2e', '--logLevel', 'error'], { env, stdio: 'inherit' })
if (built.status) process.exit(1)
const children = [spawn(process.execPath, ['local/server.mjs'], { env, stdio: 'inherit' }), spawn(process.execPath, [vite, 'preview', '--outDir', 'dist-e2e', '--port', '4174', '--logLevel', 'error'], { env, stdio: 'inherit' })]
const up = async (url) => { for (let i = 0; i < 100; i++) { try { await fetch(url); return } catch { await new Promise((r) => setTimeout(r, 200)) } } throw new Error(`${url} did not start`) }

let failed = 0
const problems = []
const step = async (name, run) => { const t = Date.now(); try { await run(); console.log(`  ok    ${name} (${Date.now() - t} ms)`) } catch (e) { failed++; console.log(`  FAIL  ${name}\n        ${String(e.message).split('\n').slice(0, 6).join('\n        ')}`) } }
const browser = await (async () => { for (const channel of ['chrome', 'msedge']) try { return await chromium.launch({ channel }) } catch { /* try the next one */ } if (process.env.CHROME_PATH) return chromium.launch({ executablePath: process.env.CHROME_PATH }); throw new Error('Install Chrome or Edge, or set CHROME_PATH, to run this.') })()
async function open(name, options = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark', permissions: ['clipboard-read', 'clipboard-write'], ...options }), page = await context.newPage()
  page.setDefaultTimeout(6000)
  page.on('console', (m) => m.type() === 'error' && !/status of 4\d\d/.test(m.text()) && problems.push(`${name}: ${m.text()}`)); page.on('pageerror', (e) => problems.push(`${name}: ${e.message}`))
  return page
}
async function login(page, user, ready = page.getByRole('navigation', { name: 'Main' }).first()) {
  await page.goto(`${SITE}/login`); await page.getByLabel('Email').fill(`${user}@example.test`); await page.getByLabel('Password', { exact: true }).fill(DEV_PASSWORD)
  await page.getByRole('button', { name: 'Log in' }).click(); await ready.waitFor()
}
const shot = async (page, name) => { if (shots) { await page.waitForTimeout(700); await page.screenshot({ path: `${shots}/${name}.png` }) } }
const box = (page) => page.getByRole('textbox', { name: /^Message / })
const say = async (page, text) => { await box(page).fill(text); await box(page).press('Enter') }
const row = (page, text) => page.getByRole('article').filter({ hasText: text }).last()
const channel = (page, name) => page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: new RegExp(`^${name}`) }).click()

try {
  await Promise.all([up(`${API}/local/recovery`), up(SITE)])
  const tom = await open('tom'), lena = await open('lena'), nora = await open('nora')
  // These people do not depend on the main story, so they run at the same time.
  const alongside = (async () => {
    await step('register, then log out', async () => { const p = await open('new'); await p.goto(`${SITE}/register`); await shot(p, 'register'); await p.getByLabel('Username').fill('newcomer'); await p.getByText('Available').waitFor(); await p.getByLabel('Email').fill('newcomer@example.test'); await p.getByLabel('Password', { exact: true }).fill(DEV_PASSWORD); await p.getByRole('button', { name: 'Create account' }).click(); await box(p).waitFor(); await p.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: /newcomer/ }).click(); await p.getByRole('menuitem', { name: 'Log out' }).click(); await p.waitForURL('**/login') })
    await step('reset a password', async () => { const p = await open('reset'); await p.goto(`${SITE}/forgot`); await p.getByLabel('Email').fill('june@example.test'); await p.getByRole('button', { name: 'Send link' }).click(); await p.getByText('Check your email').waitFor(); await p.goto(await (await fetch(`${API}/local/recovery`)).text()); await p.getByLabel('New password').fill(`${DEV_PASSWORD}-2`); await p.getByRole('button', { name: 'Save password' }).click(); await box(p).waitFor() })
    await step('phone: channels drawer, no sideways scrolling', async () => {
      const p = await open('phone', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' }); await p.goto(`${SITE}/login`); await shot(p, 'phone-login'); await login(p, 'oskar', box(p))
      await p.goto(`${SITE}/c/general`); await box(p).waitFor(); await shot(p, 'phone-channel'); await p.getByRole('button', { name: 'Open channels' }).click(); await p.getByRole('link', { name: /^introductions/ }).waitFor(); await shot(p, 'phone-drawer'); await p.getByRole('link', { name: /^introductions/ }).click(); await p.waitForURL('**/introductions')
      for (const path of ['c/general', 'c/ideas', 'u/nora', 'settings/profile']) { await p.goto(`${SITE}/${path}`); await p.getByRole('main').waitFor(); await shot(p, `phone-${path.replace('/', '-')}`); const wide = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); if (wide > 0) throw new Error(`${path} is ${wide}px too wide`) } })
    await step('tablet layout', async () => { const p = await open('tablet', { viewport: { width: 820, height: 1180 } }); await login(p, 'felix'); await box(p).waitFor(); await shot(p, 'tablet') })
  })()
  await step('protected pages send visitors to log in', async () => { await tom.goto(`${SITE}/c/general`); await tom.waitForURL('**/login') })
  await shot(tom, 'login-dark')
  await step('a wrong password is explained', async () => { await tom.getByLabel('Email').fill('tom@example.test'); await tom.getByLabel('Password', { exact: true }).fill('wrong-password'); await tom.getByRole('button', { name: 'Log in' }).click(); await tom.getByText('The email or password is wrong.').waitFor() })
  await step('three people log in', () => Promise.all([login(tom, 'tom'), login(lena, 'lena'), login(nora, 'nora')]))
  await step('everyone opens general', () => Promise.all([tom, lena, nora].map(async (p) => { await channel(p, 'general'); await box(p).waitFor() })))
  await step('a channel opens at the newest message', async () => { await tom.waitForTimeout(700); for (const p of [tom, lena, nora]) { const gap = await p.getByRole('log').evaluate((e) => e.scrollHeight - e.scrollTop - e.clientHeight); if (gap > 4) throw new Error(`${gap}px short`) } })
  await step('scrolling up is not undone', async () => { const log = nora.getByRole('log'); await log.hover(); await nora.mouse.wheel(0, -500); await nora.waitForTimeout(500); const gap = await log.evaluate((e) => e.scrollHeight - e.scrollTop - e.clientHeight); if (gap < 300) throw new Error(`jumped back, ${gap}px`) })
  await shot(tom, 'channel-dark')
  await step('typing is shown to others', async () => { await lena.waitForTimeout(500); await box(tom).pressSequentially('Hel'); await lena.getByText('Tom Reyes is typing').waitFor() })
  await step('a message arrives live', async () => { await say(tom, 'Hello from the test run'); await row(lena, 'Hello from the test run').waitFor() })
  await step('a reaction arrives live', async () => { await row(lena, 'Hello from the test run').hover(); await row(lena, 'Hello from the test run').getByRole('button', { name: 'React with ❤️' }).click(); await row(tom, 'Hello from the test run').getByRole('button', { name: /^❤️ 1/ }).waitFor() })
  await step('reply and mention notify', async () => { const r = row(lena, 'Hello from the test run'); await r.hover(); await r.getByRole('button', { name: 'Reply' }).click(); await channel(tom, 'introductions'); await tom.waitForURL('**/introductions'); await say(lena, 'Good morning @tom'); await tom.getByRole('button', { name: /^Notifications, \d+ unread/ }).first().waitFor() })
  await step('notifications open', async () => { await tom.getByRole('button', { name: /^Notifications/ }).first().click(); await tom.getByRole('dialog', { name: 'Notifications' }).getByText(/Lena Brandt/).first().waitFor(); await shot(tom, 'notifications'); await tom.getByRole('dialog', { name: 'Notifications' }).getByRole('button', { name: /Lena Brandt/ }).first().click(); await row(tom, 'Good morning').waitFor() })
  await step('the badge clears after reading', () => tom.getByRole('button', { name: 'Notifications', exact: true }).first().waitFor())
  await step('edit arrives live', async () => { await box(tom).press('ArrowUp'); await tom.getByLabel('Edit message').fill('Hello again, edited'); await tom.getByLabel('Edit message').press('Enter'); await lena.getByRole('article').filter({ hasText: 'Hello again, edited' }).filter({ has: lena.getByText('edited', { exact: true }) }).waitFor() })
  await step('links are safe and markup is text', async () => { await say(tom, '<img src=x onerror=alert(1)> javascript:alert(1) https://example.com'); const r = row(lena, '<img src=x'); await r.waitFor(); if (await r.locator('img[src="x"]').count()) throw new Error('markup was rendered'); if (!/noopener/.test(await r.getByRole('link', { name: /example\.com/ }).getAttribute('rel'))) throw new Error('unsafe link') })
  await step('the "New" line appears once', async () => { const n = await lena.getByRole('separator').filter({ hasText: 'New' }).count(); if (n > 1) throw new Error(`${n} lines`) })
  await step('repeating a message is refused and the text is kept', async () => { await tom.waitForTimeout(1200); await say(tom, 'Same thing twice'); await row(lena, 'Same thing twice').waitFor(); await tom.waitForTimeout(1200); await say(tom, 'Same thing twice'); await tom.getByRole('alert').first().waitFor(); if (await box(tom).inputValue() !== 'Same thing twice') throw new Error('the text was lost') })
  await step('an owner deletes a message for everyone', async () => { const r = row(nora, 'Same thing twice'); await r.hover(); await r.getByRole('button', { name: 'More' }).click(); await nora.getByRole('menuitem', { name: 'Delete' }).click(); await nora.getByRole('button', { name: 'Delete message' }).click(); await lena.getByRole('article').filter({ hasText: 'Same thing twice' }).waitFor({ state: 'detached' }) })
  await step('search finds and opens a message', async () => { await lena.keyboard.press('Control+k'); await lena.getByRole('combobox').fill('CineStill'); await lena.getByRole('option', { name: /CineStill/ }).first().waitFor(); await shot(lena, 'search'); await lena.getByRole('option', { name: /CineStill/ }).first().click(); await lena.locator('.flash').waitFor() })
  await step('emoji picker', async () => { await tom.getByRole('button', { name: 'Emoji', exact: true }).click(); await tom.getByLabel('Find an emoji').fill('rocket'); await shot(tom, 'emoji'); await tom.getByRole('button', { name: /rocket/ }).click(); if (!(await box(tom).inputValue()).includes('🚀')) throw new Error('not inserted'); await box(tom).fill('') })
  await step('profile card and page', async () => { await lena.getByRole('button', { name: 'About Tom Reyes' }).last().click(); await shot(lena, 'card'); await lena.getByRole('link', { name: 'View profile' }).click(); await lena.getByRole('heading', { name: /Tom Reyes/ }).waitFor(); await lena.getByText('Last 12 weeks').waitFor(); await shot(lena, 'profile-dark') })
  await step('members cannot open the dashboard', async () => { await lena.goto(`${SITE}/admin`); await lena.getByText('This area is for the team').waitFor() })
  await step('forum: start a thread and reply', async () => {
    await channel(lena, 'ideas'); await lena.getByRole('button', { name: 'Start a thread' }).click(); const d = lena.getByRole('dialog'); await shot(lena, 'thread-dialog')
    await d.getByRole('textbox').first().fill('A weekly question'); await d.getByRole('textbox').nth(1).fill('One question every Monday, answers all week.'); await d.getByRole('button', { name: /thread/i }).last().click()
    await lena.getByRole('heading', { name: 'A weekly question' }).waitFor(); await channel(tom, 'ideas'); await tom.getByRole('link', { name: /A weekly question/ }).click(); const reply = tom.getByRole('textbox', { name: 'Reply to this thread' }); await reply.fill('I like it'); await reply.press('Enter'); await row(lena, 'I like it').waitFor(); await channel(tom, 'ideas'); await shot(tom, 'forum-dark') })
  await step('settings save', async () => { await tom.goto(`${SITE}/settings/profile`); await tom.getByLabel('Display name').fill('Tomás Reyes'); await tom.getByRole('radio', { name: 'Lagoon' }).click(); await tom.getByRole('button', { name: 'Save changes' }).click(); await tom.getByText('Profile saved').waitFor(); await shot(tom, 'settings') })
  await step('upload an avatar', async () => { const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'); await tom.getByLabel('Upload profile picture').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: png }); await tom.getByText('Picture saved').waitFor(); await tom.getByRole('button', { name: 'Remove profile picture' }).click(); await tom.getByText('Picture removed').waitFor() })
  for (const [tab, text] of [['overview', 'Messages per day'], ['reports', 'Resolve'], ['members', 'Felix Moreau'], ['roles', 'Administrator'], ['channels', 'introductions'], ['bans', 'Nobody is banned'], ['log', 'Moderation log'], ['settings', 'Sending speed']])
    await step(`dashboard: ${tab}`, async () => { await nora.goto(`${SITE}/admin/${tab}`); await nora.getByRole('main').getByText(text).first().waitFor(); await shot(nora, `admin-${tab}`) })
  await step('role editor opens', async () => { await nora.goto(`${SITE}/admin/roles`); await nora.getByRole('button', { name: /^Moderator/ }).click(); await nora.getByRole('switch').first().waitFor(); await shot(nora, 'admin-role-edit') })
  await step('time out from the member list locks the composer', async () => { await nora.goto(`${SITE}/admin/members`); await tom.goto(`${SITE}/c/general`); await box(tom).waitFor(); await nora.getByRole('button', { name: 'Actions for Tomás Reyes' }).click(); await nora.getByRole('menuitem', { name: 'Time out' }).click(); const d = nora.getByRole('dialog'); await d.getByRole('textbox').first().fill('Test timeout'); await shot(nora, 'timeout-dialog'); await d.getByRole('button', { name: /time out/i }).last().click(); await tom.getByText(/You are timed out/).waitFor(); await shot(tom, 'timed-out') })
  await step('ban signs a member out of everything', async () => { await nora.goto(`${SITE}/admin/members`); await nora.getByRole('button', { name: 'Actions for Lena Brandt' }).click(); await nora.getByRole('menuitem', { name: 'Ban' }).click(); const d = nora.getByRole('dialog'); await d.getByRole('textbox').first().fill('Test ban'); await d.getByRole('button', { name: /ban/i }).last().click(); await lena.getByRole('heading', { name: 'You are banned' }).waitFor(); await shot(lena, 'banned') })
  await step('create a channel', async () => { await nora.goto(`${SITE}/c/general`); await nora.getByRole('button', { name: 'New channel' }).click(); await shot(nora, 'channel-dialog'); const d = nora.getByRole('dialog'); await d.getByRole('textbox').first().fill('music'); await d.getByRole('button', { name: /create/i }).click(); await tom.getByRole('link', { name: /^music/ }).waitFor() })
  await step('the theme switches and is remembered', async () => { await nora.getByRole('button', { name: 'Switch to light mode' }).click(); await nora.waitForTimeout(900); await nora.reload(); await box(nora).waitFor(); await nora.getByRole('button', { name: 'Switch to dark mode' }).waitFor(); await shot(nora, 'channel-light'); if (shots) for (const [path, n] of [['admin/overview', 'admin-light'], ['u/mira', 'profile-light']]) { await nora.goto(`${SITE}/${path}`); await shot(nora, n) } })
  await alongside
  await step('no errors in any console', async () => { if (problems.length) throw new Error([...new Set(problems)].join('\n')) })
} finally { await browser.close(); children.forEach((c) => c.kill()) }
console.log(failed ? `\n${failed} failed` : '\nAll passed')
process.exit(failed ? 1 : 0)
