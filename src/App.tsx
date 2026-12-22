import { Component, lazy, useEffect, type ReactNode } from 'react'
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router'
import { ChatError, Loading, Banned, Unconfigured } from './pages/states'
import { refresh, useApp } from './store/app'
import { Shell } from './layout/Shell'
import ChannelPage from './chat/ChannelPage'
import { Dialogs } from './ui/dialogs'
import { Toasts, TooltipLayer } from './ui/overlays'
import { Atmosphere } from './ui/atmosphere'

const Auth = lazy(() => import('./pages/Auth')), Profile = lazy(() => import('./pages/Profile')), Settings = lazy(() => import('./pages/Settings')), Admin = lazy(() => import('./pages/admin/Admin')), Desk = lazy(() => import('./pages/Desk')), Saved = lazy(() => import('./pages/Saved'))
import { Suspense } from 'react'

class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch(e: unknown) { console.error(e) }
  render() { return this.state.failed ? <ChatError title="This page stopped working" text="Reloading usually fixes it. Your messages are safe." action="Reload" run={() => window.location.reload()} /> : this.props.children }
}

const authPaths = ['/login', '/register', '/forgot', '/reset']
function Screens() {
  const { status, recovering } = useApp(), { pathname, search } = useLocation(), navigate = useNavigate()
  useEffect(() => { if (recovering && pathname !== '/reset') navigate('/reset', { replace: true }) }, [recovering, pathname, navigate])
  if (status === 'unconfigured') return <Unconfigured />
  if (status === 'loading') return <Loading />
  if (status === 'error') return <ChatError title="CHAT could not load" text="The server did not answer. Check your connection and try again." action="Try again" run={() => { useApp.setState({ status: 'loading' }); void refresh() }} />
  if (status === 'banned') return <Banned />
  if (status === 'signed-out') return authPaths.includes(pathname)
    ? <Suspense fallback={<Loading />}><Auth mode={pathname.slice(1) as 'login'} /></Suspense>
    : <Navigate to="/login" replace state={pathname === '/' ? null : { from: pathname + search }} />
  if (recovering) return <Suspense fallback={<Loading />}><Auth mode="reset" /></Suspense>
  // Outside the animated pages, so the redirect cannot fire again while the old page fades out.
  if (authPaths.includes(pathname)) return <AfterSignIn />
  return (
    <Routes>
      <Route element={<Shell />}>
        <Route index element={<Desk />} />
        <Route path="saved" element={<Saved />} />
        <Route path="c/:slug" element={<ChannelPage />} /><Route path="c/:slug/t/:threadId" element={<ChannelPage />} />
        <Route path="u/:username" element={<Profile />} />
        <Route path="settings/:tab?" element={<Settings />} />
        <Route path="admin/:tab?" element={<Admin />} />
        <Route path="*" element={<AfterSignIn />} />
      </Route>
    </Routes>
  )
}
/** Sends people who just signed in to the page they first asked for. */
function AfterSignIn() { const from = (useLocation().state as { from?: string } | null)?.from; return <Navigate to={from?.startsWith('/') && !from.startsWith('//') ? from : '/'} replace /> }

/** One room for the whole app, so the light carries on from signing in to every page after. */
function World() { const { pathname } = useLocation(); return <Atmosphere section={authPaths.includes(pathname) ? 'auth' : pathname.split('/')[1]} /> }

export const App = () => <Boundary><World /><Screens /><Dialogs /><Toasts /><TooltipLayer /></Boundary>
