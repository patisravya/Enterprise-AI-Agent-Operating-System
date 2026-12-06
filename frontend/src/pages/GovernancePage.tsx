import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Check,
  Lock,
  Plus,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiFetch, formatRelativeTime } from '../lib/api';
import { Badge, Button, Card, Drawer, Modal, StatCard, Tabs, statusTone } from '../components/ui/Primitives';

export const GovernancePage: React.FC = () => {
  const { activeOrg, pushToast } = useApp();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState('approvals');
  const [selectedApproval, setSelectedApproval] = useState<any>(null);
  const [reviewerNote, setReviewerNote] = useState('');
  const [policyOpen, setPolicyOpen] = useState(false);
  const [polName, setPolName] = useState('');
  const [polDesc, setPolDesc] = useState('');
  const [polType, setPolType] = useState('Context Access');
  const [polEnf, setPolEnf] = useState('enforce');

  const { data: summary } = useQuery({
    queryKey: ['gov-summary', activeOrg?.id],
    queryFn: () => apiFetch<any>('/governance/summary'),
    enabled: !!activeOrg,
  });

  const { data: approvals = [] } = useQuery({
    queryKey: ['gov-approvals', activeOrg?.id],
    queryFn: () => apiFetch<any[]>('/governance/approvals'),
    enabled: !!activeOrg,
  });

  const { data: policies = [] } = useQuery({
    queryKey: ['gov-policies', activeOrg?.id],
    queryFn: () => apiFetch<any[]>('/governance/policies'),
    enabled: !!activeOrg,
  });

  const { data: auditLogs = [] } = useQuery({
    queryKey: ['gov-audit', activeOrg?.id],
    queryFn: () => apiFetch<any[]>('/governance/audit-logs'),
    enabled: !!activeOrg,
  });

  const { data: secEvents = [] } = useQuery({
    queryKey: ['gov-events', activeOrg?.id],
    queryFn: () => apiFetch<any[]>('/governance/security-events'),
    enabled: !!activeOrg,
  });

  const { data: settingsData } = useQuery({
    queryKey: ['settings-summary', activeOrg?.id],
    queryFn: () => apiFetch<any>('/settings/summary'),
    enabled: !!activeOrg,
  });

  const handleDecision = async (id: string, action: 'approve' | 'reject') => {
    try {
      const res = await apiFetch<any>(`/governance/approvals/${id}/${action}`, {
        method: 'POST',
        body: JSON.stringify({ note: reviewerNote }),
      });
      pushToast(
        action === 'approve'
          ? res.resumed_execution
            ? 'Approved and resumed paused workflow execution'
            : 'Approval request approved'
          : 'Approval request rejected',
        action === 'approve' ? 'success' : 'warning'
      );
      setSelectedApproval(null);
      setReviewerNote('');
      queryClient.invalidateQueries({ queryKey: ['gov-approvals'] });
      queryClient.invalidateQueries({ queryKey: ['gov-summary'] });
      queryClient.invalidateQueries({ queryKey: ['gov-audit'] });
    } catch (err: any) {
      pushToast(err.message || 'Action failed', 'error');
    }
  };

  const handleTogglePolicy = async (id: string) => {
    await apiFetch(`/governance/policies/${id}/toggle`, { method: 'POST' });
    pushToast('Policy enforcement updated', 'info');
    queryClient.invalidateQueries({ queryKey: ['gov-policies'] });
    queryClient.invalidateQueries({ queryKey: ['gov-summary'] });
  };

  const handleCreatePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/governance/policies', {
      method: 'POST',
      body: JSON.stringify({
        name: polName,
        description: polDesc,
        policy_type: polType,
        enforcement: polEnf,
      }),
    });
    pushToast(`Policy "${polName}" activated`, 'success');
    setPolicyOpen(false);
    setPolName('');
    setPolDesc('');
    queryClient.invalidateQueries({ queryKey: ['gov-policies'] });
    queryClient.invalidateQueries({ queryKey: ['gov-summary'] });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-50 tracking-tight">Governance Center</h1>
          <p className="text-sm text-slate-400 mt-0.5">
            Enforce RBAC, human-in-the-loop approvals, context access policies, and audit trails.
          </p>
        </div>
        <Button size="sm" onClick={() => setPolicyOpen(true)}>
          <Plus className="w-4 h-4" /> New Security Policy
        </Button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Active Policies"
          value={summary?.active_policies ?? 0}
          sparkColor="#22C55E"
          icon={<ShieldCheck className="w-4 h-4 text-emerald-400" />}
        />
        <StatCard
          label="Pending Approvals"
          value={summary?.pending_approvals ?? 0}
          sparkColor="#F59E0B"
          icon={<AlertTriangle className="w-4 h-4 text-amber-400" />}
        />
        <StatCard
          label="Blocked Actions"
          value={summary?.blocked_actions ?? 0}
          sparkColor="#EF4444"
          icon={<Lock className="w-4 h-4 text-rose-400" />}
        />
        <StatCard
          label="Security Events"
          value={summary?.security_events ?? 0}
          sparkColor="#8B5CF6"
          icon={<ShieldAlert className="w-4 h-4 text-violet-400" />}
        />
      </div>

      <Tabs
        active={tab}
        onChange={setTab}
        tabs={[
          { id: 'approvals', label: 'Approval Requests', count: approvals.length },
          { id: 'policies', label: 'Access Policies', count: policies.length },
          { id: 'permissions', label: 'Permissions' },
          { id: 'audit', label: 'Audit Logs', count: auditLogs.length },
          { id: 'security', label: 'Security Events', count: secEvents.length },
        ]}
      />

      {tab === 'approvals' && (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#0B1019] text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="px-4 py-3 font-medium">Request ID</th>
                  <th className="px-4 py-3 font-medium">Agent</th>
                  <th className="px-4 py-3 font-medium">Requested Action</th>
                  <th className="px-4 py-3 font-medium">Risk Level</th>
                  <th className="px-4 py-3 font-medium">Requested By</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium text-right">Time</th>
                  <th className="px-4 py-3 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {approvals.map((req) => (
                  <tr
                    key={req.id}
                    onClick={() => setSelectedApproval(req)}
                    className="hover:bg-[#151E2D] cursor-pointer"
                  >
                    <td className="px-4 py-3 font-mono text-[#22D3EE]">{req.id.slice(0, 8)}</td>
                    <td className="px-4 py-3 font-medium text-slate-100">{req.agent_name}</td>
                    <td className="px-4 py-3 text-slate-300 max-w-sm truncate">{req.requested_action}</td>
                    <td className="px-4 py-3">
                      <Badge tone={statusTone(req.risk_level)}>{req.risk_level}</Badge>
                    </td>
                    <td className="px-4 py-3 text-slate-400">{req.requested_by}</td>
                    <td className="px-4 py-3">
                      <Badge tone={statusTone(req.status)} dot>
                        {req.status}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right text-slate-400">
                      {formatRelativeTime(req.created_at)}
                    </td>
                    <td className="px-4 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                      {req.status === 'pending' ? (
                        <div className="inline-flex gap-1.5">
                          <button
                            onClick={() => handleDecision(req.id, 'approve')}
                            className="p-1.5 rounded bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400"
                            title="Approve"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => handleDecision(req.id, 'reject')}
                            className="p-1.5 rounded bg-rose-500/15 hover:bg-rose-500/25 text-rose-400"
                            title="Reject"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <span className="text-slate-500">{req.reviewer_name || 'Resolved'}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === 'policies' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {policies.map((p) => (
            <Card key={p.id} className="p-5 flex items-start justify-between gap-4">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-semibold text-slate-100">{p.name}</h3>
                  <Badge tone={p.enforcement === 'enforce' ? 'info' : 'warning'}>
                    {p.enforcement}
                  </Badge>
                </div>
                <p className="text-xs text-slate-400">{p.description}</p>
                <div className="text-[11px] text-slate-500">Category: {p.policy_type}</div>
              </div>
              <button
                onClick={() => handleTogglePolicy(p.id)}
                className={`px-3 py-1 rounded-lg text-xs font-medium border ${
                  p.is_enabled
                    ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
                    : 'bg-slate-800 border-slate-700 text-slate-400'
                }`}
              >
                {p.is_enabled ? 'Enabled' : 'Disabled'}
              </button>
            </Card>
          ))}
        </div>
      )}

      {tab === 'permissions' && (
        <Card className="p-5 space-y-4">
          <h3 className="text-sm font-semibold text-slate-100">Organization RBAC Roles & Scopes</h3>
          <div className="space-y-3">
            {(settingsData?.roles || []).map((role: any) => (
              <div key={role.name} className="p-4 rounded-xl bg-[#080B12] border border-slate-800">
                <div className="text-xs font-semibold text-slate-100 mb-2">{role.name}</div>
                <div className="flex flex-wrap gap-1.5">
                  {role.permissions.map((perm: string) => (
                    <Badge key={perm} tone={perm === '*' ? 'purple' : 'neutral'}>
                      {perm === '*' ? 'ALL_PERMISSIONS (*)' : perm}
                    </Badge>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {tab === 'audit' && (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#0B1019] text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="px-4 py-3 font-medium">Event</th>
                  <th className="px-4 py-3 font-medium">User</th>
                  <th className="px-4 py-3 font-medium">Agent</th>
                  <th className="px-4 py-3 font-medium">Resource</th>
                  <th className="px-4 py-3 font-medium">Action</th>
                  <th className="px-4 py-3 font-medium">Result</th>
                  <th className="px-4 py-3 font-medium text-right">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {auditLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-[#151E2D]">
                    <td className="px-4 py-3 font-medium text-slate-100">{log.event}</td>
                    <td className="px-4 py-3 text-slate-300">{log.actor_user}</td>
                    <td className="px-4 py-3 text-slate-300">{log.agent_name}</td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-400">{log.resource}</td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-400">{log.action}</td>
                    <td className="px-4 py-3">
                      <Badge tone={statusTone(log.result)} dot>
                        {log.result}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right text-slate-400">
                      {formatRelativeTime(log.created_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === 'security' && (
        <div className="space-y-3">
          {secEvents.map((ev) => (
            <Card key={ev.id} className="p-4 flex items-start justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Badge tone={statusTone(ev.severity)}>{ev.severity}</Badge>
                  <span className="text-sm font-semibold text-slate-100">{ev.event_type}</span>
                </div>
                <p className="text-xs text-slate-300">{ev.description}</p>
                <div className="text-[11px] text-slate-500">
                  Agent: {ev.agent_name} · Resource: {ev.resource} · {formatRelativeTime(ev.created_at)}
                </div>
              </div>
              <Badge tone={statusTone(ev.status)} dot>
                {ev.status}
              </Badge>
            </Card>
          ))}
        </div>
      )}

      {/* Approval Detail Drawer */}
      <Drawer
        open={!!selectedApproval}
        onClose={() => setSelectedApproval(null)}
        title="Approval Checkpoint Details"
        subtitle={selectedApproval?.id}
      >
        {selectedApproval && (
          <div className="space-y-4 text-xs">
            <div className="flex items-center gap-2">
              <Badge tone={statusTone(selectedApproval.status)} dot>
                {selectedApproval.status}
              </Badge>
              <Badge tone={statusTone(selectedApproval.risk_level)}>
                Risk: {selectedApproval.risk_level}
              </Badge>
            </div>
            <div>
              <div className="text-slate-400 mb-1">Requested Action</div>
              <div className="text-sm font-medium text-slate-100">
                {selectedApproval.requested_action}
              </div>
            </div>
            <div>
              <div className="text-slate-400 mb-1">Payload Preview</div>
              <pre className="p-3 rounded-lg bg-[#080B12] border border-slate-800 font-mono text-[11px] text-slate-200 overflow-x-auto">
                {JSON.stringify(selectedApproval.payload_preview, null, 2)}
              </pre>
            </div>
            {selectedApproval.status === 'pending' && (
              <div className="space-y-3 pt-3 border-t border-slate-800">
                <div>
                  <label className="block text-slate-400 mb-1">Reviewer Note</label>
                  <textarea
                    rows={2}
                    value={reviewerNote}
                    onChange={(e) => setReviewerNote(e.target.value)}
                    placeholder="Add audit rationale..."
                    className="w-full px-3 py-2 rounded-lg bg-[#080B12] border border-slate-700 text-slate-100"
                  />
                </div>
                <div className="flex gap-2">
                  <Button
                    className="flex-1"
                    onClick={() => handleDecision(selectedApproval.id, 'approve')}
                  >
                    <Check className="w-4 h-4" /> Approve & Resume
                  </Button>
                  <Button
                    variant="danger"
                    className="flex-1"
                    onClick={() => handleDecision(selectedApproval.id, 'reject')}
                  >
                    <X className="w-4 h-4" /> Reject
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
      </Drawer>

      {/* New Policy Modal */}
      <Modal open={policyOpen} onClose={() => setPolicyOpen(false)} title="Create Security Policy">
        <form onSubmit={handleCreatePolicy} className="space-y-3 text-xs">
          <div>
            <label className="block text-slate-300 mb-1">Policy Name</label>
            <input
              required
              value={polName}
              onChange={(e) => setPolName(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#080B12] border border-slate-700 text-slate-100"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-300 mb-1">Category</label>
              <input
                value={polType}
                onChange={(e) => setPolType(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[#080B12] border border-slate-700 text-slate-100"
              />
            </div>
            <div>
              <label className="block text-slate-300 mb-1">Enforcement Mode</label>
              <select
                value={polEnf}
                onChange={(e) => setPolEnf(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[#080B12] border border-slate-700 text-slate-100"
              >
                <option value="enforce">Enforce (Block)</option>
                <option value="require_approval">Require Human Approval</option>
                <option value="audit">Audit Only</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-slate-300 mb-1">Description</label>
            <textarea
              required
              rows={3}
              value={polDesc}
              onChange={(e) => setPolDesc(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#080B12] border border-slate-700 text-slate-100"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" type="button" onClick={() => setPolicyOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Activate Policy</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
