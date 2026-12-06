import React, { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Edit3,
  FileText,
  MessageSquare,
  Paperclip,
  Plus,
  RefreshCw,
  Send,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  API_BASE,
  IS_STATIC_PAGES,
  apiFetch,
  getStoredOrgId,
  getStoredToken,
  tryRefreshAccessToken,
} from '../lib/api';
import { staticStreamAssistantMessage } from '../lib/staticDemoAdapter';
import { Badge, Button, ConfirmDialog, EmptyState } from '../components/ui/Primitives';

const MODELS = [
  'nvidia/nemotron-3.5-lightning-30b-a3b',
  'nvidia/nemotron-3.5-bolt-e4b',
  'nvidia/nemotron-3.5-super-vl-120b-a12b',
  'nvidia/nemotron-3-ultra-550b-a55b',
  'mistralai/mistral-large-4-1t-a52b',
];

const MarkdownBlock: React.FC<{ content: string }> = ({ content }) => {
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const parts = content.split(/(```[\s\S]*?```)/g);

  const copyCode = (text: string, idx: number) => {
    navigator.clipboard.writeText(text);
    setCopiedIdx(idx);
    setTimeout(() => setCopiedIdx(null), 1500);
  };

  return (
    <div className="space-y-2 text-sm leading-relaxed text-slate-200">
      {parts.map((part, idx) => {
        if (part.startsWith('```') && part.endsWith('```')) {
          const inner = part.slice(3, -3);
          const firstNl = inner.indexOf('\n');
          const lang = firstNl > 0 ? inner.slice(0, firstNl).trim() : 'code';
          const code = firstNl > 0 ? inner.slice(firstNl + 1) : inner;
          return (
            <div key={idx} className="rounded-lg overflow-hidden border border-slate-700/80 bg-[#080B12] my-2">
              <div className="flex items-center justify-between px-3 py-1.5 bg-[#151E2D] border-b border-slate-800 text-[11px] text-slate-400">
                <span className="font-mono">{lang || 'text'}</span>
                <button
                  onClick={() => copyCode(code, idx)}
                  className="flex items-center gap-1 hover:text-slate-100"
                >
                  {copiedIdx === idx ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  {copiedIdx === idx ? 'Copied' : 'Copy'}
                </button>
              </div>
              <pre className="p-3 overflow-x-auto text-xs font-mono text-slate-200">{code}</pre>
            </div>
          );
        }

        return (
          <div key={idx} className="space-y-1.5 whitespace-pre-wrap">
            {part.split('\n').map((line, lIdx) => {
              if (line.startsWith('### ')) {
                return (
                  <h4 key={lIdx} className="text-sm font-semibold text-slate-100 pt-1">
                    {line.slice(4)}
                  </h4>
                );
              }
              if (line.startsWith('## ')) {
                return (
                  <h3 key={lIdx} className="text-base font-semibold text-slate-50 pt-1">
                    {line.slice(3)}
                  </h3>
                );
              }
              if (line.startsWith('> ')) {
                return (
                  <blockquote key={lIdx} className="border-l-2 border-[#3B82F6] pl-3 text-xs text-slate-400 italic">
                    {line.slice(2).replace(/\*/g, '')}
                  </blockquote>
                );
              }
              const formatted = line.split(/(\*\*.*?\*\*|`[^`]+`)/g).map((seg, sIdx) => {
                if (seg.startsWith('**') && seg.endsWith('**')) {
                  return (
                    <strong key={sIdx} className="font-semibold text-slate-100">
                      {seg.slice(2, -2)}
                    </strong>
                  );
                }
                if (seg.startsWith('`') && seg.endsWith('`')) {
                  return (
                    <code key={sIdx} className="px-1.5 py-0.5 rounded bg-[#151E2D] font-mono text-xs text-[#22D3EE]">
                      {seg.slice(1, -1)}
                    </code>
                  );
                }
                return <React.Fragment key={sIdx}>{seg}</React.Fragment>;
              });
              return <div key={lIdx}>{formatted}</div>;
            })}
          </div>
        );
      })}
    </div>
  );
};

export const AssistantPage: React.FC = () => {
  const { activeOrg, pushToast } = useApp();
  const queryClient = useQueryClient();

  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [streamText, setStreamText] = useState('');
  const [expandedSources, setExpandedSources] = useState<Record<string, boolean>>({});
  const [configOpen, setConfigOpen] = useState(false);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [renameId, setRenameId] = useState<string | null>(null);
  const [renameTitle, setRenameTitle] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; title: string } | null>(null);
  const [attaching, setAttaching] = useState(false);

  const endRef = useRef<HTMLDivElement>(null);

  const { data: conversations = [] } = useQuery({
    queryKey: ['assistant-convs', activeOrg?.id],
    queryFn: () => apiFetch<any[]>('/assistant/conversations'),
    enabled: !!activeOrg,
  });

  const { data: activeConv, refetch: refetchActive } = useQuery({
    queryKey: ['assistant-conv', activeConvId],
    queryFn: () => apiFetch<any>(`/assistant/conversations/${activeConvId}`),
    enabled: !!activeConvId,
  });

  const { data: collections = [] } = useQuery({
    queryKey: ['collections', activeOrg?.id],
    queryFn: () => apiFetch<any[]>('/context/collections'),
    enabled: !!activeOrg,
  });

  useEffect(() => {
    if (conversations.length > 0 && !activeConvId) {
      setActiveConvId(conversations[0].id);
    }
  }, [conversations, activeConvId]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeConv?.messages?.length, streamText]);

  const handleNewConversation = async (): Promise<string | null> => {
    try {
      const created = await apiFetch<any>('/assistant/conversations', {
        method: 'POST',
        body: JSON.stringify({ title: 'New Conversation' }),
      });
      await queryClient.invalidateQueries({ queryKey: ['assistant-convs'] });
      setActiveConvId(created.id);
      return created.id;
    } catch (err: any) {
      pushToast(err.message || 'Failed to create conversation', 'error');
      return null;
    }
  };

  const handleRename = async (id: string) => {
    if (!renameTitle.trim()) return;
    await apiFetch(`/assistant/conversations/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ title: renameTitle.trim() }),
    });
    setRenameId(null);
    queryClient.invalidateQueries({ queryKey: ['assistant-convs'] });
    queryClient.invalidateQueries({ queryKey: ['assistant-conv', id] });
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    await apiFetch(`/assistant/conversations/${deleteTarget.id}`, { method: 'DELETE' });
    if (activeConvId === deleteTarget.id) setActiveConvId(null);
    setDeleteTarget(null);
    queryClient.invalidateQueries({ queryKey: ['assistant-convs'] });
    pushToast('Conversation deleted', 'info');
  };

  const handleAttachFile = async (file: File) => {
    let convId = activeConvId;
    if (!convId) convId = await handleNewConversation();
    if (!convId) return;

    setAttaching(true);
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await apiFetch<any>(`/assistant/conversations/${convId}/attach`, {
        method: 'POST',
        body: form,
        rawBody: true,
      });
      pushToast(`Attached "${res.title}" (${res.chunk_count} chunks)`, 'success');
      refetchActive();
    } catch (err: any) {
      pushToast(err.message || 'Attachment failed', 'error');
    } finally {
      setAttaching(false);
    }
  };

  const sendMessage = async (promptText: string, regenerate = false) => {
    if (!promptText.trim() && !regenerate) return;
    let convId = activeConvId;
    if (!convId) convId = await handleNewConversation();
    if (!convId) return;

    setStreaming(true);
    setStreamText('');
    if (!regenerate) setInput('');

    const doFetch = async (): Promise<Response> => {
      const token = getStoredToken();
      const orgId = getStoredOrgId();
      return fetch(`${API_BASE}/assistant/conversations/${convId}/messages/stream`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(orgId ? { 'X-Organization-Id': orgId } : {}),
        },
        body: JSON.stringify({ content: promptText || 'regenerate', regenerate }),
      });
    };

    try {
      if (IS_STATIC_PAGES) {
        await staticStreamAssistantMessage(convId, promptText, regenerate, (tok) => {
          setStreamText((prev) => prev + tok);
        });
        await refetchActive();
        queryClient.invalidateQueries({ queryKey: ['assistant-convs'] });
        return;
      }
      let resp = await doFetch();
      if (resp.status === 401 && (await tryRefreshAccessToken())) {
        resp = await doFetch();
      }
      if (!resp.ok || !resp.body) {
        throw new Error(`Assistant request failed (${resp.status})`);
      }

      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split('\n\n');
        buffer = events.pop() || '';
        for (const ev of events) {
          const line = ev.trim();
          if (!line.startsWith('data:')) continue;
          const payload = JSON.parse(line.slice(5).trim());
          if (payload.type === 'token') {
            setStreamText((prev) => prev + (payload.text || ''));
          }
        }
      }

      await refetchActive();
      queryClient.invalidateQueries({ queryKey: ['assistant-convs'] });
    } catch (err: any) {
      pushToast(err.message || 'Failed to stream response', 'error');
    } finally {
      setStreaming(false);
      setStreamText('');
    }
  };

  const updateConvConfig = async (patch: Record<string, any>) => {
    if (!activeConvId) return;
    await apiFetch(`/assistant/conversations/${activeConvId}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    refetchActive();
  };

  const messages = activeConv?.messages || [];

  return (
    <div className="flex h-[calc(100vh-3.5rem)] bg-[#080B12]">
      {/* Left Conversation History Sidebar */}
      <aside className="w-64 shrink-0 bg-[#0B1019] border-r border-slate-800 flex flex-col">
        <div className="p-3 border-b border-slate-800">
          <Button className="w-full" size="sm" onClick={handleNewConversation}>
            <Plus className="w-4 h-4" /> New Conversation
          </Button>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {conversations.map((c) => (
            <div
              key={c.id}
              className={`group flex items-center justify-between gap-1 px-2.5 py-2 rounded-lg text-xs cursor-pointer transition-colors ${
                c.id === activeConvId
                  ? 'bg-[#1B2638] text-slate-100 border border-[#3B82F6]/30'
                  : 'text-slate-400 hover:bg-[#151E2D] hover:text-slate-200'
              }`}
              onClick={() => setActiveConvId(c.id)}
            >
              {renameId === c.id ? (
                <input
                  autoFocus
                  value={renameTitle}
                  onChange={(e) => setRenameTitle(e.target.value)}
                  onBlur={() => handleRename(c.id)}
                  onKeyDown={(e) => e.key === 'Enter' && handleRename(c.id)}
                  onClick={(e) => e.stopPropagation()}
                  className="flex-1 bg-[#080B12] px-1.5 py-0.5 rounded border border-[#3B82F6] text-slate-100"
                />
              ) : (
                <span className="flex items-center gap-2 truncate flex-1">
                  <MessageSquare className="w-3.5 h-3.5 shrink-0 text-[#22D3EE]" />
                  <span className="truncate">{c.title}</span>
                </span>
              )}

              <div className="hidden group-hover:flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                <button
                  onClick={() => {
                    setRenameId(c.id);
                    setRenameTitle(c.title);
                  }}
                  className="p-1 hover:text-slate-100"
                  title="Rename"
                >
                  <Edit3 className="w-3 h-3" />
                </button>
                <button
                  onClick={() => setDeleteTarget({ id: c.id, title: c.title })}
                  className="p-1 hover:text-rose-400"
                  title="Delete"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </aside>

      {/* Center Chat Workspace */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar */}
        <div className="px-5 py-2.5 border-b border-slate-800 bg-[#0B1019]/60 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Sparkles className="w-4 h-4 text-[#22D3EE] shrink-0" />
            <span className="text-sm font-semibold text-slate-100 truncate">
              {activeConv?.title || 'ContextOS AI Assistant'}
            </span>
            {(activeConv?.attached_document_ids?.length || 0) > 0 && (
              <Badge tone="purple">
                <FileText className="w-3 h-3" /> {activeConv.attached_document_ids.length} Attached
              </Badge>
            )}
          </div>
          <Button variant="secondary" size="sm" onClick={() => setConfigOpen((v) => !v)}>
            <SlidersHorizontal className="w-3.5 h-3.5" /> Preferences
          </Button>
        </div>

        {/* Messages Feed */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-8 py-6 space-y-6">
          {messages.length === 0 && !streaming ? (
            <div className="max-w-2xl mx-auto pt-10">
              <EmptyState
                icon={<Sparkles className="w-5 h-5 text-[#22D3EE]" />}
                title="ContextOS Enterprise Assistant"
                description="Ask questions grounded in your Context Hub collections, attach PDF/DOCX/CSV files, and inspect inline source citations."
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mt-4">
                {[
                  'What is our PTO carryover policy conflict between Employee Handbook and Leave Policy 2026?',
                  'What approval is required for AI agent disbursements over $10,000?',
                  'What is the P1 Critical Outage SLA for Enterprise Plus accounts?',
                  'Summarize the FY26 Enterprise Sales maximum standard discount rules.',
                ].map((q) => (
                  <button
                    key={q}
                    onClick={() => sendMessage(q)}
                    className="text-left p-3 rounded-xl bg-[#111827] hover:bg-[#151E2D] border border-slate-800 text-xs text-slate-300 transition-colors"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="max-w-3xl mx-auto space-y-5">
              {messages.map((msg: any, idx: number) => {
                const isLastAssistant =
                  msg.role === 'assistant' && idx === messages.length - 1 && !streaming;
                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-[90%] rounded-2xl px-4 py-3 ${
                        msg.role === 'user'
                          ? 'bg-[#3B82F6] text-white text-sm'
                          : 'bg-[#111827] border border-slate-800 w-full'
                      }`}
                    >
                      {msg.role === 'user' ? (
                        <div className="whitespace-pre-wrap">{msg.content}</div>
                      ) : (
                        <div className="space-y-3">
                          <MarkdownBlock content={msg.content} />

                          {msg.citations?.length > 0 && (
                            <div className="pt-2 border-t border-slate-800/70">
                              <button
                                onClick={() =>
                                  setExpandedSources((prev) => ({
                                    ...prev,
                                    [msg.id]: !prev[msg.id],
                                  }))
                                }
                                className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-400 hover:text-slate-200 transition-colors"
                              >
                                {expandedSources[msg.id] ? (
                                  <ChevronDown className="w-3.5 h-3.5" />
                                ) : (
                                  <ChevronRight className="w-3.5 h-3.5" />
                                )}
                                <span>Sources ({msg.citations.length})</span>
                              </button>
                              {expandedSources[msg.id] && (
                                <div className="flex flex-wrap gap-1.5 mt-2">
                                  {msg.citations.map((cit: any, cIdx: number) => (
                                    <span
                                      key={`${cit.document_id}-${cIdx}`}
                                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#080B12] border border-slate-800 text-[11px] text-slate-300"
                                    >
                                      <FileText className="w-3 h-3 text-[#22D3EE]" />
                                      <span>{cit.document_title}</span>
                                      {cit.page_number ? (
                                        <span className="text-slate-500">· p.{cit.page_number}</span>
                                      ) : null}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}

                          <div className="flex items-center gap-3 pt-1 text-[11px] text-slate-400">
                            <button
                              onClick={() => {
                                navigator.clipboard.writeText(msg.content);
                                setCopiedMsgId(msg.id);
                                setTimeout(() => setCopiedMsgId(null), 1500);
                              }}
                              className="flex items-center gap-1 hover:text-slate-100"
                            >
                              {copiedMsgId === msg.id ? (
                                <Check className="w-3.5 h-3.5 text-emerald-400" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                              {copiedMsgId === msg.id ? 'Copied' : 'Copy'}
                            </button>
                            {isLastAssistant && (
                              <button
                                onClick={() => sendMessage('', true)}
                                className="flex items-center gap-1 hover:text-slate-100"
                              >
                                <RefreshCw className="w-3.5 h-3.5" /> Regenerate
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}

              {streaming && (
                <div className="bg-[#111827] border border-slate-800 rounded-2xl px-4 py-3 space-y-2">
                  {streamText ? (
                    <MarkdownBlock content={streamText} />
                  ) : (
                    <div className="flex items-center gap-2 text-xs text-slate-400">
                      <span className="w-2 h-2 rounded-full bg-[#3B82F6] animate-pulse" />
                      <span>Thinking...</span>
                    </div>
                  )}
                </div>
              )}
              <div ref={endRef} />
            </div>
          )}
        </div>

        {/* Input Composer */}
        <div className="p-4 border-t border-slate-800 bg-[#0B1019]">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage(input);
            }}
            className="max-w-3xl mx-auto flex items-end gap-2"
          >
            <label
              className="p-2.5 rounded-xl bg-[#111827] hover:bg-[#151E2D] border border-slate-700 text-slate-300 cursor-pointer shrink-0"
              title="Attach PDF, DOCX, CSV, TXT, or Markdown file"
            >
              <Paperclip className="w-4 h-4" />
              <input
                type="file"
                accept=".pdf,.docx,.csv,.txt,.md"
                className="hidden"
                disabled={attaching}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleAttachFile(f);
                  e.target.value = '';
                }}
              />
            </label>
            <textarea
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  sendMessage(input);
                }
              }}
              placeholder={
                attaching
                  ? 'Indexing attached file...'
                  : 'Ask ContextOS Assistant (Shift+Enter for newline)...'
              }
              className="flex-1 px-3.5 py-2.5 rounded-xl bg-[#080B12] border border-slate-700 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-[#3B82F6] resize-none"
            />
            <Button type="submit" disabled={streaming || !input.trim()}>
              <Send className="w-4 h-4" />
            </Button>
          </form>
        </div>
      </div>

      {/* Right Configurable RAG & Model Drawer */}
      {configOpen && activeConv && (
        <aside className="w-72 shrink-0 bg-[#0B1019] border-l border-slate-800 p-4 space-y-4 overflow-y-auto text-xs">
          <div className="text-sm font-semibold text-slate-100">Assistant Parameters</div>
          <div>
            <label className="block text-slate-400 mb-1">NVIDIA Model</label>
            <select
              value={activeConv.model_name}
              onChange={(e) => updateConvConfig({ model_name: e.target.value })}
              className="w-full px-2.5 py-2 rounded-lg bg-[#080B12] border border-slate-700 text-slate-100"
            >
              {MODELS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-slate-400 mb-1">
              Temperature ({activeConv.temperature})
            </label>
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={activeConv.temperature}
              onChange={(e) => updateConvConfig({ temperature: parseFloat(e.target.value) })}
              className="w-full"
            />
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Max Tokens</label>
            <input
              type="number"
              min="256"
              max="16384"
              step="256"
              value={activeConv.max_tokens}
              onChange={(e) => updateConvConfig({ max_tokens: parseInt(e.target.value, 10) })}
              className="w-full px-2.5 py-1.5 rounded-lg bg-[#080B12] border border-slate-700 text-slate-100"
            />
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Top-K Chunks ({activeConv.top_k})</label>
            <input
              type="range"
              min="1"
              max="12"
              value={activeConv.top_k}
              onChange={(e) => updateConvConfig({ top_k: parseInt(e.target.value, 10) })}
              className="w-full"
            />
          </div>
          <div>
            <label className="block text-slate-400 mb-1">
              Relevance Threshold ({activeConv.score_threshold})
            </label>
            <input
              type="range"
              min="0"
              max="0.7"
              step="0.05"
              value={activeConv.score_threshold}
              onChange={(e) => updateConvConfig({ score_threshold: parseFloat(e.target.value) })}
              className="w-full"
            />
          </div>
          <div>
            <label className="block text-slate-400 mb-1.5">Context Collections Scope</label>
            <div className="space-y-1.5 max-h-40 overflow-y-auto bg-[#080B12] border border-slate-800 rounded-lg p-2.5">
              {collections.map((c) => {
                const checked = (activeConv.collection_ids || []).includes(c.id);
                return (
                  <label key={c.id} className="flex items-center gap-2 text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => {
                        const curr = activeConv.collection_ids || [];
                        const next = e.target.checked
                          ? [...curr, c.id]
                          : curr.filter((x: string) => x !== c.id);
                        updateConvConfig({ collection_ids: next });
                      }}
                    />
                    <span className="truncate">{c.name}</span>
                  </label>
                );
              })}
            </div>
          </div>
        </aside>
      )}

      <ConfirmDialog
        open={!!deleteTarget}
        title="Delete Conversation"
        message={`Permanently delete "${deleteTarget?.title}" and all its messages?`}
        confirmLabel="Delete"
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
