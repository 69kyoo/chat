import { Ban, Flag, Hash, LayoutDashboard, ScrollText, Shield, SlidersHorizontal, Users } from 'lucide-react'
export const adminTabs = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard, needs: ['admin.access'] },
  { id: 'reports', label: 'Reports', icon: Flag, needs: ['reports.manage'] },
  { id: 'members', label: 'Members', icon: Users, needs: ['users.manage'] },
  { id: 'roles', label: 'Roles', icon: Shield, needs: ['roles.manage'] },
  { id: 'channels', label: 'Channels', icon: Hash, needs: ['channels.manage'] },
  { id: 'bans', label: 'Bans', icon: Ban, needs: ['users.ban'] },
  { id: 'log', label: 'Moderation log', icon: ScrollText, needs: ['logs.view'] },
  { id: 'settings', label: 'Configuration', icon: SlidersHorizontal, needs: ['settings.moderation', 'settings.platform'] },
]
