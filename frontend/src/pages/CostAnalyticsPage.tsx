import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Clock, Cpu, DollarSign, Download, Info } from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useApp } from '../context/AppContext';
import { apiFetch, formatCurrency, formatDuration, formatNumber } from '../lib/api';
import { Button, Card, StatCard } from '../components/ui/Primitives';

export const CostAnalyticsPage: React.FC = () => {
  const { activeOrg } = useApp();
  const [days, setDays] = useState(30);
  const [modelFilter, setModelFilter] = useState('all');

  const { data } = useQuery({
    queryKey: ['costs', activeOrg?.id, days, modelFilter],
    queryFn: () => apiFetch<any>(`/analytics/costs?days=${days}&model=${encodeURIComponent(modelFilter)}`),
    enabled: !!activeOrg,
  });

  const kpis = data?.kpis;
  const trends = data?.daily_trends || [];
  const byModel = data?.by_model || [];
  const byAgent = data?.by_agent || [];
  const byWorkflow = data?.by_workflow || [];

  const handleExportCsv = () => {
    const rows = [
      ['Date', 'Estimated Cost (USD)', 'Input Tokens', 'Output Tokens', 'Executions'],
      ...trends.map((d: any) => [d.date, d.cost, d.input_tokens, d.output_tokens, d.executions]),
    ];
    const csv = rows.map((r) => r.join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `contextos-cost-analytics-${days}d.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-50 tracking-tight">Cost Analytics</h1>
          <p className="text-sm text-slate-400 mt-0.5">
            Track estimated LLM inference spending, token throughput, and optimization opportunities.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
            className="px-3 py-2 rounded-lg bg-[#111827] border border-slate-800 text-slate-200"
          >
            <option value={7}>Last 7 Days</option>
            <option value={30}>Last 30 Days</option>
            <option value={90}>Last 90 Days</option>
          </select>

          <select
            value={modelFilter}
            onChange={(e) => setModelFilter(e.target.value)}
            className="px-3 py-2 rounded-lg bg-[#111827] border border-slate-800 text-slate-200"
          >
            <option value="all">All Models</option>
            {byModel.map((m: any) => (
              <option key={m.model} value={m.model}>
                {m.model}
              </option>
            ))}
          </select>

          <Button variant="secondary" size="sm" onClick={handleExportCsv}>
            <Download className="w-3.5 h-3.5" /> Export CSV
          </Button>
        </div>
      </div>

      <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-lg bg-[#111827] border border-slate-800 text-xs text-slate-300">
        <Info className="w-4 h-4 text-[#22D3EE] shrink-0" />
        <span>
          {data?.disclaimer ||
            'Costs shown are estimated from stored token usage and configurable Model Pricing rates, distinct from actual provider billing invoices.'}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Total Estimated Spend"
          value={formatCurrency(kpis?.total_spend ?? 0)}
          sparkColor="#F59E0B"
          icon={<DollarSign className="w-4 h-4 text-amber-400" />}
        />
        <StatCard
          label="Total Tokens"
          value={formatNumber(kpis?.total_tokens ?? 0)}
          sparkColor="#3B82F6"
          icon={<Cpu className="w-4 h-4 text-blue-400" />}
        />
        <StatCard
          label="Avg Cost / Execution"
          value={formatCurrency(kpis?.avg_cost_per_execution ?? 0)}
          sparkColor="#22D3EE"
          icon={<DollarSign className="w-4 h-4 text-cyan-400" />}
        />
        <StatCard
          label="Average Latency"
          value={formatDuration(kpis?.avg_latency_ms ?? 0)}
          sparkColor="#8B5CF6"
          icon={<Clock className="w-4 h-4 text-violet-400" />}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card className="p-5">
          <h2 className="text-sm font-semibold text-slate-100 mb-3">Daily Cost Trends (USD)</h2>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={trends}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" vertical={false} />
                <XAxis dataKey="date" stroke="#64748B" fontSize={11} />
                <YAxis stroke="#64748B" fontSize={11} />
                <Tooltip
                  formatter={(v: number) => formatCurrency(v)}
                  contentStyle={{ backgroundColor: '#0B1019', border: '1px solid #1E293B' }}
                />
                <Line type="monotone" dataKey="cost" name="Estimated Cost" stroke="#F59E0B" strokeWidth={2} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="p-5">
          <h2 className="text-sm font-semibold text-slate-100 mb-3">Input vs Output Tokens</h2>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={trends}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" vertical={false} />
                <XAxis dataKey="date" stroke="#64748B" fontSize={11} />
                <YAxis stroke="#64748B" fontSize={11} />
                <Tooltip contentStyle={{ backgroundColor: '#0B1019', border: '1px solid #1E293B' }} />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Area type="monotone" dataKey="input_tokens" name="Input Tokens" stroke="#3B82F6" fill="#3B82F6" fillOpacity={0.25} />
                <Area type="monotone" dataKey="output_tokens" name="Output Tokens" stroke="#22D3EE" fill="#22D3EE" fillOpacity={0.2} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card className="p-5">
          <h2 className="text-sm font-semibold text-slate-100 mb-3">Agent-Wise Spending</h2>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={byAgent}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" vertical={false} />
                <XAxis dataKey="agent" stroke="#94A3B8" fontSize={11} />
                <YAxis stroke="#64748B" fontSize={11} />
                <Tooltip
                  formatter={(v: number) => formatCurrency(v)}
                  contentStyle={{ backgroundColor: '#0B1019', border: '1px solid #1E293B' }}
                />
                <Bar dataKey="cost" name="Est. Spend" fill="#3B82F6" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-800">
            <h2 className="text-sm font-semibold text-slate-100">Model Usage Breakdown</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#0B1019] text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Model</th>
                  <th className="px-4 py-2.5 font-medium text-right">Calls</th>
                  <th className="px-4 py-2.5 font-medium text-right">Tokens</th>
                  <th className="px-4 py-2.5 font-medium text-right">Est. Cost</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {byModel.map((m: any) => (
                  <tr key={m.model}>
                    <td className="px-4 py-2.5 font-mono text-[11px] text-slate-200">{m.model}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-slate-300">{m.calls}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-slate-300">
                      {formatNumber(m.tokens)}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-amber-400 font-medium">
                      {formatCurrency(m.cost)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      {/* Expensive Workflows Table */}
      <Card className="overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800">
          <h2 className="text-sm font-semibold text-slate-100">Most Expensive Workflows</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#0B1019] text-slate-400 border-b border-slate-800">
              <tr>
                <th className="px-4 py-2.5 font-medium">Workflow</th>
                <th className="px-4 py-2.5 font-medium text-right">Runs</th>
                <th className="px-4 py-2.5 font-medium text-right">Tokens</th>
                <th className="px-4 py-2.5 font-medium text-right">Estimated Cost</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {byWorkflow.map((w: any) => (
                <tr key={w.workflow}>
                  <td className="px-4 py-2.5 font-medium text-slate-100">{w.workflow}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-slate-300">{w.calls}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-slate-300">
                    {formatNumber(w.tokens)}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-amber-400 font-medium">
                    {formatCurrency(w.cost)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
};
