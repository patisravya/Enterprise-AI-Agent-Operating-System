import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  Bot,
  Database,
  DollarSign,
  FlaskConical,
  GitBranch,
  LayoutDashboard,
  MessageSquare,
  Search,
  Settings,
  ShieldCheck,
  Wrench,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { apiFetch } from '../../lib/api';

const PAGES = [
  { label: 'Overview Dashboard', path: '/', icon: LayoutDashboard, group: 'Navigation' },
  { label: 'AI Assistant', path: '/assistant', icon: MessageSquare, group: 'Navigation' },
  { label: 'Agent Registry', path: '/agents', icon: Bot, group: 'Navigation' },
  { label: 'Context Hub', path: '/context', icon: Database, group: 'Navigation' },
  { label: 'Workflow Studio', path: '/workflows', icon: GitBranch, group: 'Navigation' },
  { label: 'Tool Registry', path: '/tools', icon: Wrench, group: 'Navigation' },
  { label: 'Execution Traces', path: '/traces', icon: Activity, group: 'Navigation' },
  { label: 'Evaluations', path: '/evaluations', icon: FlaskConical, group: 'Navigation' },
  { label: 'Cost Analytics', path: '/costs', icon: DollarSign, group: 'Navigation' },
  { label: 'Governance Center', path: '/governance', icon: ShieldCheck, group: 'Navigation' },
  { label: 'Settings', path: '/settings', icon: Settings, group: 'Navigation' },
];

export const CommandPalette: React.FC = () => {
  const { commandOpen, setCommandOpen } = useApp();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [agents, setAgents] = useState<{ id: string; name: string; agent_type: string }[]>([]);

  useEffect(() => {
    if (!commandOpen) return;
    setQuery('');
    apiFetch<{ id: string; name: string; agent_type: string }[]>('/agents')
      .then(setAgents)
      .catch(() => {});
  }, [commandOpen]);

  if (!commandOpen) return null;

  const q = query.toLowerCase();
  const filteredPages = PAGES.filter((p) => p.label.toLowerCase().includes(q));
  const filteredAgents = agents.filter(
    (a) => a.name.toLowerCase().includes(q) || a.agent_type.toLowerCase().includes(q)
  );

  const go = (path: string) => {
    setCommandOpen(false);
    navigate(path);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[14vh] px-4 bg-black/70 backdrop-blur-sm"
      onClick={() => setCommandOpen(false)}
    >
      <div
        className="w-full max-w-xl bg-[#111827] border border-slate-700/80 rounded-xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-800">
          <Search className="w-4 h-4 text-slate-400" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to module, agent, trace, or context..."
            className="flex-1 bg-transparent text-sm text-slate-100 placeholder-slate-500 focus:outline-none"
          />
          <kbd className="px-1.5 py-0.5 text-[10px] font-mono bg-[#151E2D] text-slate-400 border border-slate-700 rounded">
            ESC
          </kbd>
        </div>
        <div className="max-h-80 overflow-y-auto p-2 space-y-2">
          {filteredAgents.length > 0 && (
            <div>
              <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Agents
              </div>
              {filteredAgents.map((a) => (
                <button
                  key={a.id}
                  onClick={() => go(`/agents/${a.id}`)}
                  className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm text-slate-200 hover:bg-[#1B2638] transition-colors"
                >
                  <span className="flex items-center gap-2.5">
                    <Bot className="w-4 h-4 text-[#3B82F6]" />
                    {a.name}
                  </span>
                  <span className="text-xs text-slate-400">{a.agent_type}</span>
                </button>
              ))}
            </div>
          )}
          <div>
            <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              Platform Modules
            </div>
            {filteredPages.map((p) => {
              const Icon = p.icon;
              return (
                <button
                  key={p.path}
                  onClick={() => go(p.path)}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm text-slate-200 hover:bg-[#1B2638] transition-colors"
                >
                  <Icon className="w-4 h-4 text-slate-400" />
                  <span>{p.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
