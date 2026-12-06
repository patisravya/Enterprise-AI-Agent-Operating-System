import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Activity, AlertCircle, CheckCircle2, Clock } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiFetch, formatCurrency, formatDuration, formatNumber, formatRelativeTime } from '../lib/api';
import { Badge, Card, Skeleton, StatCard, statusTone } from '../components/ui/Primitives';

export const TracesPage: React.FC = () => {
  const { activeOrg } = useApp();
  const navigate = useNavigate();

  const [agentId, setAgentId] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [days, setDays] = useState(30);

  const { data: agents = [] } = useQuery({
    queryKey: ['agents', activeOrg?.id],
    queryFn: () => apiFetch<any[]>('/agents'),
    enabled: !!activeOrg,
  });

  const queryStr = new URLSearchParams({
    days: String(days),
    ...(agentId ? { agent_id: agentId } : {}),
    ...(statusFilter ? { status: statusFilter } : {}),
  }).toString();

  const { data, isLoading } = useQuery({
    queryKey: ['traces', activeOrg?.id, queryStr],
    queryFn: () => apiFetch<{ metrics: any; traces: any[] }>(`/traces?${queryStr}`),
    enabled: !!activeOrg,
  });

  const m = data?.metrics;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-50 tracking-tight">Execution Traces</h1>
        <p className="text-sm text-slate-400 mt-0.5">
          OpenTelemetry-instrumented observability across every agent, context retrieval, and tool step.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Total Traces"
          value={formatNumber(m?.total_traces ?? 0)}
          sparkColor="#3B82F6"
          icon={<Activity className="w-4 h-4 text-blue-400" />}
        />
        <StatCard
          label="Successful Executions"
          value={formatNumber(m?.successful_executions ?? 0)}
          sparkColor="#22C55E"
          icon={<CheckCircle2 className="w-4 h-4 text-emerald-400" />}
        />
        <StatCard
          label="Failed Executions"
          value={formatNumber(m?.failed_executions ?? 0)}
          sparkColor="#EF4444"
          icon={<AlertCircle className="w-4 h-4 text-rose-400" />}
        />
        <StatCard
          label="Average Latency"
          value={formatDuration(m?.avg_latency_ms ?? 0)}
          sparkColor="#8B5CF6"
          icon={<Clock className="w-4 h-4 text-violet-400" />}
        />
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3 text-xs">
        <select
          value={agentId}
          onChange={(e) => setAgentId(e.target.value)}
          className="px-3 py-2 rounded-lg bg-[#111827] border border-slate-800 text-slate-200"
        >
          <option value="">All Agents</option>
          {agents.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 rounded-lg bg-[#111827] border border-slate-800 text-slate-200"
        >
          <option value="">All Statuses</option>
          <option value="completed">Completed</option>
          <option value="failed">Failed</option>
          <option value="awaiting_approval">Awaiting Approval</option>
        </select>

        <select
          value={days}
          onChange={(e) => setDays(Number(e.target.value))}
          className="px-3 py-2 rounded-lg bg-[#111827] border border-slate-800 text-slate-200"
        >
          <option value={1}>Last 24 Hours</option>
          <option value={7}>Last 7 Days</option>
          <option value={30}>Last 30 Days</option>
        </select>
      </div>

      {isLoading ? (
        <Skeleton className="h-80" />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#0B1019] text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="px-4 py-3 font-medium">Trace ID</th>
                  <th className="px-4 py-3 font-medium">Agent</th>
                  <th className="px-4 py-3 font-medium">Workflow</th>
                  <th className="px-4 py-3 font-medium">Model</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium text-right">Duration</th>
                  <th className="px-4 py-3 font-medium text-right">Tokens</th>
                  <th className="px-4 py-3 font-medium text-right">Cost</th>
                  <th className="px-4 py-3 font-medium text-right">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {(data?.traces || []).map((tr) => (
                  <tr
                    key={tr.id}
                    onClick={() => navigate(`/traces/${tr.id}`)}
                    className="hover:bg-[#151E2D] cursor-pointer transition-colors"
                  >
                    <td className="px-4 py-3 font-mono text-[#22D3EE]">{tr.id.slice(0, 10)}</td>
                    <td className="px-4 py-3 font-medium text-slate-100">{tr.agent_name}</td>
                    <td className="px-4 py-3 text-slate-400">{tr.workflow_name}</td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-400">{tr.model_name}</td>
                    <td className="px-4 py-3">
                      <Badge tone={statusTone(tr.status)} dot>
                        {tr.status}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-300">
                      {formatDuration(tr.duration_ms)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-300">
                      {formatNumber(tr.total_tokens)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-300">
                      {formatCurrency(tr.estimated_cost)}
                    </td>
                    <td className="px-4 py-3 text-right text-slate-400">
                      {formatRelativeTime(tr.created_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
};
