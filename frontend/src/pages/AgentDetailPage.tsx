import React, { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Bot, Play, RotateCcw, Save, Shield, Wrench } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiFetch, formatCurrency, formatDuration, formatRelativeTime } from '../lib/api';
import { Badge, Button, Card, Modal, Skeleton, Tabs, statusTone } from '../components/ui/Primitives';

interface AgentDetail {
  id: string;
  name: string;
  description: string;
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
  tools: { id: string; name: string; protocol: string; status: string }[];
  tool_ids: string[];
  versions: {
    id: string;
    version: string;
    changelog: string;
    config_snapshot: Record<string, any>;
    created_by: string;
    created_at: string;
  }[];
  executions: {
    id: string;
    input_prompt: string;
    status: string;
    duration_ms: number;
    total_tokens: number;
    estimated_cost: number;
    inference_mode: string;
    created_at: string;
  }[];
}

export const AgentDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { pushToast, environment } = useApp();

  const [tab, setTab] = useState('overview');
  const [sysPrompt, setSysPrompt] = useState('');
  const [temp, setTemp] = useState(0.2);
  const [maxTok, setMaxTok] = useState(2048);
  const [modelName, setModelName] = useState('');
  const [selectedTools, setSelectedTools] = useState<string[]>([]);
  const [selectedCollections, setSelectedCollections] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  // Execute modal
  const [runOpen, setRunOpen] = useState(false);
  const [prompt, setPrompt] = useState('What is the PTO carryover policy and are there any conflicts?');
  const [running, setRunning] = useState(false);
  const [runResult, setRunResult] = useState<any>(null);

  const { data: agent, isLoading } = useQuery({
    queryKey: ['agent', id],
    queryFn: () => apiFetch<AgentDetail>(`/agents/${id}`),
    enabled: !!id,
  });

  const { data: allTools = [] } = useQuery({
    queryKey: ['tools'],
    queryFn: () => apiFetch<{ id: string; name: string; protocol: string; category: string }[]>('/tools'),
  });

  const { data: allCollections = [] } = useQuery({
    queryKey: ['collections'],
    queryFn: () => apiFetch<{ id: string; name: string; access_level: string }[]>('/context/collections'),
  });

  useEffect(() => {
    if (agent) {
      setSysPrompt(agent.system_prompt);
      setTemp(agent.temperature);
      setMaxTok(agent.max_tokens);
      setModelName(agent.model_name);
      setSelectedTools(agent.tool_ids || []);
      setSelectedCollections(agent.context_permissions || []);
    }
  }, [agent]);

  const handleSaveConfig = async (changelog = 'Configuration updated via Agent Studio') => {
    if (!agent) return;
    setSaving(true);
    try {
      await apiFetch(`/agents/${agent.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          system_prompt: sysPrompt,
          temperature: temp,
          max_tokens: maxTok,
          model_name: modelName,
          tool_ids: selectedTools,
          context_permissions: selectedCollections,
          changelog,
        }),
      });
      pushToast('Agent updated and new version snapshot created', 'success');
      queryClient.invalidateQueries({ queryKey: ['agent', id] });
    } catch (err: any) {
      pushToast(err.message || 'Update failed', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleRestore = async (versionId: string, verLabel: string) => {
    if (!agent) return;
    await apiFetch(`/agents/${agent.id}/versions/${versionId}/restore`, { method: 'POST' });
    pushToast(`Restored configuration from ${verLabel}`, 'success');
    queryClient.invalidateQueries({ queryKey: ['agent', id] });
  };

  const handleExecute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!agent) return;
    setRunning(true);
    setRunResult(null);
    try {
      const res = await apiFetch<any>(`/agents/${agent.id}/execute`, {
        method: 'POST',
        body: JSON.stringify({ prompt, use_tools: true, environment }),
      });
      setRunResult(res);
      queryClient.invalidateQueries({ queryKey: ['agent', id] });
      pushToast(`Execution ${res.status}`, res.status === 'completed' ? 'success' : 'error');
    } catch (err: any) {
      pushToast(err.message || 'Execution failed', 'error');
    } finally {
      setRunning(false);
    }
  };

  if (isLoading || !agent) {
    return <Skeleton className="h-96" />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <button
            onClick={() => navigate('/agents')}
            className="p-2 rounded-lg bg-[#111827] border border-slate-800 text-slate-400 hover:text-slate-100"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-xl font-semibold text-slate-50">{agent.name}</h1>
              <Badge tone={statusTone(agent.status)} dot>
                {agent.status}
              </Badge>
              <span className="text-xs font-mono px-2 py-0.5 rounded bg-[#151E2D] text-slate-300">
                {agent.version}
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">{agent.description}</p>
          </div>
        </div>

        <Button onClick={() => setRunOpen(true)}>
          <Play className="w-4 h-4" />
          Execute Agent
        </Button>
      </div>

      <Tabs
        active={tab}
        onChange={setTab}
        tabs={[
          { id: 'overview', label: 'Overview' },
          { id: 'configuration', label: 'Configuration' },
          { id: 'tools', label: 'Tools', count: agent.tools.length },
          { id: 'permissions', label: 'Permissions', count: agent.context_permissions.length },
          { id: 'versions', label: 'Versions', count: agent.versions.length },
          { id: 'history', label: 'Execution History', count: agent.executions.length },
        ]}
      />

      {tab === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <Card className="p-5 lg:col-span-2 space-y-4">
            <h3 className="text-sm font-semibold text-slate-100">System Instructions</h3>
            <pre className="p-3.5 rounded-lg bg-[#080B12] border border-slate-800 text-xs font-mono text-slate-300 whitespace-pre-wrap">
              {agent.system_prompt}
            </pre>
            <div>
              <h4 className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">
                Capabilities
              </h4>
              <div className="flex flex-wrap gap-2">
                {agent.capabilities.map((cap) => (
                  <Badge key={cap} tone="info">
                    {cap}
                  </Badge>
                ))}
              </div>
            </div>
          </Card>

          <Card className="p-5 space-y-3 text-xs">
            <h3 className="text-sm font-semibold text-slate-100">Runtime Profile</h3>
            <div className="flex justify-between py-1.5 border-b border-slate-800/70">
              <span className="text-slate-400">Provider</span>
              <span className="text-slate-200 font-medium">{agent.model_provider}</span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-slate-800/70">
              <span className="text-slate-400">Model</span>
              <span className="text-slate-200 font-mono text-[11px]">{agent.model_name}</span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-slate-800/70">
              <span className="text-slate-400">Temperature</span>
              <span className="text-slate-200 tabular-nums">{agent.temperature}</span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-slate-800/70">
              <span className="text-slate-400">Max Tokens</span>
              <span className="text-slate-200 tabular-nums">{agent.max_tokens}</span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-slate-800/70">
              <span className="text-slate-400">Total Executions</span>
              <span className="text-slate-200 tabular-nums">{agent.execution_count}</span>
            </div>
            <div className="flex justify-between py-1.5">
              <span className="text-slate-400">Success Rate</span>
              <span className="text-emerald-400 font-semibold tabular-nums">{agent.success_rate}%</span>
            </div>
          </Card>
        </div>
      )}

      {tab === 'configuration' && (
        <Card className="p-5 space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-slate-300 font-medium mb-1">Model</label>
              <input
                value={modelName}
                onChange={(e) => setModelName(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[#080B12] border border-slate-700 text-slate-100 font-mono"
              />
            </div>
            <div>
              <label className="block text-slate-300 font-medium mb-1">Temperature</label>
              <input
                type="number"
                step="0.05"
                value={temp}
                onChange={(e) => setTemp(parseFloat(e.target.value))}
                className="w-full px-3 py-2 rounded-lg bg-[#080B12] border border-slate-700 text-slate-100"
              />
            </div>
            <div>
              <label className="block text-slate-300 font-medium mb-1">Max Tokens</label>
              <input
                type="number"
                value={maxTok}
                onChange={(e) => setMaxTok(parseInt(e.target.value, 10))}
                className="w-full px-3 py-2 rounded-lg bg-[#080B12] border border-slate-700 text-slate-100"
              />
            </div>
          </div>
          <div>
            <label className="block text-slate-300 font-medium mb-1">System Prompt</label>
            <textarea
              rows={5}
              value={sysPrompt}
              onChange={(e) => setSysPrompt(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#080B12] border border-slate-700 text-slate-100 font-mono text-[11px]"
            />
          </div>
          <div className="flex justify-end">
            <Button onClick={() => handleSaveConfig('Updated model & prompt settings')} disabled={saving}>
              <Save className="w-4 h-4" />
              {saving ? 'Saving Version...' : 'Save as New Version'}
            </Button>
          </div>
        </Card>
      )}

      {tab === 'tools' && (
        <Card className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">Authorized Tool Assignments</h3>
              <p className="text-xs text-slate-400">
                Agents can only invoke tools explicitly assigned here.
              </p>
            </div>
            <Button size="sm" onClick={() => handleSaveConfig('Updated tool assignments')} disabled={saving}>
              <Save className="w-3.5 h-3.5" /> Save Tools
            </Button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {allTools.map((t) => {
              const checked = selectedTools.includes(t.id);
              return (
                <label
                  key={t.id}
                  className={`p-3.5 rounded-xl border cursor-pointer transition-colors flex items-start gap-3 ${
                    checked
                      ? 'bg-[#3B82F6]/10 border-[#3B82F6]/40'
                      : 'bg-[#080B12] border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) =>
                      setSelectedTools((prev) =>
                        e.target.checked ? [...prev, t.id] : prev.filter((x) => x !== t.id)
                      )
                    }
                    className="mt-1"
                  />
                  <div>
                    <div className="text-xs font-semibold text-slate-100 flex items-center gap-1.5">
                      <Wrench className="w-3.5 h-3.5 text-[#22D3EE]" />
                      {t.name}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      {t.category} · {t.protocol.toUpperCase()}
                    </div>
                  </div>
                </label>
              );
            })}
          </div>
        </Card>
      )}

      {tab === 'permissions' && (
        <Card className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">Context Collection Access Control</h3>
              <p className="text-xs text-slate-400">
                Unauthorized collection queries are blocked and logged in Governance Center.
              </p>
            </div>
            <Button size="sm" onClick={() => handleSaveConfig('Updated context permissions')} disabled={saving}>
              <Save className="w-3.5 h-3.5" /> Save Permissions
            </Button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {allCollections.map((c) => {
              const checked = selectedCollections.includes(c.id);
              return (
                <label
                  key={c.id}
                  className={`p-3.5 rounded-xl border cursor-pointer flex items-center justify-between ${
                    checked ? 'bg-emerald-500/10 border-emerald-500/30' : 'bg-[#080B12] border-slate-800'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) =>
                        setSelectedCollections((prev) =>
                          e.target.checked ? [...prev, c.id] : prev.filter((x) => x !== c.id)
                        )
                      }
                    />
                    <div>
                      <div className="text-xs font-semibold text-slate-100">{c.name}</div>
                      <div className="text-[11px] text-slate-400 capitalize">{c.access_level} access</div>
                    </div>
                  </div>
                  <Shield className="w-4 h-4 text-slate-400" />
                </label>
              );
            })}
          </div>
        </Card>
      )}

      {tab === 'versions' && (
        <div className="space-y-3">
          {agent.versions.map((v) => (
            <Card key={v.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-mono font-semibold text-[#22D3EE]">{v.version}</span>
                  {v.version === agent.version && <Badge tone="success">Active</Badge>}
                  <span className="text-xs text-slate-400">by {v.created_by}</span>
                  <span className="text-[11px] text-slate-500">{formatRelativeTime(v.created_at)}</span>
                </div>
                <p className="text-xs text-slate-200">{v.changelog}</p>
                <div className="text-[11px] font-mono text-slate-400">
                  model={v.config_snapshot.model_name} · temp={v.config_snapshot.temperature} · max_tokens={v.config_snapshot.max_tokens}
                </div>
              </div>
              {v.version !== agent.version && (
                <Button variant="secondary" size="sm" onClick={() => handleRestore(v.id, v.version)}>
                  <RotateCcw className="w-3.5 h-3.5" /> Restore Version
                </Button>
              )}
            </Card>
          ))}
        </div>
      )}

      {tab === 'history' && (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#0B1019] text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Execution ID</th>
                  <th className="px-4 py-2.5 font-medium">Prompt</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                  <th className="px-4 py-2.5 font-medium text-right">Tokens</th>
                  <th className="px-4 py-2.5 font-medium text-right">Cost</th>
                  <th className="px-4 py-2.5 font-medium text-right">Duration</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {agent.executions.map((ex) => (
                  <tr
                    key={ex.id}
                    onClick={() => navigate(`/traces/${ex.id}`)}
                    className="hover:bg-[#151E2D] cursor-pointer"
                  >
                    <td className="px-4 py-2.5 font-mono text-[#22D3EE]">{ex.id.slice(0, 8)}</td>
                    <td className="px-4 py-2.5 text-slate-200 max-w-md truncate">{ex.input_prompt}</td>
                    <td className="px-4 py-2.5">
                      <Badge tone={statusTone(ex.status)} dot>
                        {ex.status}
                      </Badge>
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-slate-300">{ex.total_tokens}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-slate-300">
                      {formatCurrency(ex.estimated_cost)}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-slate-300">
                      {formatDuration(ex.duration_ms)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Execute Agent Modal */}
      <Modal
        open={runOpen}
        onClose={() => setRunOpen(false)}
        title={`Execute ${agent.name}`}
        subtitle="Runs Context Hub RAG retrieval, authorized tools, NVIDIA/Demo inference, and records an OpenTelemetry trace."
      >
        <form onSubmit={handleExecute} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">Prompt</label>
            <textarea
              rows={3}
              required
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#080B12] border border-slate-700 text-xs text-slate-100"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setRunOpen(false)}>
              Close
            </Button>
            <Button type="submit" disabled={running}>
              <Bot className="w-3.5 h-3.5" />
              {running ? 'Executing...' : 'Run Agent'}
            </Button>
          </div>
        </form>

        {runResult && (
          <div className="mt-4 pt-4 border-t border-slate-800 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <div className="flex items-center gap-2">
                <Badge tone={statusTone(runResult.status)} dot>
                  {runResult.status}
                </Badge>
                {runResult.inference_mode !== 'nvidia_live' && (
                  <Badge tone="warning">Demo Mode</Badge>
                )}
              </div>
              <button
                onClick={() => {
                  setRunOpen(false);
                  navigate(`/traces/${runResult.execution_id}`);
                }}
                className="text-[#22D3EE] hover:underline font-medium"
              >
                Inspect Trace →
              </button>
            </div>
            <pre className="p-3 rounded-lg bg-[#080B12] border border-slate-800 text-xs text-slate-200 whitespace-pre-wrap max-h-60 overflow-y-auto">
              {runResult.final_output || runResult.error_message}
            </pre>
            <div className="text-[11px] text-slate-400 flex gap-4 tabular-nums">
              <span>Tokens: {runResult.total_tokens}</span>
              <span>Cost: {formatCurrency(runResult.estimated_cost)}</span>
              <span>Latency: {formatDuration(runResult.duration_ms)}</span>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
