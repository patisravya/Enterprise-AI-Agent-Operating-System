import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Background,
  Controls,
  Edge,
  MarkerType,
  Node,
  ReactFlow,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {
  BookOpen,
  Database,
  Eye,
  FileText,
  FolderLock,
  History,
  Layers,
  Network,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiFetch, formatBytes, formatRelativeTime } from '../lib/api';
import { Badge, Button, Card, ConfirmDialog, Modal, StatCard, Tabs, statusTone } from '../components/ui/Primitives';

const ENTITY_COLORS: Record<string, { bg: string; border: string; text: string }> = {
  Employee: { bg: '#172554', border: '#3B82F6', text: '#93C5FD' },
  Department: { bg: '#164E63', border: '#22D3EE', text: '#A5F3FC' },
  Policy: { bg: '#3B0764', border: '#8B5CF6', text: '#DDD6FE' },
  Product: { bg: '#064E3B', border: '#22C55E', text: '#86EFAC' },
  Customer: { bg: '#451A03', border: '#F59E0B', text: '#FDE68A' },
  Project: { bg: '#1E293B', border: '#64748B', text: '#CBD5E1' },
  Document: { bg: '#111827', border: '#94A3B8', text: '#E2E8F0' },
};

export const ContextHubPage: React.FC = () => {
  const { activeOrg, pushToast } = useApp();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState('documents');

  // Upload state
  const [dragActive, setDragActive] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadColId, setUploadColId] = useState('');
  const [chunkSize, setChunkSize] = useState(520);
  const [chunkOverlap, setChunkOverlap] = useState(80);
  const [deleteDocTarget, setDeleteDocTarget] = useState<{ id: string; name: string } | null>(null);
  const [inspectDoc, setInspectDoc] = useState<any>(null);
  const [docVersions, setDocVersions] = useState<any[]>([]);
  const [docChunks, setDocChunks] = useState<any[]>([]);
  const [textModalOpen, setTextModalOpen] = useState(false);
  const [textTitle, setTextTitle] = useState('');
  const [textContent, setTextContent] = useState('');

  // Collection modal
  const [colModalOpen, setColModalOpen] = useState(false);
  const [colName, setColName] = useState('');
  const [colDesc, setColDesc] = useState('');
  const [colAccess, setColAccess] = useState('restricted');

  // Glossary state
  const [glossarySearch, setGlossarySearch] = useState('');
  const [termModalOpen, setTermModalOpen] = useState(false);
  const [termName, setTermName] = useState('');
  const [termDef, setTermDef] = useState('');
  const [termCat, setTermCat] = useState('Governance');

  // Knowledge Graph selected node
  const [selectedEntity, setSelectedEntity] = useState<any>(null);

  // Search Playground state
  const [searchQuery, setSearchQuery] = useState('annual leave PTO carryover policy conflict');
  const [searchMode, setSearchMode] = useState<'hybrid' | 'semantic' | 'keyword'>('hybrid');
  const [searchAgentId, setSearchAgentId] = useState('');
  const [searchCollectionId, setSearchCollectionId] = useState('');
  const [searchFileType, setSearchFileType] = useState('');
  const [searchRes, setSearchRes] = useState<any>(null);
  const [searching, setSearching] = useState(false);

  const { data: stats } = useQuery({
    queryKey: ['context-stats', activeOrg?.id],
    queryFn: () => apiFetch<any>('/context/stats'),
    enabled: !!activeOrg,
  });

  const { data: documents = [] } = useQuery({
    queryKey: ['context-docs', activeOrg?.id],
    queryFn: () => apiFetch<any[]>('/context/documents'),
    enabled: !!activeOrg,
  });

  const { data: collections = [] } = useQuery({
    queryKey: ['collections', activeOrg?.id],
    queryFn: () => apiFetch<any[]>('/context/collections'),
    enabled: !!activeOrg,
  });

  const { data: glossary = [] } = useQuery({
    queryKey: ['context-glossary', activeOrg?.id],
    queryFn: () => apiFetch<any[]>('/context/glossary'),
    enabled: !!activeOrg,
  });

  const { data: graphData } = useQuery({
    queryKey: ['context-entities', activeOrg?.id],
    queryFn: () => apiFetch<{ entities: any[]; relationships: any[] }>('/context/entities'),
    enabled: !!activeOrg,
  });

  const { data: agents = [] } = useQuery({
    queryKey: ['agents', activeOrg?.id],
    queryFn: () => apiFetch<any[]>('/agents'),
    enabled: !!activeOrg,
  });

  const handleFileUpload = async (file: File) => {
    setUploading(true);
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('chunk_size', String(chunkSize));
      form.append('chunk_overlap', String(chunkOverlap));
      if (uploadColId) form.append('collection_id', uploadColId);
      const res = await apiFetch<any>('/context/upload', {
        method: 'POST',
        body: form,
        rawBody: true,
      });
      pushToast(`Indexed "${res.title}" (${res.chunk_count} chunks)`, 'success');
      queryClient.invalidateQueries({ queryKey: ['context-docs'] });
      queryClient.invalidateQueries({ queryKey: ['context-stats'] });
      queryClient.invalidateQueries({ queryKey: ['collections'] });
    } catch (err: any) {
      pushToast(err.message || 'Upload failed', 'error');
    } finally {
      setUploading(false);
    }
  };

  const handleDeleteDoc = async (id: string, name: string) => {
    await apiFetch(`/context/documents/${id}`, { method: 'DELETE' });
    pushToast(`Deleted ${name}`, 'warning');
    queryClient.invalidateQueries({ queryKey: ['context-docs'] });
    queryClient.invalidateQueries({ queryKey: ['context-stats'] });
  };

  const handleOpenInspect = async (doc: any) => {
    setInspectDoc(doc);
    const [vers, chunks] = await Promise.all([
      apiFetch<any[]>(`/context/documents/${doc.id}/versions`),
      apiFetch<any[]>(`/context/documents/${doc.id}/chunks`),
    ]);
    setDocVersions(vers);
    setDocChunks(chunks);
  };

  const handleReindex = async (doc: any) => {
    const res = await apiFetch<any>(`/context/documents/${doc.id}/reindex`, {
      method: 'POST',
      body: JSON.stringify({ chunk_size: chunkSize, chunk_overlap: chunkOverlap }),
    });
    pushToast(`Re-indexed "${doc.title}" (${res.chunk_count} chunks, v${res.version})`, 'success');
    queryClient.invalidateQueries({ queryKey: ['context-docs'] });
    queryClient.invalidateQueries({ queryKey: ['context-stats'] });
  };

  const handleAddText = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/context/text', {
      method: 'POST',
      body: JSON.stringify({
        title: textTitle,
        content: textContent,
        collection_id: uploadColId || collections[0]?.id || null,
      }),
    });
    pushToast('Text knowledge indexed into Context Hub', 'success');
    setTextModalOpen(false);
    setTextTitle('');
    setTextContent('');
    queryClient.invalidateQueries({ queryKey: ['context-docs'] });
    queryClient.invalidateQueries({ queryKey: ['context-stats'] });
  };

  const handleCreateCollection = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/context/collections', {
      method: 'POST',
      body: JSON.stringify({ name: colName, description: colDesc, access_level: colAccess }),
    });
    pushToast(`Collection "${colName}" created`, 'success');
    setColModalOpen(false);
    setColName('');
    setColDesc('');
    queryClient.invalidateQueries({ queryKey: ['collections'] });
    queryClient.invalidateQueries({ queryKey: ['context-stats'] });
  };

  const handleAddTerm = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/context/glossary', {
      method: 'POST',
      body: JSON.stringify({ term: termName, definition: termDef, category: termCat }),
    });
    pushToast(`Added glossary term "${termName}"`, 'success');
    setTermModalOpen(false);
    setTermName('');
    setTermDef('');
    queryClient.invalidateQueries({ queryKey: ['context-glossary'] });
  };

  const handleSearch = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setSearching(true);
    try {
      const res = await apiFetch<any>('/context/search', {
        method: 'POST',
        body: JSON.stringify({
          query: searchQuery,
          mode: searchMode,
          agent_id: searchAgentId || null,
          collection_id: searchCollectionId || null,
          file_type: searchFileType || null,
          top_k: 6,
        }),
      });
      setSearchRes(res);
      if (res.access_denied) {
        pushToast('Access denied by Context RBAC policy (logged to Governance)', 'warning');
      }
    } catch (err: any) {
      pushToast(err.message || 'Search failed', 'error');
    } finally {
      setSearching(false);
    }
  };

  // Layout Knowledge Graph nodes in a clean radial/grid pattern
  const { rfNodes, rfEdges } = useMemo(() => {
    const ents = graphData?.entities || [];
    const rels = graphData?.relationships || [];
    const nodes: Node[] = ents.map((ent, idx) => {
      const angle = (idx / Math.max(ents.length, 1)) * Math.PI * 2;
      const radius = idx % 2 === 0 ? 250 : 140;
      const cx = 380 + Math.cos(angle) * radius;
      const cy = 220 + Math.sin(angle) * radius;
      const palette = ENTITY_COLORS[ent.category] || ENTITY_COLORS.Document;
      return {
        id: ent.id,
        position: { x: cx, y: cy },
        data: {
          label: (
            <div className="px-2.5 py-1.5 text-center">
              <div className="text-[9px] uppercase tracking-wider opacity-75">{ent.category}</div>
              <div className="text-xs font-semibold">{ent.name}</div>
            </div>
          ),
          entity: ent,
        },
        style: {
          backgroundColor: palette.bg,
          border: `1.5px solid ${palette.border}`,
          color: palette.text,
          borderRadius: '10px',
          minWidth: 135,
        },
      };
    });

    const edges: Edge[] = rels.map((r) => ({
      id: r.id,
      source: r.source_entity_id,
      target: r.target_entity_id,
      label: r.relationship_type,
      labelStyle: { fill: '#94A3B8', fontSize: 10 },
      labelBgStyle: { fill: '#080B12' },
      style: { stroke: r.relationship_type === 'CONFLICTS_WITH' ? '#EF4444' : '#3B82F6', strokeWidth: 1.5 },
      markerEnd: { type: MarkerType.ArrowClosed, color: '#3B82F6' },
    }));
    return { rfNodes: nodes, rfEdges: edges };
  }, [graphData]);

  const filteredGlossary = glossary.filter(
    (g) =>
      g.term.toLowerCase().includes(glossarySearch.toLowerCase()) ||
      g.definition.toLowerCase().includes(glossarySearch.toLowerCase())
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-50 tracking-tight">Context Hub</h1>
          <p className="text-sm text-slate-400 mt-0.5">
            Your organization's unified knowledge, embeddings, ontology, and RBAC context layer.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => setTextModalOpen(true)}>
            <Plus className="w-3.5 h-3.5" /> Add Text Knowledge
          </Button>
          <Button size="sm" onClick={() => setColModalOpen(true)}>
            <FolderLock className="w-3.5 h-3.5" /> New Collection
          </Button>
        </div>
      </div>

      {/* Top Statistics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Total Documents"
          value={stats?.total_documents ?? 0}
          delta="Indexed"
          comparison="PyPDF / DOCX / CSV"
          sparkColor="#3B82F6"
          icon={<FileText className="w-4 h-4 text-blue-400" />}
        />
        <StatCard
          label="Knowledge Collections"
          value={stats?.total_collections ?? 0}
          delta="RBAC Protected"
          comparison="agent-scoped"
          sparkColor="#22D3EE"
          icon={<Database className="w-4 h-4 text-cyan-400" />}
        />
        <StatCard
          label="Indexed Chunks"
          value={stats?.indexed_chunks ?? 0}
          delta="ChromaDB"
          comparison="vector + hybrid"
          sparkColor="#8B5CF6"
          icon={<Layers className="w-4 h-4 text-violet-400" />}
        />
        <StatCard
          label="Total Entities"
          value={stats?.total_entities ?? 0}
          delta="Ontology Graph"
          comparison="cross-linked"
          sparkColor="#22C55E"
          icon={<Network className="w-4 h-4 text-emerald-400" />}
        />
      </div>

      <Tabs
        active={tab}
        onChange={setTab}
        tabs={[
          { id: 'documents', label: 'Documents', count: documents.length },
          { id: 'collections', label: 'Collections', count: collections.length },
          { id: 'glossary', label: 'Business Glossary', count: glossary.length },
          { id: 'graph', label: 'Knowledge Graph', count: graphData?.entities?.length ?? 0 },
          { id: 'playground', label: 'Search Playground' },
        ]}
      />

      {tab === 'documents' && (
        <div className="space-y-4">
          {/* Drag-and-Drop Upload Zone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              const f = e.dataTransfer.files?.[0];
              if (f) handleFileUpload(f);
            }}
            className={`border-2 border-dashed rounded-xl p-6 text-center transition-colors ${
              dragActive
                ? 'border-[#3B82F6] bg-[#3B82F6]/10'
                : 'border-slate-800 bg-[#0B1019]/70 hover:border-slate-700'
            }`}
          >
            <Upload className="w-6 h-6 text-[#22D3EE] mx-auto mb-2" />
            <div className="text-sm font-medium text-slate-200">
              {uploading ? 'Extracting, chunking & indexing into ChromaDB...' : 'Drop PDF, DOCX, CSV, or Markdown files here'}
            </div>
            <p className="text-xs text-slate-400 mt-1">
              Documents are automatically parsed, split into semantic chunks, embedded, and indexed.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 mt-4">
              <select
                value={uploadColId}
                onChange={(e) => setUploadColId(e.target.value)}
                className="px-3 py-1.5 rounded-lg bg-[#111827] border border-slate-700 text-xs text-slate-200"
              >
                <option value="">Default Collection</option>
                {collections.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <label className="flex items-center gap-1.5 text-[11px] text-slate-400">
                Chunk Size
                <input
                  type="number"
                  min={150}
                  max={2000}
                  step={50}
                  value={chunkSize}
                  onChange={(e) => setChunkSize(Number(e.target.value))}
                  className="w-20 px-2 py-1 rounded bg-[#111827] border border-slate-700 text-slate-200"
                />
              </label>
              <label className="flex items-center gap-1.5 text-[11px] text-slate-400">
                Overlap
                <input
                  type="number"
                  min={0}
                  max={400}
                  step={20}
                  value={chunkOverlap}
                  onChange={(e) => setChunkOverlap(Number(e.target.value))}
                  className="w-16 px-2 py-1 rounded bg-[#111827] border border-slate-700 text-slate-200"
                />
              </label>
              <label className="cursor-pointer px-3.5 py-1.5 rounded-lg bg-[#3B82F6] hover:bg-blue-500 text-xs font-medium text-white">
                Browse File
                <input
                  type="file"
                  accept=".pdf,.docx,.csv,.txt,.md"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleFileUpload(f);
                  }}
                />
              </label>
            </div>
          </div>

          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#0B1019] text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="px-4 py-3 font-medium">File Name</th>
                    <th className="px-4 py-3 font-medium">Collection</th>
                    <th className="px-4 py-3 font-medium">Type</th>
                    <th className="px-4 py-3 font-medium text-right">Size</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 font-medium text-right">Chunks</th>
                    <th className="px-4 py-3 font-medium text-right">Last Indexed</th>
                    <th className="px-4 py-3 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {documents.map((doc) => (
                    <tr key={doc.id} className="hover:bg-[#151E2D]">
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-100">{doc.title}</div>
                        <div className="text-[11px] font-mono text-slate-500">{doc.file_name}</div>
                      </td>
                      <td className="px-4 py-3 text-slate-300">{doc.collection_name}</td>
                      <td className="px-4 py-3">
                        <Badge tone="info">{doc.file_type}</Badge>
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-slate-400">
                        {formatBytes(doc.file_size)}
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={statusTone(doc.status)} dot>
                          {doc.status}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-slate-200">{doc.chunk_count}</td>
                      <td className="px-4 py-3 text-right text-slate-400">
                        {formatRelativeTime(doc.last_indexed_at)}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            onClick={() => handleOpenInspect(doc)}
                            className="p-1.5 rounded hover:bg-[#1B2638] text-slate-400 hover:text-[#22D3EE]"
                            title="Inspect Chunks & Version History"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => handleReindex(doc)}
                            className="p-1.5 rounded hover:bg-[#1B2638] text-slate-400 hover:text-blue-400"
                            title="Re-index Document"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => setDeleteDocTarget({ id: doc.id, name: doc.file_name })}
                            className="p-1.5 rounded hover:bg-rose-500/10 text-slate-400 hover:text-rose-400"
                            title="Delete document"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {tab === 'collections' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {collections.map((col) => {
            const allowedNames = agents
              .filter((a) => (col.allowed_agent_ids || []).includes(a.id))
              .map((a) => a.name);
            return (
              <Card key={col.id} className="p-5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-100">{col.name}</h3>
                    <p className="text-xs text-slate-400 mt-1">{col.description}</p>
                  </div>
                  <Badge tone={col.access_level === 'public' ? 'success' : 'warning'}>
                    {col.access_level}
                  </Badge>
                </div>
                <div className="flex items-center justify-between pt-2 border-t border-slate-800/70 text-xs">
                  <span className="text-slate-400">
                    Documents: <strong className="text-slate-100 tabular-nums">{col.document_count}</strong>
                  </span>
                  <div className="flex flex-wrap gap-1 justify-end">
                    {allowedNames.length > 0 ? (
                      allowedNames.map((n) => (
                        <Badge key={n} tone="neutral">
                          {n}
                        </Badge>
                      ))
                    ) : (
                      <span className="text-slate-500">All agents</span>
                    )}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {tab === 'glossary' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative w-72">
              <Search className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
              <input
                value={glossarySearch}
                onChange={(e) => setGlossarySearch(e.target.value)}
                placeholder="Filter business terms..."
                className="w-full pl-9 pr-3 py-2 rounded-lg bg-[#111827] border border-slate-800 text-xs text-slate-100"
              />
            </div>
            <Button size="sm" onClick={() => setTermModalOpen(true)}>
              <BookOpen className="w-3.5 h-3.5" /> Add Term
            </Button>
          </div>
          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#0B1019] text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="px-4 py-3 font-medium">Term</th>
                    <th className="px-4 py-3 font-medium">Definition</th>
                    <th className="px-4 py-3 font-medium">Category</th>
                    <th className="px-4 py-3 font-medium">Related Entities</th>
                    <th className="px-4 py-3 font-medium">Owner</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {filteredGlossary.map((g) => (
                    <tr key={g.id} className="hover:bg-[#151E2D]">
                      <td className="px-4 py-3 font-semibold text-[#22D3EE] whitespace-nowrap">{g.term}</td>
                      <td className="px-4 py-3 text-slate-300 max-w-md">{g.definition}</td>
                      <td className="px-4 py-3">
                        <Badge tone="purple">{g.category}</Badge>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1">
                          {(g.related_entities || []).map((rel: string) => (
                            <Badge key={rel} tone="neutral">
                              {rel}
                            </Badge>
                          ))}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-400 whitespace-nowrap">{g.owner}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {tab === 'graph' && (
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
          <Card className="lg:col-span-3 h-[520px] overflow-hidden relative">
            <ReactFlow
              nodes={rfNodes}
              edges={rfEdges}
              fitView
              onNodeClick={(_, node) => setSelectedEntity(node.data?.entity)}
            >
              <Background color="#1E293B" gap={18} />
              <Controls />
            </ReactFlow>
            <div className="absolute top-3 left-3 flex flex-wrap gap-1.5 bg-[#0B1019]/90 border border-slate-800 rounded-lg p-2">
              {Object.entries(ENTITY_COLORS).map(([cat, pal]) => (
                <span
                  key={cat}
                  className="px-2 py-0.5 rounded text-[10px] font-medium"
                  style={{ backgroundColor: pal.bg, border: `1px solid ${pal.border}`, color: pal.text }}
                >
                  {cat}
                </span>
              ))}
            </div>
          </Card>

          <Card className="p-4 space-y-3">
            <h3 className="text-sm font-semibold text-slate-100">Entity Inspector</h3>
            {selectedEntity ? (
              <div className="space-y-3 text-xs">
                <div>
                  <Badge tone="info">{selectedEntity.category}</Badge>
                  <div className="text-base font-semibold text-slate-100 mt-1.5">{selectedEntity.name}</div>
                  <p className="text-slate-400 mt-1">{selectedEntity.description}</p>
                </div>
                <div className="pt-2 border-t border-slate-800">
                  <div className="text-[11px] font-semibold text-slate-400 uppercase mb-1.5">
                    Connected Relationships
                  </div>
                  <div className="space-y-1.5">
                    {(graphData?.relationships || [])
                      .filter(
                        (r) =>
                          r.source_entity_id === selectedEntity.id ||
                          r.target_entity_id === selectedEntity.id
                      )
                      .map((r) => {
                        const src = graphData?.entities.find((e) => e.id === r.source_entity_id);
                        const tgt = graphData?.entities.find((e) => e.id === r.target_entity_id);
                        return (
                          <div key={r.id} className="p-2 rounded bg-[#080B12] border border-slate-800 text-[11px]">
                            <span className="text-slate-200">{src?.name}</span>{' '}
                            <span className="text-[#22D3EE] font-mono">→ {r.relationship_type} →</span>{' '}
                            <span className="text-slate-200">{tgt?.name}</span>
                          </div>
                        );
                      })}
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-400">
                Click any node in the Knowledge Graph to inspect its category, metadata, and ontology links.
              </p>
            )}
          </Card>
        </div>
      )}

      {tab === 'playground' && (
        <div className="space-y-4">
          <Card className="p-5 space-y-4">
            <form onSubmit={handleSearch} className="space-y-3">
              <div className="flex flex-col sm:flex-row gap-2">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                  <input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Ask or search enterprise context..."
                    className="w-full pl-10 pr-4 py-2.5 rounded-lg bg-[#080B12] border border-slate-700 text-sm text-slate-100 focus:outline-none focus:border-[#3B82F6]"
                  />
                </div>
                <Button type="submit" disabled={searching}>
                  <Sparkles className="w-4 h-4" />
                  {searching ? 'Searching...' : 'Retrieve Context'}
                </Button>
              </div>

              <div className="flex flex-wrap items-center gap-3 text-xs">
                <div className="flex items-center bg-[#080B12] border border-slate-800 rounded-lg p-0.5">
                  {(['hybrid', 'semantic', 'keyword'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setSearchMode(m)}
                      className={`px-3 py-1 rounded-md capitalize font-medium ${
                        searchMode === m ? 'bg-[#1B2638] text-[#22D3EE]' : 'text-slate-400'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>

                <select
                  value={searchAgentId}
                  onChange={(e) => setSearchAgentId(e.target.value)}
                  className="px-3 py-1.5 rounded-lg bg-[#080B12] border border-slate-800 text-slate-200"
                >
                  <option value="">Simulate As: Administrator (All Access)</option>
                  {agents.map((a) => (
                    <option key={a.id} value={a.id}>
                      Simulate Agent RBAC: {a.name}
                    </option>
                  ))}
                </select>

                <select
                  value={searchCollectionId}
                  onChange={(e) => setSearchCollectionId(e.target.value)}
                  className="px-3 py-1.5 rounded-lg bg-[#080B12] border border-slate-800 text-slate-200"
                >
                  <option value="">All Collections</option>
                  {collections.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>

                <select
                  value={searchFileType}
                  onChange={(e) => setSearchFileType(e.target.value)}
                  className="px-3 py-1.5 rounded-lg bg-[#080B12] border border-slate-800 text-slate-200"
                >
                  <option value="">All File Types</option>
                  <option value="PDF">PDF</option>
                  <option value="DOCX">DOCX</option>
                  <option value="CSV">CSV</option>
                  <option value="MD">MD</option>
                </select>
              </div>
            </form>
          </Card>

          {searchRes?.access_denied && (
            <Card className="p-4 border-rose-500/40 bg-rose-500/10 flex items-start gap-3">
              <ShieldAlert className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
              <div className="text-xs">
                <div className="font-semibold text-rose-300">Context Access Blocked by Governance Policy</div>
                <p className="text-rose-200/80 mt-0.5">{searchRes.denied_reason}</p>
              </div>
            </Card>
          )}

          {searchRes && !searchRes.access_denied && (
            <div className="space-y-3">
              {searchRes.blocked_collections?.length > 0 && (
                <div className="text-xs text-amber-400 bg-amber-500/10 border border-amber-500/20 px-3 py-2 rounded-lg">
                  Filtered out unauthorized collections for selected agent: {searchRes.blocked_collections.join(', ')}
                </div>
              )}
              {(searchRes.results || []).map((chunk: any) => (
                <Card key={chunk.chunk_id} className="p-4 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Badge tone="info">{chunk.file_type}</Badge>
                      <span className="text-sm font-semibold text-slate-100">{chunk.document_title}</span>
                      <span className="text-xs text-slate-400">· {chunk.collection_name}</span>
                      <span className="text-[11px] font-mono text-slate-500">
                        p.{chunk.page_number || 1} · chunk #{chunk.chunk_index}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 text-xs tabular-nums">
                      <Badge tone="success">Score {(chunk.score * 100).toFixed(1)}%</Badge>
                      <span className="text-[11px] text-slate-400">
                        sem:{chunk.semantic_score} · kw:{chunk.keyword_score}
                      </span>
                    </div>
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed bg-[#080B12] p-3 rounded-lg border border-slate-800">
                    {chunk.content}
                  </p>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Modals */}
      <Modal open={textModalOpen} onClose={() => setTextModalOpen(false)} title="Add Text Knowledge">
        <form onSubmit={handleAddText} className="space-y-3 text-xs">
          <div>
            <label className="block text-slate-300 mb-1">Title</label>
            <input
              required
              value={textTitle}
              onChange={(e) => setTextTitle(e.target.value)}
              placeholder="Q4 Remote Work Addendum"
              className="w-full px-3 py-2 rounded-lg bg-[#080B12] border border-slate-700 text-slate-100"
            />
          </div>
          <div>
            <label className="block text-slate-300 mb-1">Knowledge Content</label>
            <textarea
              required
              rows={5}
              value={textContent}
              onChange={(e) => setTextContent(e.target.value)}
              placeholder="Paste enterprise policy or runbook text..."
              className="w-full px-3 py-2 rounded-lg bg-[#080B12] border border-slate-700 text-slate-100"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" type="button" onClick={() => setTextModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Index Knowledge</Button>
          </div>
        </form>
      </Modal>

      <Modal open={colModalOpen} onClose={() => setColModalOpen(false)} title="Create Knowledge Collection">
        <form onSubmit={handleCreateCollection} className="space-y-3 text-xs">
          <div>
            <label className="block text-slate-300 mb-1">Collection Name</label>
            <input
              required
              value={colName}
              onChange={(e) => setColName(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#080B12] border border-slate-700 text-slate-100"
            />
          </div>
          <div>
            <label className="block text-slate-300 mb-1">Description</label>
            <input
              required
              value={colDesc}
              onChange={(e) => setColDesc(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#080B12] border border-slate-700 text-slate-100"
            />
          </div>
          <div>
            <label className="block text-slate-300 mb-1">Access Level</label>
            <select
              value={colAccess}
              onChange={(e) => setColAccess(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#080B12] border border-slate-700 text-slate-100"
            >
              <option value="restricted">Restricted (RBAC Agent List)</option>
              <option value="internal">Internal</option>
              <option value="public">Public (All Org Agents)</option>
            </select>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" type="button" onClick={() => setColModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Create Collection</Button>
          </div>
        </form>
      </Modal>

      <Modal open={termModalOpen} onClose={() => setTermModalOpen(false)} title="Add Business Glossary Term">
        <form onSubmit={handleAddTerm} className="space-y-3 text-xs">
          <div>
            <label className="block text-slate-300 mb-1">Term</label>
            <input
              required
              value={termName}
              onChange={(e) => setTermName(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#080B12] border border-slate-700 text-slate-100"
            />
          </div>
          <div>
            <label className="block text-slate-300 mb-1">Category</label>
            <input
              required
              value={termCat}
              onChange={(e) => setTermCat(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#080B12] border border-slate-700 text-slate-100"
            />
          </div>
          <div>
            <label className="block text-slate-300 mb-1">Definition</label>
            <textarea
              required
              rows={3}
              value={termDef}
              onChange={(e) => setTermDef(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#080B12] border border-slate-700 text-slate-100"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" type="button" onClick={() => setTermModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Save Term</Button>
          </div>
        </form>
      </Modal>

      {/* Document Inspector & Version History Modal */}
      <Modal
        open={!!inspectDoc}
        onClose={() => setInspectDoc(null)}
        title={inspectDoc?.title || 'Document Inspector'}
        subtitle={`${inspectDoc?.file_name || ''} · v${inspectDoc?.version || '1.0'}`}
      >
        <div className="space-y-4 text-xs">
          <div>
            <div className="flex items-center gap-1.5 font-semibold text-slate-200 mb-2">
              <History className="w-3.5 h-3.5 text-[#22D3EE]" /> Version History
            </div>
            <div className="space-y-1.5">
              {docVersions.map((v) => (
                <div
                  key={v.id}
                  className="flex items-center justify-between px-3 py-2 rounded-lg bg-[#080B12] border border-slate-800"
                >
                  <span className="font-mono text-[#22D3EE]">v{v.version}</span>
                  <span className="text-slate-300">{v.chunk_count} chunks</span>
                  <span className="text-slate-400">by {v.created_by}</span>
                  <span className="text-slate-500">{formatRelativeTime(v.created_at)}</span>
                </div>
              ))}
            </div>
          </div>

          <div>
            <div className="font-semibold text-slate-200 mb-2">
              Indexed Chunks & Page Citations ({docChunks.length})
            </div>
            <div className="space-y-2 max-h-60 overflow-y-auto">
              {docChunks.map((ch) => (
                <div key={ch.id} className="p-2.5 rounded-lg bg-[#080B12] border border-slate-800">
                  <div className="text-[11px] font-mono text-slate-400 mb-1">
                    Page {ch.page_number} · {ch.section_title || `Chunk #${ch.chunk_index}`} · {ch.token_count} tok
                  </div>
                  <p className="text-slate-300 leading-relaxed">{ch.content}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={!!deleteDocTarget}
        title="Delete Document"
        message={`Delete "${deleteDocTarget?.name}" and remove all its vectors from ChromaDB?`}
        confirmLabel="Delete"
        onConfirm={() => {
          if (deleteDocTarget) handleDeleteDoc(deleteDocTarget.id, deleteDocTarget.name);
          setDeleteDocTarget(null);
        }}
        onCancel={() => setDeleteDocTarget(null)}
      />
    </div>
  );
};
