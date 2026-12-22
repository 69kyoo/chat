import { Navigate, useParams } from 'react-router'
import { useApp } from '@/store/app'
import { Empty } from '@/ui/effects'
import { TabbedPage } from '../Settings'
import { adminTabs } from './tabs'
import { Overview } from './Overview'
import { Bans, Members } from './People'
import { Log, Reports } from './Moderation'
import { Channels, Configuration, Roles } from './Structure'

const views: Record<string, () => React.ReactNode> = { overview: Overview, reports: Reports, members: Members, roles: Roles, channels: Channels, bans: Bans, log: Log, settings: Configuration }
export default function Admin() {
  const { tab } = useParams(), { permissions, openReports } = useApp(), allowed = adminTabs.filter((t) => t.needs.some((p) => permissions.has(p)))
  if (!allowed.length) return <Empty title="This area is for the team" text="Your role does not include any moderation tools." />
  if (!allowed.some((t) => t.id === tab)) return <Navigate to={`/admin/${allowed[0].id}`} replace />
  const View = views[tab!]
  return <TabbedPage title={permissions.has('admin.access') ? 'Dashboard' : 'Moderation'} base="/admin" current={tab!} wide tabs={allowed.map((t) => ({ ...t, badge: t.id === 'reports' ? openReports : 0 }))}><View /></TabbedPage>
}
