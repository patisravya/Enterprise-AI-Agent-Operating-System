# ContextOS — The Operating System for Enterprise AI Agents

ContextOS is a full-stack enterprise AI Agent Operating System enabling organizations to register, orchestrate, ground, converse with, evaluate, observe, and govern AI agents over a shared enterprise context layer.

---

## Architecture Overview

```mermaid
flowchart TB
  UI["React + TypeScript + Tailwind + React Flow + Recharts"] --> API["FastAPI REST + SSE Streaming API"]
  API --> SEC["JWT Access + Rotating Refresh Tokens + SlowAPI Rate Limiter + RBAC"]
  API --> ORCH["LangGraph StateGraph Orchestrator (Agents & Workflows)"]
  API --> CHAT["ContextOS AI Assistant (LangChain + Multi-Turn + RAG Citations)"]
  ORCH --> LLM["NVIDIA NIM LLM Provider (or Explicit Demo Mode Fallback)"]
  CHAT --> LLM
  ORCH --> CTX["Context Hub (PyPDF/DOCX/CSV + FastEmbed BGE-Small + ChromaDB Hybrid RAG + Reranker)"]
  CHAT --> CTX
  ORCH --> TOOLS["Tool Registry & MCP Bridge (SSRF Guards + Schema Validation + HITL Gates)"]
  ORCH --> OTEL["OpenTelemetry Tracing + Model Usage & Cost Ledger"]
  ORCH --> EVAL["Evaluation Engine (Faithfulness, Context/Answer Relevance, Citation Precision)"]
  CTX --> DB["SQLite / PostgreSQL (Additive Migrations + Tenant Isolation)"]
  API --> DB
```

---

## Core Modules

1. **Overview Dashboard (`/`)**: Executive metrics computed strictly from stored execution, document, and workflow records.
2. **AI Assistant (`/assistant`)**: ChatGPT-style conversational interface with SSE token streaming, Markdown & code block copy, multi-turn history (new/rename/delete), regenerate, file attachment, configurable model/RAG sliders, and inline page-numbered citations.
3. **Agent Registry (`/agents`, `/agents/:id`)**: Register, configure objective/system prompts/models, version & restore snapshots, assign tools and context permissions, and execute agents via LangGraph.
4. **Context Hub (`/context`)**: Upload PDF/DOCX/CSV/TXT/Markdown with configurable chunk size/overlap, 384-dim `BAAI/bge-small-en-v1.5` embeddings stored in ChromaDB, hybrid semantic/keyword retrieval + reranking, document version history, re-indexing, Business Glossary, Knowledge Graph, and RBAC-simulated Search Playground.
5. **Workflow Studio (`/workflows`)**: Drag-and-drop React Flow visual builder supporting 8 node types (`User Input`, `LLM`, `RAG Retrieval`, `AI Agent`, `Tool Execution`, `Condition`, `Human Approval`, `Output`) compiled to LangGraph with conditional routing, retries, duplicate/delete, and execution history.
6. **Tool Registry (`/tools`)**: Register internal, REST, or MCP tools with SSRF endpoint protection, JSON schema validation, MCP capability discovery, live test runner, execution logs, and Governance HITL gating.
7. **Execution Traces (`/traces`, `/traces/:id`)**: OpenTelemetry trace/span timeline inspecting prompts, governance checks, retrieved chunks, tool payloads, tokens, and latency.
8. **Evaluation Engine (`/evaluations`, `/evaluations/:id`)**: Evaluate Faithfulness, Context Relevance, Answer Relevance, Citation Correctness, Task Completion, and Tool Accuracy across agent versions.
9. **Governance Center (`/governance`)**: Human-in-the-loop approvals (resuming paused workflows), security policies, RBAC role permissions, audit logs, and security events.
10. **Cost Analytics (`/costs`) & Settings (`/settings`)**: Estimated cost analytics with CSV export, masked API keys, and configurable model pricing.

---

## Security & Production Deployment

- **No Public Demo Auth**: All endpoints require JWT Bearer authentication (`POST /api/auth/login` or `/api/auth/register`). Seeded workspace credentials: `sravya@acmetech.io` / `contextos-demo`.
- **Refresh-Token Rotation & Reuse Detection**: `POST /api/auth/refresh` rotates refresh tokens and revokes the token family if reuse is detected; `POST /api/auth/logout` revokes active sessions.
- **Production Guardrails**: Setting `CONTEXTOS_ENV=production` enforces a strong `>= 32` char `CONTEXTOS_SECRET_KEY` and forbids wildcard `*` in `CONTEXTOS_CORS_ORIGINS`.
- **Rate Limiting & Structured Logging**: Protected by `slowapi` rate limits and JSON structured request logs with `X-Request-Id`.

---

## Local Setup & Verification

### 1. Backend
```powershell
cd backend
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
```
OpenAPI docs: `http://localhost:8000/docs`

### 2. Frontend
```powershell
cd frontend
npm install
npm run dev
```
Open `http://localhost:5173`.

### 3. Running Tests & Build Checks
```powershell
.\backend\.venv\Scripts\python.exe -m pytest backend\tests\test_contextos_e2e.py -v
cd frontend; npm run build
```
