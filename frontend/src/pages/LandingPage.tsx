import React, { useState } from 'react';
import {
  Activity,
  ArrowRight,
  Bot,
  ChevronDown,
  Cpu,
  Database,
  GitBranch,
  Layers,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';

interface LandingPageProps {
  onNavigateAuth: (mode: 'login' | 'register', redirectPath?: string) => void;
}

const INTEGRATIONS = [
  'NVIDIA NIM',
  'LangGraph',
  'ChromaDB',
  'OpenTelemetry',
  'PostgreSQL',
  'Salesforce CRM',
  'MCP Bridge',
  'Workday HR',
];

const CAPABILITIES = [
  {
    id: 'context-hub',
    icon: Database,
    title: 'Shared Context Hub',
    description:
      'Ingest PDFs, DOCX, CSVs, and Markdown with semantic embeddings, hybrid retrieval, knowledge graphs, and collection-level RBAC.',
  },
  {
    id: 'workflow-studio',
    icon: GitBranch,
    title: 'LangGraph Workflow Studio',
    description:
      'Visually compose multi-agent pipelines with conditional routing, tool nodes, retries, and human-in-the-loop approval checkpoints.',
  },
  {
    id: 'agent-registry',
    icon: Bot,
    title: 'Agent Registry & Assistant',
    description:
      'Version system prompts, bind tools, enforce context scopes, and chat with a streaming RAG-grounded enterprise assistant.',
  },
  {
    id: 'governance',
    icon: ShieldCheck,
    title: 'Governance & Observability',
    description:
      'Inspect OpenTelemetry execution traces, run multi-dimensional quality evaluations, track token spend, and audit every action.',
  },
];

export const LandingPage: React.FC<LandingPageProps> = ({ onNavigateAuth }) => {
  const [menuOpen, setMenuOpen] = useState(false);

  const scrollToSection = (id: string) => {
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <div className="min-h-screen bg-[#060913] text-slate-100 relative overflow-x-hidden">
      {/* Ambient Radial Navy Glow */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 72% 28%, rgba(59, 130, 246, 0.16) 0%, rgba(34, 211, 238, 0.06) 28%, transparent 58%), radial-gradient(circle at 20% 18%, rgba(37, 99, 235, 0.10) 0%, transparent 45%)',
        }}
      />

      {/* Top Navigation */}
      <header className="relative z-30 border-b border-slate-800/70 bg-[#060913]/80 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-[#3B82F6] to-[#22D3EE] flex items-center justify-center shadow-md shadow-blue-500/20">
              <Cpu className="w-4 h-4 text-white" />
            </div>
            <span className="text-base font-bold tracking-tight text-white">
              CONTEXT<span className="text-[#22D3EE]">OS</span>
            </span>
          </div>

          <nav className="hidden md:flex items-center gap-7 text-xs font-medium text-slate-300">
            <button onClick={() => scrollToSection('capabilities')} className="hover:text-white transition-colors">
              Why ContextOS
            </button>
            <button onClick={() => scrollToSection('context-hub')} className="hover:text-white transition-colors">
              Context Hub
            </button>
            <button onClick={() => scrollToSection('workflow-studio')} className="hover:text-white transition-colors">
              Workflow Studio
            </button>
            <button onClick={() => scrollToSection('agent-registry')} className="hover:text-white transition-colors">
              Agent Registry
            </button>
            <button onClick={() => scrollToSection('governance')} className="hover:text-white transition-colors">
              Governance
            </button>
          </nav>

          <div className="relative flex items-center gap-3">
            <button
              onClick={() => onNavigateAuth('login')}
              className="hidden sm:inline-flex text-xs font-medium text-slate-300 hover:text-white px-3 py-2"
            >
              Sign In
            </button>
            <button
              onClick={() => setMenuOpen((o) => !o)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-gradient-to-r from-[#3B82F6] to-[#7C3AED] hover:opacity-95 shadow-lg shadow-blue-600/20 transition-all"
            >
              <span>Get Started</span>
              <ChevronDown className="w-3.5 h-3.5" />
            </button>

            {menuOpen && (
              <div className="absolute right-0 top-full mt-2 w-48 rounded-xl bg-[#111827] border border-slate-700/80 shadow-2xl p-1.5 z-40">
                <button
                  onClick={() => {
                    setMenuOpen(false);
                    onNavigateAuth('login');
                  }}
                  className="w-full text-left px-3 py-2 rounded-lg text-xs text-slate-200 hover:bg-[#1B2638]"
                >
                  Sign In to Workspace
                </button>
                <button
                  onClick={() => {
                    setMenuOpen(false);
                    onNavigateAuth('register');
                  }}
                  className="w-full text-left px-3 py-2 rounded-lg text-xs text-[#22D3EE] hover:bg-[#1B2638]"
                >
                  Register Organization
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section className="relative z-10 max-w-7xl mx-auto px-5 sm:px-8 pt-16 pb-14 lg:pt-24 lg:pb-20">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
          {/* Left Copy & CTAs */}
          <div className="lg:col-span-7 space-y-6">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#111827]/90 border border-slate-700/80 text-[11px] font-medium text-slate-300">
              <Sparkles className="w-3.5 h-3.5 text-[#22D3EE]" />
              <span>Enterprise AI Agent Operating System · Built for Production</span>
            </div>

            <h1 className="text-4xl sm:text-5xl lg:text-6xl font-bold tracking-tight leading-[1.08] text-white">
              Your Enterprise
              <span className="block bg-gradient-to-r from-[#38BDF8] via-[#60A5FA] to-[#A78BFA] bg-clip-text text-transparent">
                Agentic Workforce.
              </span>
            </h1>

            <p className="text-base sm:text-lg text-slate-300 max-w-2xl leading-relaxed">
              Build, ground, orchestrate, and govern intelligent AI agents at scale — powered by{' '}
              <span className="text-white font-medium">shared context</span>,{' '}
              <span className="text-white font-medium">LangGraph workflows</span>, and{' '}
              <span className="text-white font-medium">OpenTelemetry observability</span>.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                onClick={() => onNavigateAuth('login', '/assistant')}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs sm:text-sm font-semibold text-white bg-gradient-to-r from-[#2563EB] to-[#3B82F6] hover:brightness-110 shadow-lg shadow-blue-600/25 transition-all"
              >
                <span>ContextOS AI Assistant</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                onClick={() => onNavigateAuth('login', '/workflows')}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs sm:text-sm font-semibold text-white bg-gradient-to-r from-[#3B82F6] to-[#6366F1] hover:brightness-110 shadow-lg shadow-indigo-600/20 transition-all"
              >
                <span>Workflow Studio</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                onClick={() => onNavigateAuth('login', '/agents')}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs sm:text-sm font-semibold text-white bg-gradient-to-r from-[#6366F1] to-[#7C3AED] hover:brightness-110 shadow-lg shadow-violet-600/20 transition-all"
              >
                <span>Agent Registry</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Right Neural / Knowledge Graph Visualization */}
          <div className="lg:col-span-5 flex items-center justify-center">
            <div className="relative w-full max-w-[420px] aspect-square flex items-center justify-center">
              <div className="absolute inset-8 rounded-full bg-[#3B82F6]/15 blur-3xl" />
              <svg viewBox="0 0 360 360" className="w-full h-full relative z-10">
                <defs>
                  <radialGradient id="coreOrb" cx="40%" cy="35%" r="65%">
                    <stop offset="0%" stopColor="#38BDF8" />
                    <stop offset="55%" stopColor="#2563EB" />
                    <stop offset="100%" stopColor="#1E3A8A" stopOpacity="0.9" />
                  </radialGradient>
                  <radialGradient id="nodeBlue" cx="35%" cy="35%" r="70%">
                    <stop offset="0%" stopColor="#60A5FA" />
                    <stop offset="100%" stopColor="#1D4ED8" />
                  </radialGradient>
                  <radialGradient id="nodeCyan" cx="35%" cy="35%" r="70%">
                    <stop offset="0%" stopColor="#67E8F9" />
                    <stop offset="100%" stopColor="#0891B2" />
                  </radialGradient>
                </defs>

                {/* Graph Edges */}
                <g stroke="#38BDF8" strokeOpacity="0.35" strokeWidth="1.25">
                  <line x1="180" y1="180" x2="118" y2="108" />
                  <line x1="180" y1="180" x2="245" y2="96" />
                  <line x1="180" y1="180" x2="278" y2="160" />
                  <line x1="180" y1="180" x2="255" y2="262" />
                  <line x1="180" y1="180" x2="152" y2="275" />
                  <line x1="180" y1="180" x2="88" y2="215" />
                  <line x1="118" y1="108" x2="178" y2="54" />
                  <line x1="245" y1="96" x2="195" y2="52" />
                  <line x1="118" y1="108" x2="66" y2="142" />
                  <line x1="88" y1="215" x2="152" y2="275" />
                  <line x1="278" y1="160" x2="305" y2="220" />
                </g>

                {/* Outer Satellite Nodes */}
                <circle cx="178" cy="54" r="7" fill="url(#nodeCyan)" />
                <circle cx="245" cy="96" r="14" fill="url(#nodeBlue)" />
                <circle cx="118" cy="108" r="11" fill="url(#nodeCyan)" />
                <circle cx="66" cy="142" r="8" fill="url(#nodeBlue)" />
                <circle cx="278" cy="160" r="9" fill="url(#nodeCyan)" />
                <circle cx="305" cy="220" r="12" fill="url(#nodeBlue)" />
                <circle cx="255" cy="262" r="15" fill="url(#nodeBlue)" />
                <circle cx="152" cy="275" r="10" fill="url(#nodeCyan)" />
                <circle cx="88" cy="215" r="13" fill="url(#nodeBlue)" />

                {/* Central ContextOS Core Orb */}
                <circle cx="180" cy="180" r="38" fill="url(#coreOrb)" />
                <circle cx="180" cy="180" r="46" fill="none" stroke="#38BDF8" strokeOpacity="0.25" strokeWidth="1" />
                <circle cx="180" cy="180" r="66" fill="none" stroke="#3B82F6" strokeOpacity="0.14" strokeDasharray="4 6" strokeWidth="1" />
              </svg>
            </div>
          </div>
        </div>
      </section>

      {/* Integrations Strip */}
      <section className="relative z-10 max-w-7xl mx-auto px-5 sm:px-8 py-10 border-t border-slate-800/50">
        <div className="flex items-center justify-center gap-2.5 mb-6 text-[11px] font-semibold tracking-wider uppercase text-slate-400">
          <span>Seamlessly Integrates With Your Enterprise Stack</span>
          <span className="px-2 py-0.5 rounded-full bg-[#111827] border border-cyan-500/30 text-[#22D3EE] normal-case tracking-normal text-[10px]">
            MCP & REST Ready
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3">
          {INTEGRATIONS.map((item) => (
            <div
              key={item}
              className="px-3 py-2.5 rounded-lg bg-[#0D1322]/90 border border-slate-800/80 text-center text-xs font-medium text-slate-300 hover:border-slate-700 transition-colors"
            >
              {item}
            </div>
          ))}
        </div>
      </section>

      {/* Core Platform Capabilities */}
      <section id="capabilities" className="relative z-10 max-w-7xl mx-auto px-5 sm:px-8 py-14">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {CAPABILITIES.map((cap) => {
            const Icon = cap.icon;
            return (
              <div
                id={cap.id}
                key={cap.id}
                onClick={() => onNavigateAuth('login')}
                className="p-5 rounded-xl bg-[#0D1322]/90 border border-slate-800/80 hover:border-[#3B82F6]/50 transition-colors cursor-pointer space-y-3"
              >
                <div className="w-9 h-9 rounded-lg bg-[#151E2D] border border-slate-700/80 flex items-center justify-center text-[#22D3EE]">
                  <Icon className="w-4 h-4" />
                </div>
                <h3 className="text-sm font-semibold text-white">{cap.title}</h3>
                <p className="text-xs text-slate-400 leading-relaxed">{cap.description}</p>
              </div>
            );
          })}
        </div>

        <div className="mt-10 p-6 rounded-2xl bg-[#0D1322] border border-slate-800/80 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#3B82F6]/15 border border-[#3B82F6]/30 flex items-center justify-center text-[#3B82F6]">
              <Layers className="w-5 h-5" />
            </div>
            <div>
              <div className="text-sm font-semibold text-white">Ready to explore Acme Technologies?</div>
              <div className="text-xs text-slate-400">
                Sign in with seeded enterprise data or register a new organization workspace.
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2.5">
            <button
              onClick={() => onNavigateAuth('login')}
              className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#151E2D] hover:bg-[#1B2638] border border-slate-700 text-slate-100"
            >
              Sign In
            </button>
            <button
              onClick={() => onNavigateAuth('register')}
              className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#3B82F6] hover:bg-blue-500 text-white inline-flex items-center gap-1.5"
            >
              <span>Create Organization</span>
              <Activity className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </section>
    </div>
  );
};
