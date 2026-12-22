import { useRef, useState } from 'react'
import { AnimatePresence } from 'motion/react'
import * as m from 'motion/react-m'
import { Reveal } from '@/ui/text'
import { Bell, Eye, ImagePlus, KeyRound, LogOut, Monitor, Moon, Palette, Sun, Trash2, UserRound } from 'lucide-react'
import { Navigate, NavLink, useNavigate, useParams } from 'react-router'
import { cx, formatDate } from '@/lib/format'
import { removePicture, uploadPicture } from '@/lib/image'
import { spring } from '@/lib/motion'
import { supabase } from '@/lib/supabase'
import { useAmbient, useTheme, type ThemePref } from '@/lib/theme'
import type { Profile, Settings as Prefs } from '@/lib/types'
import { saveProfile, saveSettings, signOut, useApp, useCan } from '@/store/app'
import { setDensity, usePersonal } from '@/store/personal'
import { attempt, toastError, toastOk, useUi } from '@/store/ui'
import { Button, Field, PasswordInput, Segments, Switch, TextArea, TextInput } from '@/ui/controls'
import { Tilt } from '@/ui/effects'
import { Avatar, RoleBadge, UserName } from '@/ui/people'
import { Banner } from '@/layout/user'
import { MobileNav } from '@/chat/ChannelPage'

const tabs = [{ id: 'profile', label: 'Profile', icon: UserRound }, { id: 'appearance', label: 'Appearance', icon: Palette }, { id: 'privacy', label: 'Privacy', icon: Eye }, { id: 'notifications', label: 'Notifications', icon: Bell }, { id: 'account', label: 'Account', icon: KeyRound }]
export const accents: [string, string][] = [['#ffc061', 'Lamp'], ['#ff8a7a', 'Coral'], ['#f58bb8', 'Rose'], ['#c79bff', 'Violet'], ['#a99bff', 'Iris'], ['#6db9ff', 'Sky'], ['#4cd3c2', 'Lagoon'], ['#93d26e', 'Moss'], ['#d6cf5e', 'Lichen'], ['#b9c6cc', 'Silver']]

/** Page frame with tabs, shared by settings and the dashboard. */
export function TabbedPage({ title, base, tabs: list, current, children, wide }: { title: string; base: string; tabs: { id: string; label: string; icon: typeof Bell; badge?: number }[]; current: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="scroll-area h-full">
      <div className={cx('mx-auto grid gap-x-12 px-4 pt-6 pb-16 sm:px-8 md:grid-cols-[220px_minmax(0,1fr)] md:pt-10', wide ? 'max-w-[1320px]' : 'max-w-6xl')}>
        <header className="md:sticky md:top-10 md:self-start">
          <div className="flex items-center gap-2"><MobileNav /><Reveal as="h1" by="char" className="display text-[36px] md:text-[34px] lg:text-[40px]" text={title} /></div>
          <nav aria-label={title} className="-mx-4 mt-4 mb-8 flex gap-1 overflow-x-auto border-b border-line px-4 [scrollbar-width:none] md:mx-0 md:mt-8 md:mb-0 md:grid md:gap-0 md:border-0 md:px-0">
            {list.map((t) => <NavLink key={t.id} to={`${base}/${t.id}`} replace className={cx('relative flex h-10 shrink-0 items-center gap-2 px-2 text-[15px] whitespace-nowrap transition-colors md:h-9 md:pl-4 md:text-[17px]', t.id === current ? 'font-bold text-text' : 'font-medium text-muted hover:text-text')}>
              {t.label}{!!t.badge && <span className="mark tint">{t.badge}</span>}
              {t.id === current && <m.span layoutId={`tab-${base}`} transition={spring} className="absolute inset-x-2 -bottom-px h-[3px] rounded-full bg-accent md:inset-x-auto md:top-1.5 md:bottom-1.5 md:left-0 md:h-auto md:w-1" />}</NavLink>)}
          </nav>
        </header>
        <AnimatePresence mode="wait" initial={false}><m.div key={current} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, transition: { duration: 0.08 } }} className="min-w-0 md:pt-3">{children}</m.div></AnimatePresence>
      </div>
    </div>
  )
}
export default function Settings() {
  const { tab = 'profile' } = useParams()
  if (!tabs.some((t) => t.id === tab)) return <Navigate to="/settings" replace />
  return <TabbedPage title="Settings" base="/settings" tabs={tabs} current={tab}>{tab === 'profile' ? <ProfileTab /> : tab === 'appearance' ? <AppearanceTab /> : tab === 'privacy' ? <PrivacyTab /> : tab === 'notifications' ? <NotificationsTab /> : <AccountTab />}</TabbedPage>
}
export const Section = ({ title, text, children }: { title: string; text?: string; children: React.ReactNode }) => <section className="mb-12 max-w-xl"><h2 className="display text-[28px]">{title}</h2>{text && <p className="mt-1 text-sm text-muted">{text}</p>}<div className="mt-5 grid gap-5">{children}</div></section>

function ProfileTab() {
  const me = useApp((s) => s.me)!, allowed = useCan('profile.customize'), [f, setF] = useState<Profile>(me), [busy, setBusy] = useState(false), [uploading, setUploading] = useState<string | null>(null)
  const patch = (p: Partial<Profile>) => setF((x) => ({ ...x, ...p })), dirty = (['username', 'display_name', 'bio', 'accent'] as const).some((k) => f[k] !== me[k])
  const picture = async (kind: 'avatar' | 'banner', file: File | null) => {
    const bucket = kind === 'avatar' ? 'avatars' : 'banners', field = `${kind}_path` as const, old = me[field]
    setUploading(kind)
    let path: string | null = null
    try { path = file && (await uploadPicture(bucket, me.id, file)); await saveProfile({ [field]: path }); patch({ [field]: path }); removePicture(bucket, old); toastOk(file ? 'Picture saved' : 'Picture removed') }
    catch (e) { removePicture(bucket, path); toastError(e) } finally { setUploading(null) }
  }
  if (!allowed) return <p className="text-muted">Your role does not allow profile changes. Ask an administrator if you think this is a mistake.</p>
  return (
    <div className="grid items-start gap-10 md:grid-cols-[1fr_300px]">
      <form className="grid gap-5" onSubmit={async (e) => { e.preventDefault(); setBusy(true); if (await attempt(() => saveProfile({ username: f.username, display_name: f.display_name, bio: f.bio, accent: f.accent }), 'Profile saved')) setF(useApp.getState().me!); setBusy(false) }}>
        <div className="grid gap-3 sm:grid-cols-2"><PictureButton label="Profile picture" has={!!me.avatar_path} busy={uploading === 'avatar'} onPick={(x) => void picture('avatar', x)} /><PictureButton label="Banner" has={!!me.banner_path} busy={uploading === 'banner'} onPick={(x) => void picture('banner', x)} /></div>
        <div className="flex items-center justify-between gap-4 border-y border-line py-3"><span className="grid min-w-0"><span className="text-[13px] font-semibold text-muted">Status</span><span className="truncate text-[15px]">{me.status || <span className="text-faint">No status set</span>}</span></span><Button size="sm" onClick={() => useUi.getState().open({ type: 'status' })}>{me.status ? 'Change' : 'Set a status'}</Button></div>
        <Field label="Display name">{(p) => <TextInput {...p} required maxLength={32} value={f.display_name} onChange={(e) => patch({ display_name: e.target.value })} />}</Field>
        <Field label="Username" hint="People mention you with this. Letters, numbers and underscores.">{(p) => <TextInput {...p} required pattern="[a-z0-9_]{3,20}" maxLength={20} value={f.username} onChange={(e) => patch({ username: e.target.value.toLowerCase() })} />}</Field>
        <Field label="Bio" hint={`${300 - f.bio.length} characters left`}>{(p) => <TextArea {...p} rows={4} maxLength={300} value={f.bio} onChange={(e) => patch({ bio: e.target.value })} />}</Field>
        <div><p id="accent" className="mb-2 text-[13px] font-medium text-muted">Your color</p>
          <div role="radiogroup" aria-labelledby="accent" className="flex flex-wrap gap-2">{accents.map(([hex, name]) => <button key={hex} type="button" role="radio" aria-checked={f.accent === hex} aria-label={name} data-tip={name} onClick={() => patch({ accent: hex })} className="relative h-11 w-8 rounded-[7px] transition-transform hover:-translate-y-0.5 active:scale-90" style={{ background: hex, boxShadow: f.accent === hex ? `0 0 22px -3px ${hex}` : undefined }}>{f.accent === hex && <m.span layoutId="accent" transition={spring} className="absolute -inset-1 rounded-[11px] border-2" style={{ borderColor: hex }} />}</button>)}</div>
          <p className="mt-2 text-[13px] text-faint">It lights your profile for others and the whole app for you.</p></div>
        <div className="flex gap-2"><Button type="submit" look="primary" busy={busy} disabled={!dirty}>Save changes</Button>{dirty && <Button look="quiet" onClick={() => setF({ ...me })}>Discard</Button>}</div>
      </form>
      <div className="md:sticky md:top-0"><p className="mb-2 text-[13px] font-medium text-muted">Preview</p>
        <Tilt><div className="float-panel overflow-hidden rounded-panel!"><Banner profile={{ ...f, banner_path: me.banner_path }} className="h-24 transition-colors" /><div className="px-4 pb-5"><span className="-mt-9 mb-3 inline-block rounded-[27px] bg-overlay p-1"><Avatar profile={{ ...f, avatar_path: me.avatar_path, display_name: f.display_name || '?' }} size={70} /></span>
          <div className="flex items-center gap-2"><UserName profile={f} className="text-base" /><RoleBadge roleId={me.role_id} /></div><p className="text-[13px] text-faint">@{f.username}</p><p className="mt-2.5 text-sm leading-relaxed break-words whitespace-pre-line">{f.bio}</p><p className="mt-3 text-[13px] text-faint">Joined {formatDate(me.created_at)}</p></div></div></Tilt></div>
    </div>
  )
}
function PictureButton({ label, has, busy, onPick }: { label: string; has: boolean; busy: boolean; onPick: (f: File | null) => void }) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <div className="glow flex items-center gap-2 rounded-[9px] border border-line p-3"><span className="flex-1 text-sm font-medium">{label}</span>
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/avif" className="hidden" aria-label={`Upload ${label.toLowerCase()}`} onChange={(e) => { const x = e.target.files?.[0]; e.target.value = ''; if (x) onPick(x) }} />
      {has && !busy && <Button size="sm" look="quiet" icon={Trash2} aria-label={`Remove ${label.toLowerCase()}`} onClick={() => onPick(null)} />}<Button size="sm" busy={busy} icon={ImagePlus} onClick={() => input.current?.click()}>{has ? 'Replace' : 'Upload'}</Button></div>
  )
}
function AppearanceTab() {
  const { pref, set } = useTheme(), density = usePersonal((x) => x.density), ambient = useAmbient()
  return <>
    <Section title="Theme" text="System follows the setting of your device."><Segments<ThemePref> label="Theme" className="justify-self-start" value={pref} onChange={(v, el) => { const r = el.getBoundingClientRect(); set(v, { x: r.left + r.width / 2, y: r.top + r.height / 2 }) }} options={[{ value: 'system', label: 'System', icon: Monitor }, { value: 'light', label: 'Light', icon: Sun }, { value: 'dark', label: 'Dark', icon: Moon }]} /><p className="text-sm text-muted">Animations follow your device too. Turn on “reduce motion” there to switch them off here.</p></Section>
    <Section title="Motion" text="The light in the background drifts slowly and follows your cursor. Turn it off to hold it still. Your device's reduced motion setting always turns it off.">
      <Switch label="Background motion" hint="Drifting light, dust and the lamp around the cursor." checked={ambient.on} onChange={ambient.set} />
    </Section>
    <Section title="Spacing" text="Compact fits more messages on screen. This choice stays on this device.">
      <Segments<'comfortable' | 'compact'> label="Spacing" className="justify-self-start" value={density} onChange={setDensity} options={[{ value: 'comfortable', label: 'Comfortable' }, { value: 'compact', label: 'Compact' }]} />
      <div aria-hidden className="mt-5 grid max-w-md rounded-[10px] border border-line px-4 py-3">{['Morning! Coffee is on.', 'Thanks, on my way.', 'See you at ten.'].map((t, i) => <p key={t} className={cx('grid grid-cols-[64px_1fr] gap-3 text-[14px] transition-[padding] duration-300', density === 'compact' ? 'py-0.5' : 'py-1.5')}><b className="tint text-right text-[13px]" style={{ '--c': ['#ffc061', '#73b8ff', '#f28cbd'][i] } as React.CSSProperties}>{['Mira', 'Tom', 'Lena'][i]}</b>{t}</p>)}</div>
    </Section>
  </>
}
function Toggle({ k, label, hint }: { k: keyof Prefs; label: string; hint: string }) { const s = useApp((x) => x.settings)!; return <Switch label={label} hint={hint} checked={s[k] as boolean} onChange={(v) => void attempt(() => saveSettings({ [k]: v }))} /> }
function PrivacyTab() {
  const s = useApp((x) => x.settings)!
  return <Section title="What others can see" text="The server enforces these choices, so hidden information never leaves it."><div className="grid divide-y divide-line">
    <Switch label="Appear offline" hint="You look offline to everyone, and nobody sees when you type." checked={s.presence === 'invisible'} onChange={(v) => void attempt(() => saveSettings({ presence: v ? 'invisible' : 'online' }))} />
    <Toggle k="show_last_seen" label="Show when I was last here" hint="Visible on your profile while you are offline." /><Toggle k="show_activity" label="Show my activity" hint="Message counts and the 12 week overview on your profile." /></div></Section>
}
const NotificationsTab = () => <Section title="Notify me about"><div className="grid divide-y divide-line"><Toggle k="notify_mentions" label="Mentions" hint="When someone writes your username or @everyone." /><Toggle k="notify_replies" label="Replies" hint="When someone answers one of your messages." /></div><p className="text-sm text-muted">Set your status to Do not disturb to silence pop-ups. Notifications still collect under the bell.</p></Section>
function AccountTab() {
  const [password, setPassword] = useState(''), [busy, setBusy] = useState(false), navigate = useNavigate()
  return <><Section title="Change password"><form className="grid justify-items-start gap-4" onSubmit={async (e) => { e.preventDefault(); setBusy(true); if (await attempt(async () => { const { error } = await supabase.auth.updateUser({ password }); if (error) throw new Error(/different/i.test(error.message) ? 'Choose a password you have not used before.' : /reauth|nonce/i.test(error.message) ? 'Log out, then use “Forgot your password?” to change it.' : 'The password could not be changed. Use at least 8 characters.') }, 'Password saved')) setPassword(''); setBusy(false) }}><div className="w-full"><Field label="New password" hint="At least 8 characters.">{(p) => <PasswordInput {...p} required minLength={8} maxLength={72} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />}</Field></div><Button type="submit" look="primary" busy={busy} disabled={password.length < 8}>Save password</Button></form></Section>
    <Section title="This device"><Button icon={LogOut} className="justify-self-start" onClick={() => void signOut().then(() => navigate('/login'))}>Log out</Button></Section></>
}
