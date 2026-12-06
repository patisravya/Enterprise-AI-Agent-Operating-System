import React, { useEffect, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  Bell,
  Bot,
  Building2,
  ChevronDown,
  ChevronRight,
  Cpu,
  Database,
  DollarSign,
  FlaskConical,
  GitBranch,
  HelpCircle,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  Wrench,
  X,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { IS_STATIC_PAGES, apiFetch, formatRelativeTime } from '../../lib/api';
import { Button, Modal, ToastContainer } from '../ui/Primitives';
import { CommandPalette } from './CommandPalette';

const NAV_GROUPS = [
  {
    title: 'WORKSPACE',
    items: [
      { label: 'Overview', path: '/', icon: LayoutDashboard },
      { label: 'AI Assistant', path: '/assistant', icon: MessageSquare },
      { label: 'Agent Registry', path: '/agents', icon: Bot },
      { label: 'Context Hub', path: '/context', icon: Database },
      { label: 'Workflow Studio', path: '/workflows', icon: GitBranch },
      { label: 'Tool Registry', path: '/tools', icon: Wrench },
    ],
  },
  {
    title: 'OBSERVABILITY',
    items: [
      { label: 'Execution Traces', path: '/traces', icon: Activity },
      { label: 'Evaluation Engine', path: '/evaluations', icon: FlaskConical },
      { label: 'Cost Analytics', path: '/costs', icon: DollarSign },
    ],
  },
  {
    title: 'ADMINISTRATION',
    items: [
      { label: 'Governance Center', path: '/governance', icon: ShieldCheck },
      { label: 'Settings', path: '/settings', icon: Settings },
    ],
  },
];

const BREADCRUMB_MAP: Record<string, string> = {
  '': 'Overview',
  assistant: 'AI Assistant',
  agents: 'Agent Registry',
  context: 'Context Hub',
  workflows: 'Workflow Studio',
  tools: 'Tool Registry',
  traces: 'Execution Traces',
  evaluations: 'Evaluation Engine',
  costs: 'Cost Analytics',
  governance: 'Governance Center',
  settings: 'Settings',
};

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    user,
    activeOrg,
    setActiveOrg,
    environment,
    setEnvironment,
    logout,
    refreshUser,
    toasts,
    dismissToast,
    pushToast,
    setCommandOpen,
  } = useApp();

  const location = useLocation();
  const navigate = useNavigate();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [orgMenuOpen, setOrgMenuOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [createOrgOpen, setCreateOrgOpen] = useState(false);
  const [newOrgName, setNewOrgName] = useState('');
  const [notifications, setNotifications] = useState<
    { id: string; title: string; message: string; severity: string; is_read: boolean; link_path: string; created_at: string }[]
  >([]);

  const loadNotifications = () => {
    apiFetch<typeof notifications>('/notifications')
      .then(setNotifications)
      .catch(() => {});
  };

  useEffect(() => {
    if (activeOrg) loadNotifications();
  }, [activeOrg?.id]);

  const unreadCount = notifications.filter((n) => !n.is_read).length;

  const handleMarkRead = async () => {
    await apiFetch('/notifications/read-all', { method: 'POST' });
    loadNotifications();
  };

  const handleCreateOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newOrgName.trim()) return;
    try {
      const created = await apiFetch<{ id: string; name: string; slug: string; plan: string; environment: string }>(
        '/organizations',
        {
          method: 'POST',
          body: JSON.stringify({ name: newOrgName.trim() }),
        }
      );
      await refreshUser();
      setActiveOrg(created);
      setNewOrgName('');
      setCreateOrgOpen(false);
      pushToast(`Created organization "${created.name}"`, 'success');
    } catch (err: any) {
      pushToast(err.message || 'Failed to create organization', 'error');
    }
  };

  const segments = location.pathname.split('/').filter(Boolean);
  const isFullCanvas =
    location.pathname.startsWith('/workflows') || location.pathname.startsWith('/assistant');

  const SidebarContent = (
    <div className="flex flex-col h-full bg-[#0B1019] border-r border-slate-800/80 select-none">
      {/* Brand + Collapse */}
      <div className="h-14 px-3 flex items-center justify-between border-b border-slate-800/80">
        <Link to="/" className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-[#3B82F6] to-[#22D3EE] flex items-center justify-center shrink-0 shadow-sm">
            <Cpu className="w-4 h-4 text-white" />
          </div>
          {!collapsed && (
            <div className="truncate">
              <div className="text-sm font-semibold text-slate-100 tracking-tight leading-none">
                ContextOS
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5 truncate">Enterprise Agent OS</div>
            </div>
          )}
        </Link>
        <button
          onClick={() => setCollapsed((c) => !c)}
          className="hidden lg:flex p-1.5 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-[#151E2D]"
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
        </button>
        <button
          onClick={() => setMobileOpen(false)}
          className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:text-slate-200"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Organization Switcher */}
      <div className="p-2.5 border-b border-slate-800/60 relative">
        <button
          onClick={() => setOrgMenuOpen((o) => !o)}
          title={activeOrg?.name || 'Organization'}
          className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-[#111827] hover:bg-[#151E2D] border border-slate-800 transition-colors"
        >
          <div className="flex items-center gap-2 min-w-0">
            <Building2 className="w-4 h-4 text-[#22D3EE] shrink-0" />
            {!collapsed && (
              <div className="text-left min-w-0">
                <div className="text-xs font-medium text-slate-100 truncate">
                  {activeOrg?.name || 'Acme Technologies'}
                </div>
                <div className="text-[10px] text-slate-400 capitalize">
                  {activeOrg?.role_name || 'Owner'} · {activeOrg?.plan || 'Enterprise'}
                </div>
              </div>
            )}
          </div>
          {!collapsed && <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
        </button>

        {orgMenuOpen && (
          <div className="absolute left-2.5 right-2.5 top-full mt-1 z-40 bg-[#151E2D] border border-slate-700/80 rounded-lg shadow-xl p-1.5 space-y-1">
            {(user?.organizations || []).map((org) => (
              <button
                key={org.id}
                onClick={() => {
                  setActiveOrg(org);
                  setOrgMenuOpen(false);
                }}
                className={`w-full text-left px-2.5 py-1.5 rounded-md text-xs flex items-center justify-between ${
                  org.id === activeOrg?.id
                    ? 'bg-[#3B82F6]/20 text-blue-300 font-medium'
                    : 'text-slate-300 hover:bg-[#1B2638]'
                }`}
              >
                <span className="truncate">{org.name}</span>
                <span className="text-[10px] text-slate-400 uppercase">{org.plan}</span>
              </button>
            ))}
            <div className="border-t border-slate-700/60 pt-1">
              <button
                onClick={() => {
                  setOrgMenuOpen(false);
                  setCreateOrgOpen(true);
                }}
                className="w-full text-left px-2.5 py-1.5 rounded-md text-xs text-[#22D3EE] hover:bg-[#1B2638] flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                Create Organization
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Navigation Links */}
      <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-5">
        {NAV_GROUPS.map((group) => (
          <div key={group.title}>
            {!collapsed && (
              <div className="px-2.5 mb-1.5 text-[10px] font-semibold tracking-wider text-slate-500 uppercase">
                {group.title}
              </div>
            )}
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.path}
                    to={item.path}
                    end={item.path === '/'}
                    title={collapsed ? item.label : undefined}
                    onClick={() => setMobileOpen(false)}
                    className={({ isActive }) =>
                      `flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-sm font-medium transition-colors ${
                        isActive
                          ? 'bg-[#3B82F6]/15 text-[#3B82F6] border border-[#3B82F6]/25'
                          : 'text-slate-400 hover:text-slate-100 hover:bg-[#151E2D] border border-transparent'
                      } ${collapsed ? 'justify-center' : ''}`
                    }
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    {!collapsed && <span className="truncate">{item.label}</span>}
                  </NavLink>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Help / API Docs Footer */}
      <div className="p-2.5 border-t border-slate-800/70">
        <a
          href="/api/health"
          target="_blank"
          rel="noreferrer"
          onClick={(e) => {
            e.preventDefault();
            window.open('http://localhost:8000/docs', '_blank');
          }}
          title="OpenAPI Documentation"
          className={`flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs text-slate-400 hover:text-slate-200 hover:bg-[#151E2D] ${
            collapsed ? 'justify-center' : ''
          }`}
        >
          <HelpCircle className="w-4 h-4 shrink-0" />
          {!collapsed && <span>API Reference & Docs</span>}
        </a>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#080B12] text-slate-100">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:block shrink-0 transition-all duration-200 ${
          collapsed ? 'w-[68px]' : 'w-60'
        }`}
      >
        <div className="sticky top-0 h-screen">{SidebarContent}</div>
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 h-full">{SidebarContent}</div>
          <div className="flex-1 bg-black/60" onClick={() => setMobileOpen(false)} />
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Navbar */}
        <header className="sticky top-0 z-30 h-14 bg-[#080B12]/90 backdrop-blur-md border-b border-slate-800/80 px-4 lg:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-[#151E2D]"
            >
              <Menu className="w-5 h-5" />
            </button>
            <nav className="flex items-center gap-1.5 text-xs text-slate-400 truncate">
              <Link to="/" className="hover:text-slate-200 font-medium">
                {activeOrg?.name || 'Acme Technologies'}
              </Link>
              <ChevronRight className="w-3.5 h-3.5 text-slate-600 shrink-0" />
              <span className="text-slate-100 font-medium truncate">
                {BREADCRUMB_MAP[segments[0] || ''] || 'Overview'}
              </span>
              {segments[1] && (
                <>
                  <ChevronRight className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                  <span className="text-slate-400 font-mono text-[11px] truncate">
                    {segments[1].slice(0, 12)}
                  </span>
                </>
              )}
            </nav>
          </div>

          <div className="flex items-center gap-2.5">
            {IS_STATIC_PAGES && (
              <span
                title="Running in browser-local GitHub Pages preview mode"
                className="hidden xl:inline-flex items-center px-2 py-1 rounded-md bg-amber-500/10 border border-amber-500/20 text-[11px] font-medium text-amber-300"
              >
                Static Preview
              </span>
            )}
            {/* Global Search / Command Palette trigger */}
            <button
              onClick={() => setCommandOpen(true)}
              className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#111827] hover:bg-[#151E2D] border border-slate-800 text-xs text-slate-400 transition-colors w-52 justify-between"
            >
              <span className="flex items-center gap-2">
                <Search className="w-3.5 h-3.5" />
                <span>Search ContextOS...</span>
              </span>
              <kbd className="px-1.5 py-0.5 text-[10px] font-mono bg-[#080B12] border border-slate-700 rounded">
                ⌘K
              </kbd>
            </button>

            {/* Environment Selector */}
            <div className="hidden md:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#111827] border border-slate-800 text-xs">
              <span
                className={`w-2 h-2 rounded-full ${
                  environment === 'production'
                    ? 'bg-emerald-400'
                    : environment === 'staging'
                    ? 'bg-amber-400'
                    : 'bg-cyan-400'
                }`}
              />
              <select
                value={environment}
                onChange={(e) => setEnvironment(e.target.value as any)}
                className="bg-transparent text-slate-200 focus:outline-none text-xs cursor-pointer"
              >
                <option value="production" className="bg-[#111827]">
                  Production
                </option>
                <option value="staging" className="bg-[#111827]">
                  Staging
                </option>
                <option value="development" className="bg-[#111827]">
                  Development
                </option>
              </select>
            </div>

            {/* Notification Bell */}
            <div className="relative">
              <button
                onClick={() => {
                  setNotifOpen((n) => !n);
                  loadNotifications();
                }}
                className="relative p-2 rounded-lg bg-[#111827] hover:bg-[#151E2D] border border-slate-800 text-slate-300"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-[#3B82F6] text-[10px] font-bold text-white flex items-center justify-center">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 bg-[#111827] border border-slate-800 rounded-xl shadow-2xl z-40 overflow-hidden">
                  <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-slate-800">
                    <span className="text-xs font-semibold text-slate-200">Notifications</span>
                    <button
                      onClick={handleMarkRead}
                      className="text-[11px] text-[#3B82F6] hover:underline"
                    >
                      Mark all read
                    </button>
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-slate-800/60">
                    {notifications.length === 0 ? (
                      <div className="p-4 text-xs text-slate-400 text-center">All caught up.</div>
                    ) : (
                      notifications.map((n) => (
                        <button
                          key={n.id}
                          onClick={() => {
                            setNotifOpen(false);
                            navigate(n.link_path || '/governance');
                          }}
                          className="w-full text-left px-3.5 py-2.5 hover:bg-[#151E2D] transition-colors"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-medium text-slate-100 truncate">
                              {n.title}
                            </span>
                            {!n.is_read && (
                              <span className="w-1.5 h-1.5 rounded-full bg-[#3B82F6] shrink-0" />
                            )}
                          </div>
                          <p className="text-[11px] text-slate-400 mt-0.5 line-clamp-2">
                            {n.message}
                          </p>
                          <span className="text-[10px] text-slate-500 mt-1 block">
                            {formatRelativeTime(n.created_at)}
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* User Avatar Dropdown */}
            <div className="relative">
              <button
                onClick={() => setUserMenuOpen((u) => !u)}
                className="flex items-center gap-2 pl-1.5 pr-2.5 py-1 rounded-lg bg-[#111827] hover:bg-[#151E2D] border border-slate-800"
              >
                <div className="w-6 h-6 rounded-md bg-gradient-to-br from-[#3B82F6] to-[#8B5CF6] text-[11px] font-semibold text-white flex items-center justify-center">
                  {user?.avatar_initials || 'SR'}
                </div>
                <span className="hidden sm:inline text-xs font-medium text-slate-200">
                  {user?.full_name || 'Sravya'}
                </span>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
              </button>

              {userMenuOpen && (
                <div className="absolute right-0 mt-2 w-56 bg-[#111827] border border-slate-800 rounded-xl shadow-2xl z-40 p-1.5">
                  <div className="px-2.5 py-2 border-b border-slate-800 mb-1">
                    <div className="text-xs font-medium text-slate-100">{user?.full_name}</div>
                    <div className="text-[11px] text-slate-400 truncate">{user?.email}</div>
                  </div>
                  <button
                    onClick={() => {
                      setUserMenuOpen(false);
                      navigate('/settings');
                    }}
                    className="w-full text-left px-2.5 py-1.5 text-xs text-slate-300 hover:bg-[#151E2D] rounded-md flex items-center gap-2"
                  >
                    <Settings className="w-3.5 h-3.5" />
                    Workspace Settings
                  </button>
                  <button
                    onClick={() => {
                      setUserMenuOpen(false);
                      logout();
                    }}
                    className="w-full text-left px-2.5 py-1.5 text-xs text-rose-400 hover:bg-[#151E2D] rounded-md flex items-center gap-2"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Sign Out
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Page Content */}
        <main className={isFullCanvas ? 'flex-1 min-h-0 flex flex-col' : 'flex-1 p-4 lg:p-6 max-w-[1480px] w-full mx-auto'}>
          {children}
        </main>
      </div>

      {/* Create Organization Modal */}
      <Modal
        open={createOrgOpen}
        onClose={() => setCreateOrgOpen(false)}
        title="Create Organization Workspace"
        subtitle="Organizations isolate agents, context collections, traces, and RBAC policies."
        maxWidth="max-w-md"
      >
        <form onSubmit={handleCreateOrg} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              Organization Name
            </label>
            <input
              required
              value={newOrgName}
              onChange={(e) => setNewOrgName(e.target.value)}
              placeholder="e.g., GlobalFin AI Platform"
              className="w-full px-3 py-2 rounded-lg bg-[#080B12] border border-slate-700 text-sm text-slate-100 focus:outline-none focus:border-[#3B82F6]"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" type="button" onClick={() => setCreateOrgOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Create Workspace</Button>
          </div>
        </form>
      </Modal>

      <CommandPalette />
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
};
