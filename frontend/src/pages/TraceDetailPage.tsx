import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Clock, ShieldAlert, XCircle } from 'lucide-react';
import { apiFetch, formatCurrency, formatDuration, formatNumber } from '../lib/api';
import { Badge, Card, Skeleton, statusTone } from '../components/ui/Primitives';

export const TraceDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [selectedStepId, setSelectedStepId] = useState<string | null>(null);

  const { data: trace, isLoading } = useQuery({
    queryKey: ['trace', id],
    queryFn: () => apiFetch<any>(`/traces/${id}`),
    enabled: !!id,
  });

  if (isLoading || !trace) return <Skeleton className="h-96" />;

  const activeStep =
    trace.steps?.find((s: any) => s.id === selectedStepId) || trace.steps?.[0] || null;

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <button
          onClick={() => navigate('/traces')}
          className="p-2 rounded-lg bg-[#111827] border border-slate-800 text-slate-400 hover:text-slate-100"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-xl font-semibold text-slate-50 font-mono">Trace {trace.id.slice(0, 12)}</h1>
            <Badge tone={statusTone(trace.status)} dot>
              {trace.status}
            </Badge>
            {trace.inference_mode !== 'nvidia_live' && (
              <Badge tone="warning">Demo Mode</Badge>
            )}
          </div>
          <p className="text-xs text-slate-400 mt-0.5 font-mono">
            OTel Trace ID: {trace.otel_trace_id || 'N/A'} · Triggered by {trace.triggered_by}
          </p>
        </div>
      </div>

      {/* Trace Metadata Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <Card className="p-3.5">
          <div className="text-[11px] text-slate-400">Agent / Workflow</div>
          <div className="text-xs font-semibold text-slate-100 mt-1 truncate">{trace.agent_name}</div>
          <div className="text-[11px] text-slate-400 truncate">{trace.workflow_name}</div>
        </Card>
        <Card className="p-3.5">
          <div className="text-[11px] text-slate-400">Model</div>
          <div className="text-xs font-mono text-slate-100 mt-1 truncate">{trace.model_name}</div>
        </Card>
        <Card className="p-3.5">
          <div className="text-[11px] text-slate-400">Total Tokens</div>
          <div className="text-sm font-semibold text-slate-100 tabular-nums mt-1">
            {formatNumber(trace.total_tokens)}
          </div>
          <div className="text-[10px] text-slate-500">
            in {trace.input_tokens} / out {trace.output_tokens}
          </div>
        </Card>
        <Card className="p-3.5">
          <div className="text-[11px] text-slate-400">Estimated Cost</div>
          <div className="text-sm font-semibold text-amber-400 tabular-nums mt-1">
            {formatCurrency(trace.estimated_cost)}
          </div>
        </Card>
        <Card className="p-3.5">
          <div className="text-[11px] text-slate-400">Latency</div>
          <div className="text-sm font-semibold text-slate-100 tabular-nums mt-1">
            {formatDuration(trace.duration_ms)}
          </div>
        </Card>
      </div>

      {/* Input & Output */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card className="p-4 space-y-2">
          <div className="text-xs font-semibold text-slate-300">Input Prompt</div>
          <pre className="p-3 rounded-lg bg-[#080B12] border border-slate-800 text-xs text-slate-200 whitespace-pre-wrap">
            {trace.input_prompt}
          </pre>
        </Card>
        <Card className="p-4 space-y-2">
          <div className="text-xs font-semibold text-slate-300">Final Output</div>
          <pre className="p-3 rounded-lg bg-[#080B12] border border-slate-800 text-xs text-slate-200 whitespace-pre-wrap max-h-56 overflow-y-auto">
            {trace.final_output || trace.error_message}
          </pre>
        </Card>
      </div>

      {/* Chronological Timeline + Span Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
        <Card className="lg:col-span-2 p-4 space-y-2">
          <h3 className="text-sm font-semibold text-slate-100 mb-3">Chronological Execution Timeline</h3>
          <div className="space-y-2">
            {(trace.steps || []).map((st: any) => {
              const isSelected = activeStep?.id === st.id;
              return (
                <button
                  key={st.id}
                  onClick={() => setSelectedStepId(st.id)}
                  className={`w-full text-left p-3 rounded-lg border transition-colors flex items-start justify-between gap-2 ${
                    isSelected
                      ? 'bg-[#1B2638] border-[#3B82F6]/60'
                      : 'bg-[#080B12] border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    {st.status === 'completed' ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    ) : st.status === 'blocked' ? (
                      <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    ) : st.status === 'failed' ? (
                      <XCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    ) : (
                      <Clock className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-slate-100 truncate">
                        {st.step_order}. {st.title}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        {st.agent_name} · <span className="font-mono">{st.step_type}</span>
                      </div>
                    </div>
                  </div>
                  <span className="text-[11px] font-mono text-slate-400 shrink-0">{st.latency_ms}ms</span>
                </button>
              );
            })}
          </div>
        </Card>

        <Card className="lg:col-span-3 p-5 space-y-4">
          <h3 className="text-sm font-semibold text-slate-100">Step Span Inspector</h3>
          {activeStep ? (
            <div className="space-y-3 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={statusTone(activeStep.status)} dot>
                  {activeStep.status}
                </Badge>
                <span className="font-mono text-[11px] text-slate-400">
                  span_id={activeStep.otel_span_id}
                </span>
                <span className="text-slate-400 tabular-nums">
                  tokens={activeStep.tokens_used} · latency={activeStep.latency_ms}ms
                </span>
              </div>
              {activeStep.error_detail && (
                <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300">
                  {activeStep.error_detail}
                </div>
              )}
              <div>
                <div className="text-slate-400 font-medium mb-1">Input Payload</div>
                <pre className="p-3 rounded-lg bg-[#080B12] border border-slate-800 font-mono text-[11px] text-slate-300 overflow-x-auto">
                  {JSON.stringify(activeStep.input_payload, null, 2)}
                </pre>
              </div>
              <div>
                <div className="text-slate-400 font-medium mb-1">Output Payload & Metadata</div>
                <pre className="p-3 rounded-lg bg-[#080B12] border border-slate-800 font-mono text-[11px] text-slate-300 overflow-x-auto max-h-64">
                  {JSON.stringify(activeStep.output_payload, null, 2)}
                </pre>
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-400">No execution steps recorded for this trace.</p>
          )}
        </Card>
      </div>
    </div>
  );
};
