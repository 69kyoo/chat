import { useEffect, useState, type FormEvent } from 'react'
import { AnimatePresence } from 'motion/react'
import * as m from 'motion/react-m'
import { Check, MailCheck, Moon, Sun } from 'lucide-react'
import { Link, useLocation, useNavigate } from 'react-router'
import { rpc, supabase } from '@/lib/supabase'
import { centerOf, useTheme } from '@/lib/theme'
import { useApp } from '@/store/app'
import { toastOk } from '@/store/ui'
import { Button, Field, IconButton, PasswordInput, TextInput } from '@/ui/controls'
import { Magnetic, Wordmark } from '@/ui/effects'
import { Reveal } from '@/ui/text'

type Mode = 'login' | 'register' | 'forgot' | 'reset'
const copy: Record<Mode, { title: string; text: string; action: string }> = {
  login: { title: 'Welcome back', text: 'Log in to pick up where you left off.', action: 'Log in' },
  register: { title: 'Create your account', text: 'Choose a name people will know you by.', action: 'Create account' },
  forgot: { title: 'Reset your password', text: 'Enter your email and we will send you a link.', action: 'Send link' },
  reset: { title: 'Choose a new password', text: 'You will stay logged in on this device.', action: 'Save password' },
}
function explain(message: string, code?: string, mode?: Mode) {
  if (/invalid login/i.test(message)) return 'The email or password is wrong.'
  if (/already registered/i.test(message)) return 'There is already an account with this email. Log in instead.'
  if (/not confirmed/i.test(message)) return 'Confirm your email first. The link is in your inbox.'
  if (/database error/i.test(message)) return 'The account could not be created. The username may have just been taken, or registration is closed.'
  if (code === 'weak_password' || /password should/i.test(message)) return 'Choose a stronger password with at least 8 characters.'
  if (/same.*password|different from the old/i.test(message)) return 'Choose a password you have not used before.'
  if (code === 'email_address_not_authorized') return 'This site cannot send email to your address yet. Tell the owner to connect an email sender.'
  if (mode !== 'register' && /rate limit|too many|security purposes/i.test(message)) return 'Too many attempts. Wait a minute, then try again.'
  if (code === 'email_provider_disabled' || code === 'signup_disabled' || /signups? (are|is) (disabled|not allowed)/i.test(message)) return 'New accounts are switched off on the server. The owner can turn on email sign-ups in Supabase.'
  if (/fetch|network/i.test(message)) return 'No connection. Check your internet and try again.'
  return 'That did not work. Try again in a moment.'
}

export default function Auth({ mode }: { mode: Mode }) {
  const navigate = useNavigate(), location = useLocation(), { theme, set } = useTheme(), c = copy[mode]
  const [f, setF] = useState({ email: '', password: '', username: '', display: '' }), [error, setError] = useState(''), [busy, setBusy] = useState(false), [sent, setSent] = useState<string | null>(null)
  const [info, setInfo] = useState({ name: 'CHAT', registration_open: true }), [free, setFree] = useState<boolean | null>(null)
  const patch = (p: Partial<typeof f>) => { setF((x) => ({ ...x, ...p })); setError('') }
  useEffect(() => { rpc<typeof info>('public_info').then(setInfo).catch(() => {}) }, [])
  useEffect(() => { setError(''); setSent(null) }, [mode])
  const nameValid = /^[a-z0-9_]{3,20}$/.test(f.username)
  useEffect(() => {
    setFree(null); if (mode !== 'register' || !nameValid) return
    const t = setTimeout(() => rpc<boolean>('username_available', { p_username: f.username }).then(setFree).catch(() => {}), 300)
    return () => clearTimeout(t)
  }, [f.username, mode, nameValid])

  const submit = async (e: FormEvent) => {
    e.preventDefault(); if (busy) return
    setBusy(true); setError('')
    const site = window.location.origin, auth = supabase.auth
    try {
      if (mode === 'login') { const { error } = await auth.signInWithPassword({ email: f.email, password: f.password }); if (error) throw error }
      else if (mode === 'register') {
        const { data, error } = await auth.signUp({ email: f.email, password: f.password, options: { data: { username: f.username, display_name: f.display || f.username }, emailRedirectTo: site } })
        if (error) throw error
        // With email confirmation on there is no session yet.
        if (!data.session) setSent(`We sent a link to ${f.email}. Open it to finish creating your account.`)
      } else if (mode === 'forgot') { const { error } = await auth.resetPasswordForEmail(f.email, { redirectTo: `${site}/reset` }); if (error) throw error; setSent(`If ${f.email} has an account, a link is on its way. It can take a minute.`) }
      else { const { error } = await auth.updateUser({ password: f.password }); if (error) throw error; toastOk('Password saved'); useApp.setState({ recovering: false }); navigate('/', { replace: true }) }
    } catch (err) { const x = err as { message: string; code?: string }; setError(explain(x.message, x.code, mode)) } finally { setBusy(false) }
  }
  const closed = mode === 'register' && !info.registration_open, orphan = mode === 'reset' && !useApp.getState().recovering
  const nameError = f.username && !nameValid ? 'Use 3 to 20 letters, numbers or underscores.' : free === false ? 'That username is taken.' : null
  return (
    <div className="relative grid h-dvh overflow-y-auto lg:grid-cols-[1fr_minmax(440px,36vw)]">
      <div className="fixed top-4 right-4 z-10"><IconButton icon={theme === 'dark' ? Moon : Sun} label={theme === 'dark' ? 'Light mode' : 'Dark mode'} size={40} onClick={(e) => set(theme === 'dark' ? 'light' : 'dark', centerOf(e.currentTarget))} /></div>
      <div className="relative flex flex-col justify-between gap-10 overflow-hidden px-6 pt-14 pb-0 sm:px-12 lg:pt-12 lg:pb-10">
        <p className="hidden items-center gap-2.5 text-[13px] font-semibold text-muted lg:flex"><img src="/icon.svg" alt="" className="size-6" />{info.name}</p>
        <div>
          <p className="mb-8 hidden max-w-[26ch] gap-4 text-[22px] leading-snug font-medium lg:flex"><span aria-hidden className="w-[5px] shrink-0 rounded-full bg-accent" />Every room is a conversation, and every voice keeps its own color. Come in and say hello.</p>
          <h2 className="sr-only">{info.name}</h2><Wordmark text={info.name.length <= 8 ? info.name : info.name.split(' ')[0].slice(0, 8)} className="wordmark -ml-1 block text-[clamp(84px,24vw,140px)] whitespace-nowrap lg:text-[clamp(110px,16vw,280px)]" />
        </div>
      </div>
      <div className="sheet relative grid items-center border-line px-6 py-10 sm:px-12 lg:border-l lg:shadow-sheet">
        <m.div layout className="w-full max-w-[400px] justify-self-center overflow-hidden" transition={{ type: 'spring', stiffness: 260, damping: 30 }}>
          <AnimatePresence mode="popLayout" initial={false}>
            <m.div key={mode + (sent ? 's' : '')} layout="position" initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24, transition: { duration: 0.14 } }} className="py-2">
              {sent ? <><MailCheck size={30} className="tint mb-4" /><Reveal as="h1" className="display text-[44px]" text="Check your email" /><p className="mt-2 mb-6 leading-relaxed text-muted">{sent}</p><Link to="/login" className="tint font-medium hover:underline">Back to log in</Link></>
                : orphan ? <><h1 className="display text-[44px]">This link has expired</h1><p className="mt-2 mb-6 text-muted">Reset links work once and only for a short time.</p><Link to="/forgot" className="tint font-medium hover:underline">Send a new link</Link></>
                : closed ? <><h1 className="display text-[44px]">Registration is closed</h1><p className="mt-2 mb-6 text-muted">New accounts cannot be created right now.</p><Link to="/login" className="tint font-medium hover:underline">Log in instead</Link></> : <>
                  <Reveal as="h1" className="display text-[44px]" text={c.title} /><p className="mt-2 mb-9 text-muted">{c.text}</p>
                  <form onSubmit={submit} className="grid gap-5">
                    {mode === 'register' && <>
                      <Field label="Username" error={nameError} hint={free ? <span className="flex items-center gap-1 text-ok"><Check size={14} />Available</span> : undefined}>{(p) => <TextInput {...p} required autoFocus autoComplete="username" maxLength={20} value={f.username} onChange={(e) => patch({ username: e.target.value.toLowerCase().trim() })} />}</Field>
                      <Field label="Display name (optional)">{(p) => <TextInput {...p} autoComplete="nickname" maxLength={32} value={f.display} onChange={(e) => patch({ display: e.target.value })} />}</Field></>}
                    {mode !== 'reset' && <Field label="Email">{(p) => <TextInput {...p} type="email" required autoFocus={mode !== 'register'} autoComplete="email" value={f.email} onChange={(e) => patch({ email: e.target.value.trim() })} />}</Field>}
                    {mode !== 'forgot' && <Field label={mode === 'reset' ? 'New password' : 'Password'} hint={mode === 'login' ? undefined : 'At least 8 characters.'}>{(p) => <PasswordInput {...p} required minLength={mode === 'login' ? undefined : 8} maxLength={72} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={f.password} onChange={(e) => patch({ password: e.target.value })} />}</Field>}
                    {mode === 'login' && <Link to="/forgot" className="-mt-1 justify-self-start text-[13px] text-muted transition-colors hover:text-text">Forgot your password?</Link>}
                    <AnimatePresence>{error && <m.p role="alert" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="text-sm text-danger">{error}</m.p>}</AnimatePresence>
                    <Magnetic strength={0.08}><Button type="submit" look="primary" busy={busy} disabled={mode === 'register' && (!!nameError || !f.username)} className="h-12! w-full text-[15px]!">{c.action}</Button></Magnetic>
                  </form>
                  {mode !== 'reset' && <p className="mt-6 text-sm text-muted">{mode === 'login' ? (info.registration_open && <>New here? <Link to="/register" state={location.state} className="tint font-semibold hover:underline">Create an account</Link></>) : <>Already have an account? <Link to="/login" state={location.state} className="tint font-semibold hover:underline">Log in</Link></>}</p>}
                </>}
            </m.div>
          </AnimatePresence>
        </m.div>
      </div>
    </div>
  )
}
