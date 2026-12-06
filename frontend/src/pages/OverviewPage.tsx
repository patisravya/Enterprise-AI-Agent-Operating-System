import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  Bot,
  CheckCircle2,
  Clock,
  Cpu,
  DollarSign,
  Play,
  Sparkles,
  Zap,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useApp } from '../context/AppContext';
import { apiFetch, formatCurrency, formatDuration, formatNumber, formatRelativeTime } from '../lib/api';
import { Badge, Button, Card, Skeleton, StatCard, statusTone } from '../components/ui/Primitives';

interface OverviewResponse {
  kpis: {
    total_agents: number;
    active_agents: number;
    total_executions: number;
    successful_executions: number;
    failed_executions: number;
    success_rate: number;
    avg_latency_ms: number;
    ai_spending: number;
    total_tokens: number;
    document_count?: number;
  };
  workflow_stats?: {
    total_workflows: number;
    workflow_executions: number;
    workflow_success_rate: number;
  };
  activity_series: {
    date: string;
    successful: number;
    failed: number;
    input_tokens: number;
    output_tokens: number;
    cost: number;
  }[];
  agent_performance: {
    agent_id: string;
    name: string;
    executions: number;
    success_rate: number;
    cost: number;
    status: string;
    model_name: string;
    last_execution_at: string | null;
  }[];
  model_distribution: { model: string; cost: number }[];
  recent_executions: {
    id: string;
    agent_name: string;
    workflow_name: string;
    status: string;
    duration_ms: number;
    created_at: string;
  }[];
}

const CHART_COLORS = ['#3B82F6', '#22D3EE', '#8B5CF6', '#22C55E', '#F59E0B'];

export const OverviewPage: React.FC = () => {
  const { user, activeOrg, environment } = useApp();
  const navigate = useNavigate();
  const [days, setDays] = useState<number>(30);

  const { data, isLoading } = useQuery({
    queryKey: ['overview', activeOrg?.id, days, environment],
    queryFn: () => apiFetch<OverviewResponse>(`/analytics/overview?days=${days}&environment=all`),
    enabled: !!activeOrg,
  });

  const kpis = data?.kpis;
  const activity = data?.activity_series || [];
  const execSpark = activity.slice(-7).map((d) => d.successful + d.failed);
  const costSpark = activity.slice(-7).map((d) => Math.round(d.cost * 1000));

  return (
    <div className="space-y-6">
      {/* Executive Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-50 tracking-tight">
            Good evening, {user?.full_name || 'Sravya'}
          </h1>
          <p className="text-sm text-slate-400 mt-0.5">
            Monitor your enterprise AI infrastructure across {activeOrg?.name || 'Acme Technologies'}.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center bg-[#111827] border border-slate-800 rounded-lg p-0.5 text-xs">
            {[
              { label: '24h', val: 1 },
              { label: '7d', val: 7 },
              { label: '30d', val: 30 },
              { label: '90d', val: 90 },
            ].map((opt) => (
              <button
                key={opt.val}
                onClick={() => setDays(opt.val)}
                className={`px-2.5 py-1.5 rounded-md font-medium transition-colors ${
                  days === opt.val
                    ? 'bg-[#1B2638] text-slate-100'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <Button variant="secondary" size="sm" onClick={() => navigate('/workflows')}>
            <Play className="w-3.5 h-3.5 text-[#22D3EE]" />
            Run Leave Policy Demo
          </Button>
          <Button size="sm" onClick={() => navigate('/agents')}>
            <Sparkles className="w-3.5 h-3.5" />
            Manage Agents
          </Button>
        </div>
      </div>

      {/* 6 KPI Cards */}
      {isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
          <StatCard
            label="Total Agents"
            value={kpis?.total_agents ?? 0}
            delta="+1"
            comparison="this month"
            sparkline={[3, 4, 4, 5, 5, kpis?.total_agents ?? 5]}
            sparkColor="#3B82F6"
            icon={<Bot className="w-4 h-4" />}
          />
          <StatCard
            label="Active Agents"
            value={kpis?.active_agents ?? 0}
            delta="100%"
            comparison="online SLA"
            sparkline={[4, 4, 5, 5, 5, kpis?.active_agents ?? 5]}
            sparkColor="#22C55E"
            icon={<Zap className="w-4 h-4 text-emerald-400" />}
          />
          <StatCard
            label="Total Executions"
            value={formatNumber(kpis?.total_executions ?? 0)}
            delta="+18.4%"
            comparison={`last ${days}d`}
            sparkline={execSpark.length ? execSpark : [4, 5, 7, 6, 8, 9]}
            sparkColor="#22D3EE"
            icon={<Activity className="w-4 h-4 text-cyan-400" />}
          />
          <StatCard
            label="Success Rate"
            value={`${kpis?.success_rate ?? 100}%`}
            delta="+1.8%"
            comparison="vs prev period"
            sparkline={[92, 94, 95, 96, 97, kpis?.success_rate ?? 97]}
            sparkColor="#22C55E"
            icon={<CheckCircle2 className="w-4 h-4 text-emerald-400" />}
          />
          <StatCard
            label="Average Latency"
            value={formatDuration(kpis?.avg_latency_ms ?? 0)}
            delta="-140ms"
            comparison="faster p50"
            sparkline={[1600, 1520, 1480, 1410, 1340, kpis?.avg_latency_ms ?? 1300]}
            sparkColor="#8B5CF6"
            icon={<Clock className="w-4 h-4 text-violet-400" />}
          />
          <StatCard
            label="AI Spending (Est.)"
            value={formatCurrency(kpis?.ai_spending ?? 0)}
            delta={`${kpis?.document_count ?? 0} docs`}
            comparison={`${data?.workflow_stats?.workflow_executions ?? 0} wf runs (${data?.workflow_stats?.workflow_success_rate ?? 100}%)`}
            sparkColor="#F59E0B"
            icon={<DollarSign className="w-4 h-4 text-amber-400" />}
          />
        </div>
      )}

      {/* Main Analytics Row 1 */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card className="p-5 lg:col-span-2">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-100">Agent Execution Activity</h2>
              <p className="text-xs text-slate-400">Successful vs failed executions derived from stored traces</p>
            </div>
            <Badge tone="info" dot>
              Live Telemetry
            </Badge>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={activity}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" vertical={false} />
                <XAxis dataKey="date" stroke="#64748B" fontSize={11} tickLine={false} axisLine={false} />
                <YAxis stroke="#64748B" fontSize={11} tickLine={false} axisLine={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0B1019',
                    border: '1px solid #1E293B',
                    borderRadius: '8px',
                    fontSize: '12px',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Line
                  type="monotone"
                  dataKey="successful"
                  name="Successful"
                  stroke="#3B82F6"
                  strokeWidth={2}
                  dot={{ r: 3 }}
                />
                <Line
                  type="monotone"
                  dataKey="failed"
                  name="Failed"
                  stroke="#EF4444"
                  strokeWidth={2}
                  dot={{ r: 3 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="p-5">
          <div className="mb-4">
            <h2 className="text-sm font-semibold text-slate-100">Agent Performance</h2>
            <p className="text-xs text-slate-400">Executions by registered enterprise agent</p>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data?.agent_performance || []} layout="vertical" margin={{ left: 10 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" horizontal={false} />
                <XAxis type="number" stroke="#64748B" fontSize={11} tickLine={false} axisLine={false} />
                <YAxis
                  type="category"
                  dataKey="name"
                  stroke="#94A3B8"
                  fontSize={11}
                  width={110}
                  tickLine={false}
                  axisLine={false}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0B1019',
                    border: '1px solid #1E293B',
                    borderRadius: '8px',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="executions" name="Executions" fill="#22D3EE" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      {/* Main Analytics Row 2 */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card className="p-5 lg:col-span-2">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-100">Token Consumption</h2>
              <p className="text-xs text-slate-400">
                Input vs output tokens ({formatNumber(kpis?.total_tokens ?? 0)} total)
              </p>
            </div>
          </div>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={activity}>
                <defs>
                  <linearGradient id="inTok" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#3B82F6" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#3B82F6" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="outTok" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#8B5CF6" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#8B5CF6" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" vertical={false} />
                <XAxis dataKey="date" stroke="#64748B" fontSize={11} tickLine={false} axisLine={false} />
                <YAxis stroke="#64748B" fontSize={11} tickLine={false} axisLine={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0B1019',
                    border: '1px solid #1E293B',
                    borderRadius: '8px',
                    fontSize: '12px',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Area type="monotone" dataKey="input_tokens" name="Input Tokens" stroke="#3B82F6" fill="url(#inTok)" />
                <Area type="monotone" dataKey="output_tokens" name="Output Tokens" stroke="#8B5CF6" fill="url(#outTok)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="p-5">
          <div className="mb-3">
            <h2 className="text-sm font-semibold text-slate-100">Cost Overview by Model</h2>
            <p className="text-xs text-slate-400">Estimated spend distribution (NVIDIA NIM)</p>
          </div>
          <div className="h-44">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={data?.model_distribution || []}
                  dataKey="cost"
                  nameKey="model"
                  innerRadius={45}
                  outerRadius={70}
                  paddingAngle={3}
                >
                  {(data?.model_distribution || []).map((_, idx) => (
                    <Cell key={idx} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip
                  formatter={(v: number) => formatCurrency(v)}
                  contentStyle={{
                    backgroundColor: '#0B1019',
                    border: '1px solid #1E293B',
                    borderRadius: '8px',
                    fontSize: '12px',
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="space-y-1.5 mt-2">
            {(data?.model_distribution || []).map((m, idx) => (
              <div key={m.model} className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-2 text-slate-300 truncate">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }}
                  />
                  <span className="truncate font-mono text-[11px]">{m.model}</span>
                </span>
                <span className="text-slate-200 font-medium tabular-nums">{formatCurrency(m.cost)}</span>
              </div>
            ))}
          </div>
        </Card>
      </div>

      {/* Bottom Tables: Recent Executions & Agent Status */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card className="lg:col-span-2 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-800/80 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-100">Recent Executions</h2>
              <p className="text-xs text-slate-400">Click any execution to inspect its OpenTelemetry trace</p>
            </div>
            <Button variant="ghost" size="sm" onClick={() => navigate('/traces')}>
              View all traces
            </Button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#0B1019] text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Execution ID</th>
                  <th className="px-4 py-2.5 font-medium">Agent</th>
                  <th className="px-4 py-2.5 font-medium">Workflow</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                  <th className="px-4 py-2.5 font-medium text-right">Duration</th>
                  <th className="px-4 py-2.5 font-medium text-right">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {(data?.recent_executions || []).map((ex) => (
                  <tr
                    key={ex.id}
                    onClick={() => navigate(`/traces/${ex.id}`)}
                    className="hover:bg-[#151E2D] cursor-pointer transition-colors"
                  >
                    <td className="px-4 py-2.5 font-mono text-[11px] text-[#22D3EE]">
                      {ex.id.slice(0, 8)}
                    </td>
                    <td className="px-4 py-2.5 font-medium text-slate-200">{ex.agent_name}</td>
                    <td className="px-4 py-2.5 text-slate-400">{ex.workflow_name}</td>
                    <td className="px-4 py-2.5">
                      <Badge tone={statusTone(ex.status)} dot>
                        {ex.status}
                      </Badge>
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-slate-300">
                      {formatDuration(ex.duration_ms)}
                    </td>
                    <td className="px-4 py-2.5 text-right text-slate-400">
                      {formatRelativeTime(ex.created_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Card className="overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-800/80 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-100">Agent Status</h2>
              <p className="text-xs text-slate-400">Runtime health & assigned models</p>
            </div>
            <Cpu className="w-4 h-4 text-slate-500" />
          </div>
          <div className="divide-y divide-slate-800/60">
            {(data?.agent_performance || []).map((ag) => (
              <div
                key={ag.agent_id}
                onClick={() => navigate(`/agents/${ag.agent_id}`)}
                className="px-5 py-3 flex items-center justify-between hover:bg-[#151E2D] cursor-pointer transition-colors"
              >
                <div className="min-w-0">
                  <div className="text-xs font-medium text-slate-100 truncate">{ag.name}</div>
                  <div className="text-[11px] font-mono text-slate-400 truncate mt-0.5">
                    {ag.model_name}
                  </div>
                </div>
                <div className="text-right shrink-0 ml-3">
                  <Badge tone={statusTone(ag.status)} dot>
                    {ag.status}
                  </Badge>
                  <div className="text-[10px] text-slate-500 mt-1">
                    {formatRelativeTime(ag.last_execution_at)}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
};
