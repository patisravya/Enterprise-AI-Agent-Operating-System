import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, Building2, Cpu, Key, Lock, Plus, Shield, Trash2, Users, Webhook } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiFetch, formatRelativeTime } from '../lib/api';
import { Badge, Button, Card, Modal } from '../components/ui/Primitives';

const SECTIONS = [
  { id: 'general', label: 'General', icon: Building2 },
  { id: 'organization', label: 'Organization', icon: Building2 },
  { id: 'team', label: 'Team Members', icon: Users },
  { id: 'roles', label: 'Roles & Permissions', icon: Shield },
  { id: 'keys', label: 'API Keys', icon: Key },
  { id: 'providers', label: 'Model Providers & Pricing', icon: Cpu },
  { id: 'integrations', label: 'Integrations', icon: Webhook },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'security', label: 'Security', icon: Lock },
];

export const SettingsPage: React.FC = () => {
  const { activeOrg, pushToast } = useApp();
  const queryClient = useQueryClient();

  const [section, setSection] = useState('general');
  const [keyModalOpen, setKeyModalOpen] = useState(false);
  const [keyName, setKeyName] = useState('');
  const [keyScope, setKeyScope] = useState('full_access');
  const [createdSecret, setCreatedSecret] = useState('');

  const { data } = useQuery({
    queryKey: ['settings-summary', activeOrg?.id],
    queryFn: () => apiFetch<any>('/settings/summary'),
    enabled: !!activeOrg,
  });

  const handleCreateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await apiFetch<any>('/settings/api-keys', {
      method: 'POST',
      body: JSON.stringify({ name: keyName, scope: keyScope }),
    });
    setCreatedSecret(res.secret_once);
    setKeyName('');
    queryClient.invalidateQueries({ queryKey: ['settings-summary'] });
    pushToast('API key generated — copy it now; it will not be shown again.', 'success');
  };

  const handleRevokeKey = async (id: string) => {
    await apiFetch(`/settings/api-keys/${id}`, { method: 'DELETE' });
    pushToast('API key revoked', 'warning');
    queryClient.invalidateQueries({ queryKey: ['settings-summary'] });
  };

  const handleUpdatePricing = async (p: any, inputCost: number, outputCost: number) => {
    await apiFetch('/settings/pricing', {
      method: 'PUT',
      body: JSON.stringify({
        provider: p.provider,
        model_name: p.model_name,
        input_cost_per_1k: inputCost,
        output_cost_per_1k: outputCost,
      }),
    });
    pushToast(`Updated pricing for ${p.model_name}`, 'success');
    queryClient.invalidateQueries({ queryKey: ['settings-summary'] });
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-50 tracking-tight">Settings</h1>
        <p className="text-sm text-slate-400 mt-0.5">
          Manage organization configuration, RBAC roles, masked API keys, and NVIDIA NIM pricing.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
        <Card className="p-2 h-fit space-y-0.5">
          {SECTIONS.map((s) => {
            const Icon = s.icon;
            return (
              <button
                key={s.id}
                onClick={() => setSection(s.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
                  section === s.id
                    ? 'bg-[#3B82F6]/15 text-[#3B82F6]'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-[#151E2D]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{s.label}</span>
              </button>
            );
          })}
        </Card>

        <div className="lg:col-span-3 space-y-4">
          {(section === 'general' || section === 'organization') && (
            <Card className="p-5 space-y-4 text-xs">
              <h2 className="text-sm font-semibold text-slate-100">Organization Profile</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-slate-400 mb-1">Organization Name</label>
                  <input
                    readOnly
                    value={data?.organization?.name || ''}
                    className="w-full px-3 py-2 rounded-lg bg-[#080B12] border border-slate-800 text-slate-200"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Workspace Slug</label>
                  <input
                    readOnly
                    value={data?.organization?.slug || ''}
                    className="w-full px-3 py-2 rounded-lg bg-[#080B12] border border-slate-800 text-slate-400 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Plan Tier</label>
                  <input
                    readOnly
                    value={data?.organization?.plan || 'enterprise'}
                    className="w-full px-3 py-2 rounded-lg bg-[#080B12] border border-slate-800 text-slate-200 uppercase"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Default Environment</label>
                  <input
                    readOnly
                    value={data?.organization?.environment || 'production'}
                    className="w-full px-3 py-2 rounded-lg bg-[#080B12] border border-slate-800 text-slate-200"
                  />
                </div>
              </div>
            </Card>
          )}

          {section === 'team' && (
            <Card className="overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-800">
                <h2 className="text-sm font-semibold text-slate-100">Team Members</h2>
              </div>
              <table className="w-full text-left text-xs">
                <thead className="bg-[#0B1019] text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="px-4 py-3">Member</th>
                    <th className="px-4 py-3">Email</th>
                    <th className="px-4 py-3">RBAC Role</th>
                    <th className="px-4 py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {(data?.team_members || []).map((m: any) => (
                    <tr key={m.id}>
                      <td className="px-4 py-3 font-medium text-slate-100">{m.full_name}</td>
                      <td className="px-4 py-3 text-slate-400">{m.email}</td>
                      <td className="px-4 py-3">
                        <Badge tone="info">{m.role_name}</Badge>
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone="success" dot>
                          {m.status}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          )}

          {section === 'roles' && (
            <Card className="p-5 space-y-3">
              <h2 className="text-sm font-semibold text-slate-100">Roles & Permissions</h2>
              {(data?.roles || []).map((r: any) => (
                <div key={r.name} className="p-3.5 rounded-lg bg-[#080B12] border border-slate-800">
                  <div className="text-xs font-semibold text-slate-100 mb-2">{r.name}</div>
                  <div className="flex flex-wrap gap-1.5">
                    {r.permissions.map((p: string) => (
                      <Badge key={p}>{p}</Badge>
                    ))}
                  </div>
                </div>
              ))}
            </Card>
          )}

          {section === 'keys' && (
            <Card className="p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-slate-100">Organization API Keys</h2>
                  <p className="text-xs text-slate-400">
                    Complete API keys are hashed and never exposed again after initial creation.
                  </p>
                </div>
                <Button
                  size="sm"
                  onClick={() => {
                    setCreatedSecret('');
                    setKeyModalOpen(true);
                  }}
                >
                  <Plus className="w-3.5 h-3.5" /> Create API Key
                </Button>
              </div>
              <div className="divide-y divide-slate-800/60">
                {(data?.api_keys || []).map((k: any) => (
                  <div key={k.id} className="py-3 flex items-center justify-between text-xs">
                    <div>
                      <div className="font-medium text-slate-100">{k.name}</div>
                      <div className="font-mono text-[11px] text-slate-400 mt-0.5">{k.masked_key}</div>
                    </div>
                    <div className="flex items-center gap-3">
                      <Badge tone="neutral">{k.scope}</Badge>
                      <span className="text-slate-500">{formatRelativeTime(k.created_at)}</span>
                      <button
                        onClick={() => handleRevokeKey(k.id)}
                        className="p-1.5 rounded hover:bg-rose-500/10 text-slate-400 hover:text-rose-400"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          )}

          {section === 'providers' && (
            <div className="space-y-4">
              <Card className="p-5 space-y-3 text-xs">
                <h2 className="text-sm font-semibold text-slate-100">LLM Inference Providers</h2>
                {(data?.providers || []).map((prov: any) => (
                  <div
                    key={prov.name}
                    className="p-4 rounded-xl bg-[#080B12] border border-slate-800 flex items-center justify-between"
                  >
                    <div>
                      <div className="text-sm font-semibold text-slate-100">{prov.name}</div>
                      <div className="text-slate-400 font-mono text-[11px] mt-0.5">{prov.base_url}</div>
                      <div className="text-slate-400 mt-1">Default Model: {prov.default_model}</div>
                    </div>
                    <Badge tone={prov.configured ? 'success' : 'warning'} dot>
                      {prov.mode}
                    </Badge>
                  </div>
                ))}
              </Card>

              <Card className="p-5 space-y-3 text-xs">
                <h2 className="text-sm font-semibold text-slate-100">Configurable Model Pricing (USD / 1K Tokens)</h2>
                <div className="space-y-2">
                  {(data?.model_pricing || []).map((mp: any) => (
                    <div
                      key={mp.id}
                      className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-lg bg-[#080B12] border border-slate-800"
                    >
                      <span className="font-mono text-slate-200">{mp.model_name}</span>
                      <div className="flex items-center gap-3 tabular-nums">
                        <span className="text-slate-400">Input: ${mp.input_cost_per_1k}</span>
                        <span className="text-slate-400">Output: ${mp.output_cost_per_1k}</span>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() =>
                            handleUpdatePricing(mp, mp.input_cost_per_1k, mp.output_cost_per_1k)
                          }
                        >
                          Verify Rate
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              </Card>
            </div>
          )}

          {(section === 'integrations' || section === 'notifications' || section === 'security') && (
            <Card className="p-5 space-y-3 text-xs">
              <h2 className="text-sm font-semibold text-slate-100 capitalize">{section} Configuration</h2>
              <div className="p-4 rounded-lg bg-[#080B12] border border-slate-800 space-y-2 text-slate-300">
                <div className="flex items-center justify-between">
                  <span>OpenTelemetry Trace Exporter</span>
                  <Badge tone="success" dot>Active</Badge>
                </div>
                <div className="flex items-center justify-between">
                  <span>ChromaDB Persistent Vector Store</span>
                  <Badge tone="success" dot>Connected</Badge>
                </div>
                <div className="flex items-center justify-between">
                  <span>JWT Organization Isolation & RBAC</span>
                  <Badge tone="success" dot>Enforced</Badge>
                </div>
              </div>
            </Card>
          )}
        </div>
      </div>

      <Modal open={keyModalOpen} onClose={() => setKeyModalOpen(false)} title="Create Organization API Key">
        {createdSecret ? (
          <div className="space-y-4 text-xs">
            <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-300">
              Copy this API key now. For your security, it will never be displayed again.
            </div>
            <pre className="p-3 rounded-lg bg-[#080B12] border border-slate-700 font-mono text-slate-100 select-all">
              {createdSecret}
            </pre>
            <div className="flex justify-end">
              <Button onClick={() => setKeyModalOpen(false)}>Done</Button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleCreateKey} className="space-y-3 text-xs">
            <div>
              <label className="block text-slate-300 mb-1">Key Name</label>
              <input
                required
                value={keyName}
                onChange={(e) => setKeyName(e.target.value)}
                placeholder="Production Orchestration Key"
                className="w-full px-3 py-2 rounded-lg bg-[#080B12] border border-slate-700 text-slate-100"
              />
            </div>
            <div>
              <label className="block text-slate-300 mb-1">Permission Scope</label>
              <select
                value={keyScope}
                onChange={(e) => setKeyScope(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[#080B12] border border-slate-700 text-slate-100"
              >
                <option value="full_access">Full Access</option>
                <option value="agents:execute">Agents Execute Only</option>
                <option value="evaluations:write">Evaluations CI/CD</option>
              </select>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" type="button" onClick={() => setKeyModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit">Generate Key</Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};
