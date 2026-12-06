import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { History, Play, Plus, Radar, Server, ShieldAlert, Wrench } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiFetch, formatRelativeTime } from '../lib/api';
import { Badge, Button, Card, Drawer, Modal, statusTone } from '../components/ui/Primitives';

export const ToolRegistryPage: React.FC = () => {
  const { activeOrg, pushToast } = useApp();
  const queryClient = useQueryClient();

  const [registerOpen, setRegisterOpen] = useState(false);
  const [selectedTool, setSelectedTool] = useState<any>(null);
  const [toolLogs, setToolLogs] = useState<any[]>([]);
  const [mcpCaps, setMcpCaps] = useState<any[]>([]);
  const [testAgentId, setTestAgentId] = useState('');
  const [testInputJson, setTestInputJson] = useState('{"query": "leave policy"}');
  const [testResult, setTestResult] = useState<any>(null);
  const [testing, setTesting] = useState(false);

  // Register tool form
  const [tName, setTName] = useState('');
  const [tCat, setTCat] = useState('MCP');
  const [tProto, setTProto] = useState('mcp');
  const [tUrl, setTUrl] = useState('mcp://internal.acmetech.local/bridge');
  const [tDesc, setTDesc] = useState('');
  const [tReqApp, setTReqApp] = useState(false);
  const [tInSchema, setTInSchema] = useState(
    '{"type": "object", "required": ["query"], "properties": {"query": {"type": "string"}}}'
  );
  const [tOutSchema, setTOutSchema] = useState(
    '{"type": "object", "properties": {"result": {"type": "object"}}}'
  );

  const { data: tools = [] } = useQuery({
    queryKey: ['tools', activeOrg?.id],
    queryFn: () => apiFetch<any[]>('/tools'),
    enabled: !!activeOrg,
  });

  const { data: agents = [] } = useQuery({
    queryKey: ['agents', activeOrg?.id],
    queryFn: () => apiFetch<any[]>('/agents'),
    enabled: !!activeOrg,
  });

  const loadLogs = async (toolId: string) => {
    try {
      const logs = await apiFetch<any[]>(`/tools/${toolId}/logs`);
      setToolLogs(logs);
    } catch {
      setToolLogs([]);
    }
  };

  const openConfigure = (tool: any) => {
    setSelectedTool(tool);
    setTestResult(null);
    setMcpCaps([]);
    loadLogs(tool.id);
    if (tool.slug.includes('calculator')) setTestInputJson('{"expression": "480000 * 0.15"}');
    else if (tool.slug.includes('crm')) setTestInputJson('{"account_name": "GlobalFin Corp"}');
    else if (tool.slug.includes('financial'))
      setTestInputJson('{"amount_usd": 15000, "cost_center": "FIN-Q4"}');
    else setTestInputJson('{"query": "employee leave policy"}');
  };

  const handleDiscoverMcp = async () => {
    if (!selectedTool) return;
    const res = await apiFetch<any>(`/tools/${selectedTool.id}/discover-mcp`, { method: 'POST' });
    setMcpCaps(res.discovered_capabilities || []);
    pushToast(`Discovered ${res.discovered_capabilities?.length || 0} MCP capabilities`, 'info');
  };

  const handleTestTool = async () => {
    if (!selectedTool) return;
    setTesting(true);
    setTestResult(null);
    try {
      const parsed = JSON.parse(testInputJson || '{}');
      const res = await apiFetch<any>(`/tools/${selectedTool.id}/execute`, {
        method: 'POST',
        body: JSON.stringify({ agent_id: testAgentId || null, input_data: parsed }),
      });
      setTestResult(res);
      loadLogs(selectedTool.id);
      pushToast(
        res.status === 'pending_approval'
          ? 'Tool paused for Governance approval'
          : res.status === 'blocked'
          ? 'Tool blocked by agent permissions'
          : 'Tool executed successfully',
        res.status === 'success' ? 'success' : 'warning'
      );
      queryClient.invalidateQueries({ queryKey: ['tools'] });
    } catch (err: any) {
      pushToast(err.message || 'Tool execution failed', 'error');
    } finally {
      setTesting(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/tools', {
        method: 'POST',
        body: JSON.stringify({
          name: tName,
          category: tCat,
          protocol: tProto,
          endpoint_url: tUrl,
          description: tDesc,
          requires_approval: tReqApp,
          input_schema: JSON.parse(tInSchema),
          output_schema: JSON.parse(tOutSchema),
          auth_config: { type: 'bearer' },
        }),
      });
      pushToast(`Registered tool "${tName}"`, 'success');
      setRegisterOpen(false);
      setTName('');
      setTDesc('');
      queryClient.invalidateQueries({ queryKey: ['tools'] });
    } catch (err: any) {
      pushToast(err.message || 'Failed to register tool', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-50 tracking-tight">Tool Registry</h1>
          <p className="text-sm text-slate-400 mt-0.5">
            Connect agents to enterprise APIs, databases, and Model Context Protocol (MCP) servers.
          </p>
        </div>
        <Button onClick={() => setRegisterOpen(true)}>
          <Plus className="w-4 h-4" /> Register Tool / MCP Server
        </Button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {tools.map((tool) => (
          <Card key={tool.id} className="p-5 flex flex-col justify-between gap-4">
            <div>
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-[#151E2D] border border-slate-700/80 flex items-center justify-center text-[#22D3EE]">
                    {tool.protocol === 'mcp' ? <Server className="w-5 h-5" /> : <Wrench className="w-5 h-5" />}
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-slate-100">{tool.name}</h3>
                    <div className="text-[11px] text-slate-400">
                      {tool.category} · <span className="uppercase font-mono">{tool.protocol}</span>
                    </div>
                  </div>
                </div>
                <Badge tone={statusTone(tool.status)} dot>
                  {tool.status}
                </Badge>
              </div>

              <p className="text-xs text-slate-400 mt-3 leading-relaxed">{tool.description}</p>

              <div className="flex flex-wrap gap-1.5 mt-3">
                <Badge tone="neutral">{tool.required_permission}</Badge>
                {tool.requires_approval && (
                  <Badge tone="warning">
                    <ShieldAlert className="w-3 h-3" /> Requires HITL Approval
                  </Badge>
                )}
              </div>
            </div>

            <div className="pt-3 border-t border-slate-800/80 flex items-center justify-between text-xs">
              <div className="text-slate-400">
                <span className="text-slate-200 font-semibold tabular-nums">{tool.assigned_agents_count}</span>{' '}
                agents · {formatRelativeTime(tool.last_executed_at)}
              </div>
              <Button variant="secondary" size="sm" onClick={() => openConfigure(tool)}>
                Configure & Test
              </Button>
            </div>
          </Card>
        ))}
      </div>

      <Drawer
        open={!!selectedTool}
        onClose={() => setSelectedTool(null)}
        title={selectedTool?.name || 'Tool Inspector'}
        subtitle={selectedTool?.endpoint_url}
      >
        {selectedTool && (
          <div className="space-y-4 text-xs">
            {selectedTool.protocol === 'mcp' && (
              <div className="space-y-2">
                <Button variant="secondary" size="sm" onClick={handleDiscoverMcp}>
                  <Radar className="w-3.5 h-3.5 text-[#22D3EE]" /> Discover MCP Capabilities
                </Button>
                {mcpCaps.length > 0 && (
                  <div className="p-2.5 rounded-lg bg-[#080B12] border border-slate-800 space-y-1">
                    {mcpCaps.map((c) => (
                      <div key={c.name} className="flex justify-between gap-2">
                        <span className="font-mono text-[#22D3EE]">{c.name}</span>
                        <span className="text-slate-400">{c.description}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div>
              <div className="text-slate-400 font-medium mb-1">Input JSON Schema</div>
              <pre className="p-3 rounded-lg bg-[#080B12] border border-slate-800 font-mono text-[11px] text-slate-300 overflow-x-auto">
                {JSON.stringify(selectedTool.input_schema, null, 2)}
              </pre>
            </div>

            <div className="pt-3 border-t border-slate-800 space-y-3">
              <h4 className="text-sm font-semibold text-slate-100">Test Tool Execution</h4>
              <div>
                <label className="block text-slate-400 mb-1">Execute As Agent (optional RBAC check)</label>
                <select
                  value={testAgentId}
                  onChange={(e) => setTestAgentId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[#080B12] border border-slate-700 text-slate-100"
                >
                  <option value="">Operator Direct Test</option>
                  {agents.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Input JSON Payload</label>
                <textarea
                  rows={3}
                  value={testInputJson}
                  onChange={(e) => setTestInputJson(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[#080B12] border border-slate-700 font-mono text-[11px] text-slate-100"
                />
              </div>
              <Button onClick={handleTestTool} disabled={testing} className="w-full">
                <Play className="w-3.5 h-3.5" />
                {testing ? 'Executing Tool...' : 'Run Tool Test'}
              </Button>

              {testResult && (
                <div className="space-y-2 pt-2">
                  <Badge tone={statusTone(testResult.status)} dot>
                    {testResult.status}
                  </Badge>
                  <pre className="p-3 rounded-lg bg-[#080B12] border border-slate-800 font-mono text-[11px] text-slate-200 overflow-x-auto max-h-48">
                    {JSON.stringify(testResult, null, 2)}
                  </pre>
                </div>
              )}
            </div>

            <div className="pt-3 border-t border-slate-800 space-y-2">
              <div className="flex items-center gap-1.5 font-semibold text-slate-200">
                <History className="w-3.5 h-3.5 text-slate-400" /> Recent Tool Execution Logs ({toolLogs.length})
              </div>
              {toolLogs.length === 0 ? (
                <div className="text-slate-500">No executions logged yet for this tool.</div>
              ) : (
                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                  {toolLogs.map((l) => (
                    <div key={l.id} className="p-2 rounded bg-[#080B12] border border-slate-800 flex justify-between gap-2">
                      <span className="truncate text-slate-300">
                        <Badge tone={statusTone(l.status)}>{l.status}</Badge> {l.agent_name}
                      </span>
                      <span className="text-slate-500 tabular-nums shrink-0">
                        {l.duration_ms}ms · {formatRelativeTime(l.created_at)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Drawer>

      <Modal
        open={registerOpen}
        onClose={() => setRegisterOpen(false)}
        title="Register Enterprise Tool or MCP Server"
      >
        <form onSubmit={handleRegister} className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-300 mb-1">Tool Name</label>
              <input
                required
                value={tName}
                onChange={(e) => setTName(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[#080B12] border border-slate-700 text-slate-100"
              />
            </div>
            <div>
              <label className="block text-slate-300 mb-1">Protocol</label>
              <select
                value={tProto}
                onChange={(e) => setTProto(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[#080B12] border border-slate-700 text-slate-100"
              >
                <option value="mcp">MCP (Model Context Protocol)</option>
                <option value="rest">REST API Connector</option>
                <option value="internal">Internal Tool</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-300 mb-1">Category</label>
              <input
                value={tCat}
                onChange={(e) => setTCat(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[#080B12] border border-slate-700 text-slate-100"
              />
            </div>
            <div>
              <label className="block text-slate-300 mb-1">Endpoint / MCP URI</label>
              <input
                value={tUrl}
                onChange={(e) => setTUrl(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[#080B12] border border-slate-700 text-slate-100 font-mono"
              />
            </div>
          </div>
          <div>
            <label className="block text-slate-300 mb-1">Description</label>
            <input
              required
              value={tDesc}
              onChange={(e) => setTDesc(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#080B12] border border-slate-700 text-slate-100"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-300 mb-1">Input Schema (JSON)</label>
              <textarea
                rows={3}
                value={tInSchema}
                onChange={(e) => setTInSchema(e.target.value)}
                className="w-full px-2.5 py-2 rounded-lg bg-[#080B12] border border-slate-700 font-mono text-[11px] text-slate-100"
              />
            </div>
            <div>
              <label className="block text-slate-300 mb-1">Output Schema (JSON)</label>
              <textarea
                rows={3}
                value={tOutSchema}
                onChange={(e) => setTOutSchema(e.target.value)}
                className="w-full px-2.5 py-2 rounded-lg bg-[#080B12] border border-slate-700 font-mono text-[11px] text-slate-100"
              />
            </div>
          </div>
          <label className="flex items-center gap-2 text-slate-300">
            <input type="checkbox" checked={tReqApp} onChange={(e) => setTReqApp(e.target.checked)} />
            Require Human-in-the-Loop Governance approval before execution
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" type="button" onClick={() => setRegisterOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Register Tool</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
