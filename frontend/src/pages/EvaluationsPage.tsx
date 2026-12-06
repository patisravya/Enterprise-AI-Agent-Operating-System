import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, FlaskConical, Play, Sparkles } from 'lucide-react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useApp } from '../context/AppContext';
import { apiFetch, formatRelativeTime } from '../lib/api';
import { Badge, Button, Card, Modal, StatCard, Tabs, statusTone } from '../components/ui/Primitives';

export const EvaluationsPage: React.FC = () => {
  const { activeOrg, pushToast } = useApp();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState('runs');
  const [runOpen, setRunOpen] = useState(false);
  const [selDataset, setSelDataset] = useState('');
  const [selAgent, setSelAgent] = useState('');
  const [running, setRunning] = useState(false);

  const { data: evalData } = useQuery({
    queryKey: ['evaluations', activeOrg?.id],
    queryFn: () => apiFetch<{ kpis: any; runs: any[] }>('/evaluations'),
    enabled: !!activeOrg,
  });

  const { data: datasets = [] } = useQuery({
    queryKey: ['eval-datasets', activeOrg?.id],
    queryFn: () => apiFetch<any[]>('/evaluations/datasets'),
    enabled: !!activeOrg,
  });

  const { data: agents = [] } = useQuery({
    queryKey: ['agents', activeOrg?.id],
    queryFn: () => apiFetch<any[]>('/agents'),
    enabled: !!activeOrg,
  });

  const runs = evalData?.runs || [];
  const kpis = evalData?.kpis;
  const latest = runs[0];
  const baseline = runs[1] || runs[0];

  const radarData = latest
    ? [
        { metric: 'Accuracy', latest: latest.accuracy_score, baseline: baseline?.accuracy_score ?? 80 },
        { metric: 'Faithfulness', latest: latest.faithfulness_score, baseline: baseline?.faithfulness_score ?? 82 },
        { metric: 'Context Rel.', latest: latest.context_relevance_score, baseline: baseline?.context_relevance_score ?? 80 },
        { metric: 'Retrieval Prec.', latest: latest.retrieval_precision_score, baseline: baseline?.retrieval_precision_score ?? 81 },
        { metric: 'Task Completion', latest: latest.task_completion_score, baseline: baseline?.task_completion_score ?? 80 },
        { metric: 'Tool Accuracy', latest: latest.tool_accuracy_score, baseline: baseline?.tool_accuracy_score ?? 82 },
      ]
    : [];

  const handleRunEval = async (e: React.FormEvent) => {
    e.preventDefault();
    setRunning(true);
    try {
      const res = await apiFetch<any>('/evaluations/run', {
        method: 'POST',
        body: JSON.stringify({
          dataset_id: selDataset || datasets[0]?.id,
          agent_id: selAgent || agents[0]?.id,
          evaluation_method: 'LLM-as-a-Judge + Groundedness Check',
        }),
      });
      pushToast(`Evaluation completed (Score ${res.overall_score}%)`, 'success');
      setRunOpen(false);
      queryClient.invalidateQueries({ queryKey: ['evaluations'] });
    } catch (err: any) {
      pushToast(err.message || 'Evaluation failed', 'error');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-50 tracking-tight">Evaluations</h1>
          <p className="text-sm text-slate-400 mt-0.5">
            Measure accuracy, faithfulness, retrieval quality, and version regression across your AI agents.
          </p>
        </div>
        <Button onClick={() => setRunOpen(true)}>
          <Play className="w-4 h-4" /> Run Evaluation
        </Button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Total Evaluation Runs"
          value={kpis?.total_evaluations ?? 0}
          sparkColor="#3B82F6"
          icon={<FlaskConical className="w-4 h-4 text-blue-400" />}
        />
        <StatCard
          label="Average Quality Score"
          value={`${kpis?.avg_quality_score ?? 0}%`}
          delta="+6.4%"
          comparison="vs baseline"
          sparkColor="#22D3EE"
          icon={<Sparkles className="w-4 h-4 text-cyan-400" />}
        />
        <StatCard
          label="Pass Rate"
          value={`${kpis?.pass_rate ?? 0}%`}
          sparkColor="#22C55E"
          icon={<CheckCircle2 className="w-4 h-4 text-emerald-400" />}
        />
        <StatCard
          label="Failed Test Cases"
          value={kpis?.failed_test_cases ?? 0}
          sparkColor="#EF4444"
          icon={<AlertTriangle className="w-4 h-4 text-rose-400" />}
        />
      </div>

      {/* Radar & Trend Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card className="p-5">
          <h2 className="text-sm font-semibold text-slate-100">Multi-Dimensional Scorecard Comparison</h2>
          <p className="text-xs text-slate-400 mb-3">
            Latest run ({latest?.agent_name} {latest?.agent_version}) vs prior baseline
          </p>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <RadarChart data={radarData}>
                <PolarGrid stroke="#1E293B" />
                <PolarAngleAxis dataKey="metric" stroke="#94A3B8" fontSize={11} />
                <PolarRadiusAxis domain={[0, 100]} stroke="#475569" fontSize={10} />
                <Radar name="Latest Run" dataKey="latest" stroke="#3B82F6" fill="#3B82F6" fillOpacity={0.35} />
                <Radar name="Baseline" dataKey="baseline" stroke="#8B5CF6" fill="#8B5CF6" fillOpacity={0.2} />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Tooltip contentStyle={{ backgroundColor: '#0B1019', border: '1px solid #1E293B' }} />
              </RadarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="p-5">
          <h2 className="text-sm font-semibold text-slate-100">Quality & Faithfulness Trend</h2>
          <p className="text-xs text-slate-400 mb-3">Regression tracking across agent versions</p>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={[...runs].reverse()}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" vertical={false} />
                <XAxis dataKey="agent_version" stroke="#64748B" fontSize={11} />
                <YAxis domain={[50, 100]} stroke="#64748B" fontSize={11} />
                <Tooltip contentStyle={{ backgroundColor: '#0B1019', border: '1px solid #1E293B' }} />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Line type="monotone" dataKey="overall_score" name="Overall Score" stroke="#22D3EE" strokeWidth={2} />
                <Line type="monotone" dataKey="faithfulness_score" name="Faithfulness" stroke="#22C55E" strokeWidth={2} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      <Tabs
        active={tab}
        onChange={setTab}
        tabs={[
          { id: 'runs', label: 'Evaluation Run History', count: runs.length },
          { id: 'datasets', label: 'Datasets & Test Cases', count: datasets.length },
        ]}
      />

      {tab === 'runs' && (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#0B1019] text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="px-4 py-3 font-medium">Dataset</th>
                  <th className="px-4 py-3 font-medium">Agent & Version</th>
                  <th className="px-4 py-3 font-medium">Method</th>
                  <th className="px-4 py-3 font-medium text-right">Overall</th>
                  <th className="px-4 py-3 font-medium text-right">Faithfulness</th>
                  <th className="px-4 py-3 font-medium text-right">Pass Rate</th>
                  <th className="px-4 py-3 font-medium text-right">Cases</th>
                  <th className="px-4 py-3 font-medium text-right">Run Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {runs.map((r) => (
                  <tr
                    key={r.id}
                    onClick={() => navigate(`/evaluations/${r.id}`)}
                    className="hover:bg-[#151E2D] cursor-pointer"
                  >
                    <td className="px-4 py-3 font-medium text-slate-100">{r.dataset_name}</td>
                    <td className="px-4 py-3">
                      <span className="text-slate-200">{r.agent_name}</span>{' '}
                      <span className="font-mono text-[11px] text-[#22D3EE]">{r.agent_version}</span>
                    </td>
                    <td className="px-4 py-3 text-slate-400">{r.evaluation_method}</td>
                    <td className="px-4 py-3 text-right font-semibold text-slate-100 tabular-nums">
                      {r.overall_score}%
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-emerald-400">{r.faithfulness_score}%</td>
                    <td className="px-4 py-3 text-right">
                      <Badge tone={statusTone(r.pass_rate >= 80 ? 'passed' : 'warning')}>
                        {r.pass_rate}%
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-300">
                      {r.passed_cases}/{r.total_cases}
                    </td>
                    <td className="px-4 py-3 text-right text-slate-400">{formatRelativeTime(r.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === 'datasets' && (
        <div className="space-y-4">
          {datasets.map((ds) => (
            <Card key={ds.id} className="p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-slate-100">{ds.name}</h3>
                  <p className="text-xs text-slate-400">{ds.description}</p>
                </div>
                <Badge tone="info">{ds.case_count} Test Cases</Badge>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#080B12] text-slate-400">
                    <tr>
                      <th className="px-3 py-2">Prompt</th>
                      <th className="px-3 py-2">Expected Grounded Answer</th>
                      <th className="px-3 py-2">Expected Doc</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {ds.cases.map((c: any) => (
                      <tr key={c.id}>
                        <td className="px-3 py-2 text-slate-200 max-w-xs">{c.prompt}</td>
                        <td className="px-3 py-2 text-slate-400 max-w-md">{c.expected_answer}</td>
                        <td className="px-3 py-2 font-mono text-[11px] text-[#22D3EE]">
                          {c.expected_context_doc || '-'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal open={runOpen} onClose={() => setRunOpen(false)} title="Run Agent Evaluation">
        <form onSubmit={handleRunEval} className="space-y-4 text-xs">
          <div>
            <label className="block text-slate-300 mb-1">Evaluation Dataset</label>
            <select
              value={selDataset || datasets[0]?.id || ''}
              onChange={(e) => setSelDataset(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#080B12] border border-slate-700 text-slate-100"
            >
              {datasets.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} ({d.case_count} cases)
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-slate-300 mb-1">Target Agent</label>
            <select
              value={selAgent || agents[0]?.id || ''}
              onChange={(e) => setSelAgent(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#080B12] border border-slate-700 text-slate-100"
            >
              {agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({a.version})
                </option>
              ))}
            </select>
          </div>
          <div className="p-3 rounded-lg bg-[#151E2D] text-[11px] text-slate-300">
            Note: Evaluation runs combine deterministic RAG citation verification with LLM-as-a-Judge scoring (explicitly labeled when running in Demo Mode).
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" type="button" onClick={() => setRunOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={running}>
              {running ? 'Running Benchmark...' : 'Start Evaluation'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
