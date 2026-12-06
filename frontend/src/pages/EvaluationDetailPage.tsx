import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, XCircle } from 'lucide-react';
import { apiFetch, formatDuration } from '../lib/api';
import { Badge, Card, Skeleton, statusTone } from '../components/ui/Primitives';

export const EvaluationDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const { data: run, isLoading } = useQuery({
    queryKey: ['evaluation', id],
    queryFn: () => apiFetch<any>(`/evaluations/${id}`),
    enabled: !!id,
  });

  if (isLoading || !run) return <Skeleton className="h-96" />;

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <button
          onClick={() => navigate('/evaluations')}
          className="p-2 rounded-lg bg-[#111827] border border-slate-800 text-slate-400 hover:text-slate-100"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl font-semibold text-slate-50">{run.dataset_name}</h1>
            <Badge tone={statusTone(run.pass_rate >= 80 ? 'passed' : 'warning')}>
              Overall {run.overall_score}%
            </Badge>
          </div>
          <p className="text-xs text-slate-400 mt-0.5">
            {run.agent_name} ({run.agent_version}) · {run.evaluation_method}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
        {[
          ['Accuracy', run.accuracy_score],
          ['Faithfulness', run.faithfulness_score],
          ['Context Rel.', run.context_relevance_score],
          ['Retrieval Prec.', run.retrieval_precision_score],
          ['Task Compl.', run.task_completion_score],
          ['Tool Acc.', run.tool_accuracy_score],
        ].map(([label, score]) => (
          <Card key={String(label)} className="p-3.5 text-center">
            <div className="text-[11px] text-slate-400">{label}</div>
            <div className="text-lg font-semibold text-slate-100 tabular-nums mt-1">{score}%</div>
          </Card>
        ))}
      </div>

      <div className="space-y-3">
        {(run.results || []).map((res: any, idx: number) => (
          <Card key={res.id} className="p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-semibold text-slate-100">
                {res.passed ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                ) : (
                  <XCircle className="w-4 h-4 text-rose-400" />
                )}
                <span>Test Case #{idx + 1}: {res.prompt}</span>
              </div>
              <span className="text-slate-400 tabular-nums">{formatDuration(res.latency_ms)}</span>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              <div className="p-3 rounded-lg bg-[#080B12] border border-slate-800">
                <div className="text-[10px] uppercase text-slate-500 mb-1">Expected Answer</div>
                <p className="text-slate-300">{res.expected_answer}</p>
              </div>
              <div className="p-3 rounded-lg bg-[#080B12] border border-slate-800">
                <div className="text-[10px] uppercase text-slate-500 mb-1">Actual Agent Output</div>
                <p className="text-slate-200 whitespace-pre-wrap">{res.actual_output}</p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/70">
              <span className="text-slate-300">{res.judge_explanation}</span>
              <span className="text-[11px] font-mono text-[#22D3EE]">
                Acc {res.accuracy}% · Faith {res.faithfulness}% · Prec {res.retrieval_precision}%
              </span>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
};
