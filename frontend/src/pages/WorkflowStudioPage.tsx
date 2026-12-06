import React, { useCallback, useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  addEdge,
  Background,
  Connection,
  Controls,
  Edge,
  MarkerType,
  MiniMap,
  Node,
  ReactFlow,
  useEdgesState,
  useNodesState,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {
  Bot,
  CheckCircle2,
  Copy,
  Cpu,
  Database,
  Flag,
  GitBranch,
  History,
  Play,
  Plus,
  Redo2,
  Save,
  ShieldAlert,
  Square,
  Trash2,
  Undo2,
  Wrench,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiFetch, formatCurrency, formatDuration, formatRelativeTime } from '../lib/api';
import { Badge, Button, ConfirmDialog, statusTone } from '../components/ui/Primitives';

const NODE_LIBRARY = [
  { type: 'start', label: 'User Input', icon: Play, color: '#22C55E' },
  { type: 'llm', label: 'LLM', icon: Cpu, color: '#60A5FA' },
  { type: 'context', label: 'RAG Retrieval', icon: Database, color: '#22D3EE' },
  { type: 'agent', label: 'AI Agent', icon: Bot, color: '#3B82F6' },
  { type: 'tool', label: 'Tool Execution', icon: Wrench, color: '#F59E0B' },
  { type: 'condition', label: 'Condition', icon: GitBranch, color: '#8B5CF6' },
  { type: 'approval', label: 'Human Approval', icon: ShieldAlert, color: '#EF4444' },
  { type: 'end', label: 'Output', icon: Flag, color: '#94A3B8' },
];

export const WorkflowStudioPage: React.FC = () => {
  const { activeOrg, pushToast, environment } = useApp();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const { data: workflows = [] } = useQuery({
    queryKey: ['workflows', activeOrg?.id],
    queryFn: () => apiFetch<any[]>('/workflows'),
    enabled: !!activeOrg,
  });

  const { data: agents = [] } = useQuery({
    queryKey: ['agents', activeOrg?.id],
    queryFn: () => apiFetch<any[]>('/agents'),
    enabled: !!activeOrg,
  });

  const { data: tools = [] } = useQuery({
    queryKey: ['tools', activeOrg?.id],
    queryFn: () => apiFetch<any[]>('/tools'),
    enabled: !!activeOrg,
  });

  const [activeWfId, setActiveWfId] = useState<string>('');
  const [wfName, setWfName] = useState('Leave Policy Conflict Report');
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [history, setHistory] = useState<{ nodes: Node[]; edges: Edge[] }[]>([]);
  const [redoStack, setRedoStack] = useState<{ nodes: Node[]; edges: Edge[] }[]>([]);

  const [promptInput, setPromptInput] = useState(
    "Prepare a report on the company's employee leave policy and identify any policy conflicts."
  );
  const [running, setRunning] = useState(false);
  const [execResult, setExecResult] = useState<any>(null);
  const [bottomTab, setBottomTab] = useState<'logs' | 'history'>('logs');
  const [deleteOpen, setDeleteOpen] = useState(false);

  const { data: wfHistory = [], refetch: refetchHistory } = useQuery({
    queryKey: ['wf-history', activeWfId],
    queryFn: () => apiFetch<any[]>(`/workflows/${activeWfId}/executions`),
    enabled: !!activeWfId,
  });

  const buildNodeObj = (
    id: string,
    nodeType: string,
    rawLabel: string,
    pos: { x: number; y: number },
    agentId = '',
    config: Record<string, any> = {}
  ): Node => {
    const meta = NODE_LIBRARY.find((l) => l.type === nodeType) || NODE_LIBRARY[3];
    return {
      id,
      position: pos,
      data: {
        label: (
          <div className="px-3 py-2 min-w-[155px]">
            <div className="text-[10px] uppercase tracking-wider font-semibold" style={{ color: meta.color }}>
              {meta.label}
            </div>
            <div className="text-xs font-semibold text-slate-100 mt-0.5">{rawLabel}</div>
          </div>
        ),
        nodeType,
        rawLabel,
        agentId,
        config,
      },
      style: {
        backgroundColor: '#111827',
        border: `1.5px solid ${meta.color}`,
        color: '#F1F5F9',
        borderRadius: '10px',
      },
    };
  };

  const loadWorkflowIntoCanvas = useCallback(
    (wf: any) => {
      setActiveWfId(wf.id);
      setWfName(wf.name);
      const mappedNodes: Node[] = (wf.nodes || []).map((n: any) =>
        buildNodeObj(
          n.node_key,
          n.node_type,
          n.label,
          { x: n.position_x, y: n.position_y },
          n.agent_id || '',
          n.config || {}
        )
      );
      const mappedEdges: Edge[] = (wf.edges || []).map((e: any, idx: number) => ({
        id: e.id || `e_${idx}`,
        source: e.source_node_key,
        target: e.target_node_key,
        label: e.condition_label || '',
        animated: running,
        labelStyle: { fill: '#94A3B8', fontSize: 10 },
        labelBgStyle: { fill: '#080B12' },
        style: { stroke: '#3B82F6', strokeWidth: 1.75 },
        markerEnd: { type: MarkerType.ArrowClosed, color: '#3B82F6' },
      }));
      setNodes(mappedNodes);
      setEdges(mappedEdges);
      setSelectedNodeId(null);
    },
    [running, setEdges, setNodes]
  );

  useEffect(() => {
    if (workflows.length > 0 && !activeWfId) {
      loadWorkflowIntoCanvas(workflows[0]);
    }
  }, [workflows, activeWfId, loadWorkflowIntoCanvas]);

  const pushHistory = () => {
    setHistory((h) => [...h.slice(-15), { nodes, edges }]);
    setRedoStack([]);
  };

  const onConnect = useCallback(
    (params: Connection) => {
      pushHistory();
      setEdges((eds) =>
        addEdge(
          {
            ...params,
            style: { stroke: '#3B82F6', strokeWidth: 1.75 },
            markerEnd: { type: MarkerType.ArrowClosed, color: '#3B82F6' },
          },
          eds
        )
      );
    },
    [edges, nodes, setEdges]
  );

  const addNode = (nodeType: string, label: string, pos?: { x: number; y: number }) => {
    pushHistory();
    const id = `${nodeType}_${Date.now().toString().slice(-4)}`;
    const targetPos = pos || { x: 240 + nodes.length * 45, y: 140 + (nodes.length % 3) * 70 };
    const newNode = buildNodeObj(
      id,
      nodeType,
      label,
      targetPos,
      nodeType === 'agent' ? agents[0]?.id || '' : '',
      nodeType === 'tool' ? { tool_name: tools[0]?.name || 'Enterprise Search' } : {}
    );
    setNodes((nds) => [...nds, newNode]);
    setSelectedNodeId(id);
  };

  const handleDropOnCanvas = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const raw = e.dataTransfer.getData('application/contextos-node');
    if (!raw) return;
    const { type, label } = JSON.parse(raw);
    const bounds = e.currentTarget.getBoundingClientRect();
    addNode(type, label, {
      x: Math.max(20, e.clientX - bounds.left - 80),
      y: Math.max(20, e.clientY - bounds.top - 30),
    });
  };

  const handleUndo = () => {
    const prev = history[history.length - 1];
    if (!prev) return;
    setRedoStack((r) => [...r, { nodes, edges }]);
    setHistory((h) => h.slice(0, -1));
    setNodes(prev.nodes);
    setEdges(prev.edges);
  };

  const handleRedo = () => {
    const next = redoStack[redoStack.length - 1];
    if (!next) return;
    setHistory((h) => [...h, { nodes, edges }]);
    setRedoStack((r) => r.slice(0, -1));
    setNodes(next.nodes);
    setEdges(next.edges);
  };

  const handleSave = async () => {
    const payload = {
      name: wfName,
      description: 'Visual LangGraph workflow configured in ContextOS Workflow Studio',
      environment,
      nodes: nodes.map((n) => ({
        node_key: n.id,
        node_type: String(n.data.nodeType || 'agent'),
        label: String(n.data.rawLabel || n.id),
        agent_id: (n.data.agentId as string) || null,
        config: (n.data.config as Record<string, any>) || {},
        position_x: n.position.x,
        position_y: n.position.y,
      })),
      edges: edges.map((e) => ({
        source_node_key: e.source,
        target_node_key: e.target,
        condition_label: String(e.label || ''),
      })),
    };

    try {
      if (activeWfId) {
        await apiFetch(`/workflows/${activeWfId}`, { method: 'PUT', body: JSON.stringify(payload) });
        pushToast(`Saved workflow "${wfName}"`, 'success');
      } else {
        const created = await apiFetch<any>('/workflows', { method: 'POST', body: JSON.stringify(payload) });
        setActiveWfId(created.id);
        pushToast(`Created workflow "${wfName}"`, 'success');
      }
      queryClient.invalidateQueries({ queryKey: ['workflows'] });
    } catch (err: any) {
      pushToast(err.message || 'Save failed', 'error');
    }
  };

  const handleDuplicate = async () => {
    if (!activeWfId) return;
    const copy = await apiFetch<any>(`/workflows/${activeWfId}/duplicate`, { method: 'POST' });
    await queryClient.invalidateQueries({ queryKey: ['workflows'] });
    loadWorkflowIntoCanvas(copy);
    pushToast(`Duplicated as "${copy.name}"`, 'success');
  };

  const handleDeleteWorkflow = async () => {
    if (!activeWfId) return;
    await apiFetch(`/workflows/${activeWfId}`, { method: 'DELETE' });
    setDeleteOpen(false);
    setActiveWfId('');
    await queryClient.invalidateQueries({ queryKey: ['workflows'] });
    pushToast('Workflow deleted', 'warning');
  };

  const handleRun = async () => {
    if (!activeWfId) {
      pushToast('Save workflow first before executing', 'warning');
      return;
    }
    setRunning(true);
    setExecResult(null);
    setBottomTab('logs');
    setEdges((eds) => eds.map((e) => ({ ...e, animated: true })));
    try {
      const res = await apiFetch<any>(`/workflows/${activeWfId}/execute`, {
        method: 'POST',
        body: JSON.stringify({ prompt: promptInput, environment }),
      });
      setExecResult(res);
      refetchHistory();
      pushToast(
        res.status === 'awaiting_approval'
          ? 'Workflow paused at Governance Approval checkpoint'
          : `Workflow ${res.status} in ${formatDuration(res.duration_ms)}`,
        res.status === 'awaiting_approval' ? 'warning' : res.status === 'completed' ? 'success' : 'error'
      );
    } catch (err: any) {
      pushToast(err.message || 'Execution failed', 'error');
    } finally {
      setRunning(false);
      setEdges((eds) => eds.map((e) => ({ ...e, animated: false })));
    }
  };

  const selectedNode = nodes.find((n) => n.id === selectedNodeId);
  const currentWf = workflows.find((w) => w.id === activeWfId);

  const updateSelectedNode = (patch: { rawLabel?: string; agentId?: string; config?: Record<string, any> }) => {
    if (!selectedNode) return;
    setNodes((nds) =>
      nds.map((n) => {
        if (n.id !== selectedNode.id) return n;
        const nextLabel = patch.rawLabel ?? String(n.data.rawLabel);
        const nextConfig = patch.config ?? (n.data.config as Record<string, any>) ?? {};
        const nextAgent = patch.agentId ?? String(n.data.agentId || '');
        return buildNodeObj(n.id, String(n.data.nodeType), nextLabel, n.position, nextAgent, nextConfig);
      })
    );
  };

  return (
    <div className="flex flex-col h-[calc(100vh-3.5rem)] bg-[#080B12]">
      {/* Studio Top Toolbar */}
      <div className="px-4 py-2.5 bg-[#0B1019] border-b border-slate-800 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={activeWfId}
            onChange={(e) => {
              const wf = workflows.find((w) => w.id === e.target.value);
              if (wf) loadWorkflowIntoCanvas(wf);
            }}
            className="px-3 py-1.5 rounded-lg bg-[#111827] border border-slate-700 text-xs font-medium text-slate-100"
          >
            {workflows.map((wf) => (
              <option key={wf.id} value={wf.id}>
                {wf.name}
              </option>
            ))}
          </select>
          <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-[#151E2D] text-slate-300">
            {currentWf?.version || 'v1.0.0'}
          </span>
          <button
            onClick={() => {
              setActiveWfId('');
              setWfName('New LangGraph Workflow');
              setNodes([buildNodeObj('start_1', 'start', 'User Input', { x: 80, y: 150 })]);
              setEdges([]);
            }}
            className="px-2.5 py-1.5 rounded-lg bg-[#151E2D] hover:bg-[#1B2638] text-xs text-slate-300 flex items-center gap-1"
          >
            <Plus className="w-3.5 h-3.5" /> New
          </button>
          {activeWfId && (
            <>
              <button
                onClick={handleDuplicate}
                className="p-1.5 rounded-lg bg-[#151E2D] hover:bg-[#1B2638] text-slate-300"
                title="Duplicate Workflow"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => setDeleteOpen(true)}
                className="p-1.5 rounded-lg bg-[#151E2D] hover:bg-rose-500/20 text-slate-400 hover:text-rose-400"
                title="Delete Workflow"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </>
          )}
          <div className="flex items-center gap-1 ml-1">
            <button
              onClick={handleUndo}
              disabled={!history.length}
              className="p-1.5 rounded bg-[#111827] border border-slate-800 text-slate-400 hover:text-slate-100 disabled:opacity-40"
              title="Undo"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={handleRedo}
              disabled={!redoStack.length}
              className="p-1.5 rounded bg-[#111827] border border-slate-800 text-slate-400 hover:text-slate-100 disabled:opacity-40"
              title="Redo"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-1 max-w-xl">
          <input
            value={promptInput}
            onChange={(e) => setPromptInput(e.target.value)}
            placeholder="Enter prompt to run workflow..."
            className="flex-1 px-3 py-1.5 rounded-lg bg-[#080B12] border border-slate-700 text-xs text-slate-100"
          />
          <Button variant="secondary" size="sm" onClick={handleSave}>
            <Save className="w-3.5 h-3.5" /> Save
          </Button>
          {running ? (
            <Button variant="danger" size="sm" onClick={() => setRunning(false)}>
              <Square className="w-3.5 h-3.5" /> Stop
            </Button>
          ) : (
            <Button size="sm" onClick={handleRun}>
              <Play className="w-3.5 h-3.5" /> Run Workflow
            </Button>
          )}
        </div>
      </div>

      {/* Studio Body */}
      <div className="flex-1 min-h-0 flex">
        {/* Left Node Library (Click or Drag-and-Drop) */}
        <aside className="w-56 shrink-0 bg-[#0B1019] border-r border-slate-800 p-3 overflow-y-auto hidden md:block">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 mb-2.5">
            Node Library (Drag or Click)
          </div>
          <div className="space-y-1.5">
            {NODE_LIBRARY.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.type}
                  draggable
                  onDragStart={(e) =>
                    e.dataTransfer.setData(
                      'application/contextos-node',
                      JSON.stringify({ type: item.type, label: item.label })
                    )
                  }
                  onClick={() => addNode(item.type, item.label)}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg bg-[#111827] hover:bg-[#151E2D] border border-slate-800 text-xs text-slate-200 transition-colors text-left cursor-grab active:cursor-grabbing"
                >
                  <Icon className="w-4 h-4 shrink-0" style={{ color: item.color }} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Center Canvas + Bottom Logs/History */}
        <div className="flex-1 min-w-0 flex flex-col">
          <div
            className="flex-1 min-h-0 relative"
            onDragOver={(e) => e.preventDefault()}
            onDrop={handleDropOnCanvas}
          >
            <ReactFlow
              nodes={nodes}
              edges={edges}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onConnect={onConnect}
              onNodeClick={(_, n) => setSelectedNodeId(n.id)}
              fitView
            >
              <Background color="#1E293B" gap={20} />
              <Controls />
              <MiniMap nodeColor="#3B82F6" maskColor="rgba(8,11,18,0.75)" />
            </ReactFlow>
          </div>

          <div className="h-52 bg-[#0B1019] border-t border-slate-800 flex flex-col">
            <div className="px-4 py-1.5 border-b border-slate-800/80 flex items-center justify-between text-xs">
              <div className="flex items-center gap-3">
                <button
                  onClick={() => setBottomTab('logs')}
                  className={`py-1 font-semibold border-b-2 ${
                    bottomTab === 'logs'
                      ? 'border-[#3B82F6] text-slate-100'
                      : 'border-transparent text-slate-400'
                  }`}
                >
                  LangGraph Execution Logs
                </button>
                <button
                  onClick={() => setBottomTab('history')}
                  className={`py-1 font-semibold border-b-2 flex items-center gap-1.5 ${
                    bottomTab === 'history'
                      ? 'border-[#3B82F6] text-slate-100'
                      : 'border-transparent text-slate-400'
                  }`}
                >
                  <History className="w-3.5 h-3.5" /> Execution History ({wfHistory.length})
                </button>
                {execResult && (
                  <>
                    <Badge tone={statusTone(execResult.status)} dot>
                      {execResult.status}
                    </Badge>
                    <span className="text-slate-400 tabular-nums">
                      {formatDuration(execResult.duration_ms)} · {execResult.total_tokens} tok ·{' '}
                      {formatCurrency(execResult.estimated_cost)}
                    </span>
                  </>
                )}
              </div>
              {execResult?.execution_id && (
                <div className="flex items-center gap-3">
                  {execResult.status === 'awaiting_approval' && (
                    <button
                      onClick={() => navigate('/governance')}
                      className="text-amber-400 hover:underline font-medium"
                    >
                      Open Governance Approval →
                    </button>
                  )}
                  <button
                    onClick={() => navigate(`/traces/${execResult.execution_id}`)}
                    className="text-[#22D3EE] hover:underline font-medium"
                  >
                    Inspect Full Trace →
                  </button>
                </div>
              )}
            </div>

            {bottomTab === 'logs' ? (
              <div className="flex-1 overflow-y-auto p-3 grid grid-cols-1 lg:grid-cols-2 gap-3 text-xs">
                <div className="space-y-1.5">
                  {!execResult && !running && (
                    <div className="text-slate-500">
                      Click <strong>Run Workflow</strong> to compile and execute this graph via LangGraph.
                    </div>
                  )}
                  {running && (
                    <div className="text-[#22D3EE] animate-pulse">
                      Executing LangGraph workflow nodes...
                    </div>
                  )}
                  {(execResult?.steps || []).map((st: any) => (
                    <div
                      key={st.id}
                      className="flex items-center justify-between px-2.5 py-1.5 rounded bg-[#111827] border border-slate-800"
                    >
                      <span className="flex items-center gap-2 truncate">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        <span className="text-slate-200 truncate">{st.title}</span>
                      </span>
                      <span className="text-[11px] font-mono text-slate-400 shrink-0 ml-2">
                        {st.latency_ms}ms
                      </span>
                    </div>
                  ))}
                </div>
                <div className="bg-[#080B12] border border-slate-800 rounded-lg p-3 overflow-y-auto">
                  <div className="text-[10px] uppercase tracking-wider text-slate-500 mb-1">
                    Consolidated Output
                  </div>
                  <pre className="text-xs text-slate-200 whitespace-pre-wrap font-sans">
                    {execResult?.final_output || execResult?.error_message || 'Execution output will appear here.'}
                  </pre>
                </div>
              </div>
            ) : (
              <div className="flex-1 overflow-y-auto p-3 space-y-1.5 text-xs">
                {wfHistory.map((ex) => (
                  <div
                    key={ex.id}
                    onClick={() => navigate(`/traces/${ex.id}`)}
                    className="flex items-center justify-between px-3 py-2 rounded-lg bg-[#111827] hover:bg-[#151E2D] border border-slate-800 cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Badge tone={statusTone(ex.status)} dot>
                        {ex.status}
                      </Badge>
                      <span className="text-slate-200 truncate max-w-md">{ex.input_prompt}</span>
                    </div>
                    <div className="text-slate-400 tabular-nums shrink-0 ml-3">
                      {formatDuration(ex.duration_ms)} · {ex.total_tokens} tok · {formatRelativeTime(ex.created_at)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right Node Configuration Panel */}
        <aside className="w-64 shrink-0 bg-[#0B1019] border-l border-slate-800 p-4 overflow-y-auto hidden lg:block">
          <div className="text-xs font-semibold text-slate-200 mb-3">Node Configuration</div>
          {selectedNode ? (
            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-slate-400 mb-1">Node Key</label>
                <div className="px-2.5 py-1.5 rounded bg-[#111827] border border-slate-800 font-mono text-[11px] text-slate-300">
                  {selectedNode.id}
                </div>
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Display Label</label>
                <input
                  value={String(selectedNode.data.rawLabel || '')}
                  onChange={(e) => updateSelectedNode({ rawLabel: e.target.value })}
                  className="w-full px-2.5 py-1.5 rounded bg-[#080B12] border border-slate-700 text-slate-100"
                />
              </div>
              {selectedNode.data.nodeType === 'agent' && (
                <div>
                  <label className="block text-slate-400 mb-1">Assigned Agent</label>
                  <select
                    value={String(selectedNode.data.agentId || '')}
                    onChange={(e) => updateSelectedNode({ agentId: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded bg-[#080B12] border border-slate-700 text-slate-100"
                  >
                    <option value="">Select Agent...</option>
                    {agents.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {selectedNode.data.nodeType === 'llm' && (
                <div>
                  <label className="block text-slate-400 mb-1">LLM System Prompt</label>
                  <textarea
                    rows={3}
                    value={String((selectedNode.data.config as any)?.system_prompt || '')}
                    onChange={(e) =>
                      updateSelectedNode({
                        config: { ...(selectedNode.data.config as any), system_prompt: e.target.value },
                      })
                    }
                    placeholder="Instructions for this LLM node..."
                    className="w-full px-2.5 py-1.5 rounded bg-[#080B12] border border-slate-700 text-slate-100"
                  />
                </div>
              )}
              {selectedNode.data.nodeType === 'tool' && (
                <div>
                  <label className="block text-slate-400 mb-1">Registered Tool</label>
                  <select
                    value={String((selectedNode.data.config as any)?.tool_name || '')}
                    onChange={(e) =>
                      updateSelectedNode({
                        config: { ...(selectedNode.data.config as any), tool_name: e.target.value },
                      })
                    }
                    className="w-full px-2.5 py-1.5 rounded bg-[#080B12] border border-slate-700 text-slate-100"
                  >
                    {tools.map((t) => (
                      <option key={t.id} value={t.name}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {selectedNode.data.nodeType === 'condition' && (
                <div>
                  <label className="block text-slate-400 mb-1">Match Keyword (optional)</label>
                  <input
                    value={String((selectedNode.data.config as any)?.keyword || '')}
                    onChange={(e) =>
                      updateSelectedNode({
                        config: { ...(selectedNode.data.config as any), keyword: e.target.value },
                      })
                    }
                    placeholder="e.g., policy"
                    className="w-full px-2.5 py-1.5 rounded bg-[#080B12] border border-slate-700 text-slate-100"
                  />
                </div>
              )}
              <div className="pt-2">
                <Button
                  variant="danger"
                  size="sm"
                  className="w-full"
                  onClick={() => {
                    pushHistory();
                    setNodes((nds) => nds.filter((n) => n.id !== selectedNode.id));
                    setEdges((eds) =>
                      eds.filter((e) => e.source !== selectedNode.id && e.target !== selectedNode.id)
                    );
                    setSelectedNodeId(null);
                  }}
                >
                  <Trash2 className="w-3.5 h-3.5" /> Remove Node
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-3 text-xs text-slate-400">
              <div>
                <label className="block text-slate-400 mb-1">Workflow Name</label>
                <input
                  value={wfName}
                  onChange={(e) => setWfName(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded bg-[#080B12] border border-slate-700 text-slate-100"
                />
              </div>
              <p className="leading-relaxed">
                Drag or click nodes from the left palette, connect edges, and click Save & Run Workflow.
              </p>
            </div>
          )}
        </aside>
      </div>

      <ConfirmDialog
        open={deleteOpen}
        title="Delete Workflow"
        message={`Delete "${wfName}"? Existing execution traces will remain preserved.`}
        confirmLabel="Delete"
        onConfirm={handleDeleteWorkflow}
        onCancel={() => setDeleteOpen(false)}
      />
    </div>
  );
};
