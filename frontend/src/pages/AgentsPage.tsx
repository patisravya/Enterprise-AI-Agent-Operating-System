import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  Bot,
  LayoutGrid,
  List,
  MoreVertical,
  Play,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiFetch, formatRelativeTime } from '../lib/api';
import { Badge, Button, Card, ConfirmDialog, EmptyState, Modal, Skeleton, statusTone } from '../components/ui/Primitives';

export interface AgentItem {
  id: string;
  name: string;
  description: string;
  objective?: string;
  agent_type: string;
  version: string;
  model_provider: string;
  model_name: string;
  system_prompt: string;
  temperature: number;
  max_tokens: number;
  capabilities: string[];
  context_permissions: string[];
  status: string;
  execution_count: number;
  success_rate: number;
  tools: { id: string; name: string }[];
  tool_ids: string[];
  last_execution_at: string | null;
}

const MODELS = [
  'nvidia/nemotron-3.5-lightning-30b-a3b',
  'nvidia/nemotron-3.5-bolt-e4b',
  'nvidia/nemotron-3.5-super-vl-120b-a12b',
  'nvidia/nemotron-3-ultra-550b-a55b',
  'mistralai/mistral-large-4-1t-a52b',
];

export const AgentsPage: React.FC = () => {
  const { activeOrg, pushToast, environment } = useApp();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sortBy, setSortBy] = useState<'name' | 'executions' | 'success'>('name');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  // Create form state
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [objective, setObjective] = useState('');
  const [agentType, setAgentType] = useState('People Ops');
  const [archiveTarget, setArchiveTarget] = useState<AgentItem | null>(null);
  const [modelName, setModelName] = useState(MODELS[0]);
  const [systemPrompt, setSystemPrompt] = useState('You are an enterprise AI agent grounded in Context Hub.');
  const [temperature, setTemperature] = useState(0.2);
  const [maxTokens, setMaxTokens] = useState(2048);
  const [selectedCollections, setSelectedCollections] = useState<string[]>([]);
  const [selectedTools, setSelectedTools] = useState<string[]>([]);
  const [capabilitiesInput, setCapabilitiesInput] = useState('Policy Retrieval, Grounded Synthesis');
  const [creating, setCreating] = useState(false);

  const { data: agents = [], isLoading } = useQuery({
    queryKey: ['agents', activeOrg?.id],
    queryFn: () => apiFetch<AgentItem[]>('/agents'),
    enabled: !!activeOrg,
  });

  const { data: collections = [] } = useQuery({
    queryKey: ['collections', activeOrg?.id],
    queryFn: () => apiFetch<{ id: string; name: string }[]>('/context/collections'),
    enabled: !!activeOrg,
  });

  const { data: tools = [] } = useQuery({
    queryKey: ['tools', activeOrg?.id],
    queryFn: () => apiFetch<{ id: string; name: string }[]>('/tools'),
    enabled: !!activeOrg,
  });

  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    return agents
      .filter((a) => {
        if (statusFilter !== 'all' && a.status !== statusFilter) return false;
        return (
          a.name.toLowerCase().includes(q) ||
          a.description.toLowerCase().includes(q) ||
          a.agent_type.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (sortBy === 'executions') return b.execution_count - a.execution_count;
        if (sortBy === 'success') return b.success_rate - a.success_rate;
        return a.name.localeCompare(b.name);
      });
  }, [agents, search, statusFilter, sortBy]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      const created = await apiFetch<AgentItem>('/agents', {
        method: 'POST',
        body: JSON.stringify({
          name,
          description,
          objective,
          agent_type: agentType,
          model_provider: 'NVIDIA',
          model_name: modelName,
          system_prompt: systemPrompt,
          temperature,
          max_tokens: maxTokens,
          capabilities: capabilitiesInput.split(',').map((s) => s.trim()).filter(Boolean),
          context_permissions: selectedCollections,
          tool_ids: selectedTools,
          environment,
        }),
      });
      pushToast(`Agent "${created.name}" registered`, 'success');
      queryClient.invalidateQueries({ queryKey: ['agents'] });
      setCreateOpen(false);
      setName('');
      setDescription('');
      setObjective('');
    } catch (err: any) {
      pushToast(err.message || 'Failed to register agent', 'error');
    } finally {
      setCreating(false);
    }
  };

  const toggleStatus = async (agent: AgentItem) => {
    const nextStatus = agent.status === 'active' ? 'inactive' : 'active';
    await apiFetch(`/agents/${agent.id}`, {
      method: 'PUT',
      body: JSON.stringify({ status: nextStatus, changelog: `Status changed to ${nextStatus}` }),
    });
    pushToast(`${agent.name} marked ${nextStatus}`, 'info');
    queryClient.invalidateQueries({ queryKey: ['agents'] });
    setMenuOpenId(null);
  };

  const archiveAgent = async (agent: AgentItem) => {
    await apiFetch(`/agents/${agent.id}`, { method: 'DELETE' });
    pushToast(`${agent.name} archived`, 'warning');
    queryClient.invalidateQueries({ queryKey: ['agents'] });
    setMenuOpenId(null);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-50 tracking-tight">Agent Registry</h1>
          <p className="text-sm text-slate-400 mt-0.5">
            Manage, version, and configure your enterprise AI agents.
          </p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="w-4 h-4" />
          Create Agent
        </Button>
      </div>

      {/* Filters & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search agents..."
              className="w-full pl-9 pr-3 py-2 rounded-lg bg-[#111827] border border-slate-800 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-[#3B82F6]"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 rounded-lg bg-[#111827] border border-slate-800 text-xs text-slate-200 focus:outline-none"
          >
            <option value="all">All Statuses</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as any)}
            className="px-3 py-2 rounded-lg bg-[#111827] border border-slate-800 text-xs text-slate-200 focus:outline-none"
          >
            <option value="name">Sort: Name</option>
            <option value="executions">Sort: Executions</option>
            <option value="success">Sort: Success Rate</option>
          </select>
        </div>

        <div className="flex items-center bg-[#111827] border border-slate-800 rounded-lg p-0.5">
          <button
            onClick={() => setViewMode('grid')}
            className={`p-1.5 rounded-md ${viewMode === 'grid' ? 'bg-[#1B2638] text-white' : 'text-slate-400'}`}
          >
            <LayoutGrid className="w-4 h-4" />
          </button>
          <button
            onClick={() => setViewMode('list')}
            className={`p-1.5 rounded-md ${viewMode === 'list' ? 'bg-[#1B2638] text-white' : 'text-slate-400'}`}
          >
            <List className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Listing */}
      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-52" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<Bot className="w-5 h-5" />}
          title="No agents match your filters"
          description="Adjust your search query or register a new enterprise AI agent."
          action={<Button onClick={() => setCreateOpen(true)}>+ Create Agent</Button>}
        />
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((ag) => (
            <Card key={ag.id} className="p-5 flex flex-col justify-between gap-4 relative">
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div
                    onClick={() => navigate(`/agents/${ag.id}`)}
                    className="flex items-center gap-3 cursor-pointer"
                  >
                    <div className="w-10 h-10 rounded-xl bg-[#151E2D] border border-slate-700/80 flex items-center justify-center text-[#3B82F6] shrink-0">
                      <Bot className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-sm font-semibold text-slate-100 hover:text-[#3B82F6] transition-colors">
                          {ag.name}
                        </h3>
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#151E2D] text-slate-400">
                          {ag.version}
                        </span>
                      </div>
                      <div className="text-xs text-slate-400">{ag.agent_type}</div>
                    </div>
                  </div>

                  <div className="relative">
                    <button
                      onClick={() => setMenuOpenId(menuOpenId === ag.id ? null : ag.id)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-[#151E2D]"
                    >
                      <MoreVertical className="w-4 h-4" />
                    </button>
                    {menuOpenId === ag.id && (
                      <div className="absolute right-0 mt-1 w-44 bg-[#151E2D] border border-slate-700 rounded-lg shadow-xl z-20 p-1 text-xs">
                        <button
                          onClick={() => navigate(`/agents/${ag.id}`)}
                          className="w-full text-left px-2.5 py-1.5 rounded hover:bg-[#1B2638] text-slate-200 flex items-center gap-2"
                        >
                          <Play className="w-3.5 h-3.5 text-[#22D3EE]" /> Configure & Run
                        </button>
                        <button
                          onClick={() => toggleStatus(ag)}
                          className="w-full text-left px-2.5 py-1.5 rounded hover:bg-[#1B2638] text-slate-200"
                        >
                          {ag.status === 'active' ? 'Deactivate Agent' : 'Activate Agent'}
                        </button>
                        <button
                          onClick={() => {
                            setArchiveTarget(ag);
                            setMenuOpenId(null);
                          }}
                          className="w-full text-left px-2.5 py-1.5 rounded hover:bg-[#1B2638] text-rose-400 flex items-center gap-2"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Archive Agent
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                <p className="text-xs text-slate-400 mt-3 line-clamp-2 leading-relaxed">
                  {ag.description}
                </p>

                <div className="flex flex-wrap items-center gap-1.5 mt-3">
                  <Badge tone={statusTone(ag.status)} dot>
                    {ag.status}
                  </Badge>
                  <Badge tone="info">{ag.model_provider}</Badge>
                  <span className="text-[11px] font-mono text-slate-400 truncate max-w-[160px]">
                    {ag.model_name}
                  </span>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-800/80 grid grid-cols-3 gap-2 text-xs">
                <div>
                  <div className="text-[10px] text-slate-500">Executions</div>
                  <div className="font-semibold text-slate-200 tabular-nums">{ag.execution_count}</div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-500">Success Rate</div>
                  <div className="font-semibold text-emerald-400 tabular-nums">{ag.success_rate}%</div>
                </div>
                <div className="text-right">
                  <div className="text-[10px] text-slate-500">Last Active</div>
                  <div className="text-slate-300">{formatRelativeTime(ag.last_execution_at)}</div>
                </div>
              </div>
            </Card>
          ))}
        </div>
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#0B1019] text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="px-4 py-3 font-medium">Agent</th>
                  <th className="px-4 py-3 font-medium">Type</th>
                  <th className="px-4 py-3 font-medium">Version</th>
                  <th className="px-4 py-3 font-medium">Model</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium text-right">Executions</th>
                  <th className="px-4 py-3 font-medium text-right">Success</th>
                  <th className="px-4 py-3 font-medium text-right">Last Active</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {filtered.map((ag) => (
                  <tr
                    key={ag.id}
                    onClick={() => navigate(`/agents/${ag.id}`)}
                    className="hover:bg-[#151E2D] cursor-pointer"
                  >
                    <td className="px-4 py-3 font-medium text-slate-100">{ag.name}</td>
                    <td className="px-4 py-3 text-slate-400">{ag.agent_type}</td>
                    <td className="px-4 py-3 font-mono text-slate-300">{ag.version}</td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-400">{ag.model_name}</td>
                    <td className="px-4 py-3">
                      <Badge tone={statusTone(ag.status)} dot>
                        {ag.status}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-200">{ag.execution_count}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-emerald-400">{ag.success_rate}%</td>
                    <td className="px-4 py-3 text-right text-slate-400">
                      {formatRelativeTime(ag.last_execution_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Create Agent Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Register Enterprise AI Agent"
        subtitle="Configure model inference, system instructions, context permissions, and authorized tools."
      >
        <form onSubmit={handleCreate} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-300 font-medium mb-1">Agent Name</label>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Compliance Auditor"
                className="w-full px-3 py-2 rounded-lg bg-[#080B12] border border-slate-700 text-slate-100"
              />
            </div>
            <div>
              <label className="block text-slate-300 font-medium mb-1">Agent Category</label>
              <input
                required
                value={agentType}
                onChange={(e) => setAgentType(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[#080B12] border border-slate-700 text-slate-100"
              />
            </div>
          </div>

          <div>
            <label className="block text-slate-300 font-medium mb-1">Description</label>
            <input
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Summarize responsibilities and business domain..."
              className="w-full px-3 py-2 rounded-lg bg-[#080B12] border border-slate-700 text-slate-100"
            />
          </div>

          <div>
            <label className="block text-slate-300 font-medium mb-1">Agent Objective / Purpose</label>
            <input
              value={objective}
              onChange={(e) => setObjective(e.target.value)}
              placeholder="e.g., Audit compliance policies and cite exact document sections"
              className="w-full px-3 py-2 rounded-lg bg-[#080B12] border border-slate-700 text-slate-100"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-slate-300 font-medium mb-1">Model Provider</label>
              <input
                disabled
                value="NVIDIA NIM"
                className="w-full px-3 py-2 rounded-lg bg-[#151E2D] border border-slate-800 text-slate-400"
              />
            </div>
            <div>
              <label className="block text-slate-300 font-medium mb-1">Model Selection</label>
              <select
                value={modelName}
                onChange={(e) => setModelName(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[#080B12] border border-slate-700 text-slate-100"
              >
                {MODELS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-slate-300 font-medium mb-1">Temp</label>
                <input
                  type="number"
                  step="0.05"
                  min="0"
                  max="1.5"
                  value={temperature}
                  onChange={(e) => setTemperature(parseFloat(e.target.value))}
                  className="w-full px-2.5 py-2 rounded-lg bg-[#080B12] border border-slate-700 text-slate-100"
                />
              </div>
              <div>
                <label className="block text-slate-300 font-medium mb-1">Max Tok</label>
                <input
                  type="number"
                  step="128"
                  min="256"
                  max="16384"
                  value={maxTokens}
                  onChange={(e) => setMaxTokens(parseInt(e.target.value, 10))}
                  className="w-full px-2.5 py-2 rounded-lg bg-[#080B12] border border-slate-700 text-slate-100"
                />
              </div>
            </div>
          </div>

          <div>
            <label className="block text-slate-300 font-medium mb-1">System Instructions</label>
            <textarea
              rows={3}
              value={systemPrompt}
              onChange={(e) => setSystemPrompt(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#080B12] border border-slate-700 text-slate-100 font-mono text-[11px]"
            />
          </div>

          <div>
            <label className="block text-slate-300 font-medium mb-1">Capabilities (comma-separated)</label>
            <input
              value={capabilitiesInput}
              onChange={(e) => setCapabilitiesInput(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#080B12] border border-slate-700 text-slate-100"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-300 font-medium mb-1.5">Context Permissions</label>
              <div className="space-y-1.5 bg-[#080B12] border border-slate-800 rounded-lg p-2.5 max-h-32 overflow-y-auto">
                {collections.map((c) => (
                  <label key={c.id} className="flex items-center gap-2 text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedCollections.includes(c.id)}
                      onChange={(e) =>
                        setSelectedCollections((prev) =>
                          e.target.checked ? [...prev, c.id] : prev.filter((id) => id !== c.id)
                        )
                      }
                    />
                    <span>{c.name}</span>
                  </label>
                ))}
              </div>
            </div>
            <div>
              <label className="block text-slate-300 font-medium mb-1.5">Tool Assignments</label>
              <div className="space-y-1.5 bg-[#080B12] border border-slate-800 rounded-lg p-2.5 max-h-32 overflow-y-auto">
                {tools.map((t) => (
                  <label key={t.id} className="flex items-center gap-2 text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedTools.includes(t.id)}
                      onChange={(e) =>
                        setSelectedTools((prev) =>
                          e.target.checked ? [...prev, t.id] : prev.filter((id) => id !== t.id)
                        )
                      }
                    />
                    <span>{t.name}</span>
                  </label>
                ))}
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" type="button" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={creating}>
              {creating ? 'Registering...' : 'Register Agent'}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={!!archiveTarget}
        title="Archive Agent"
        message={`Archive "${archiveTarget?.name}"? Archived agents cannot be executed by workflows.`}
        confirmLabel="Archive"
        onConfirm={() => {
          if (archiveTarget) archiveAgent(archiveTarget);
          setArchiveTarget(null);
        }}
        onCancel={() => setArchiveTarget(null)}
      />
    </div>
  );
};
