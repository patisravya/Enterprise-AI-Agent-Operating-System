import hashlib
import uuid
from datetime import datetime, timedelta, timezone
from sqlalchemy.orm import Session

from app.auth import ROLE_PERMISSIONS, hash_password
from app.models import (
    Agent,
    AgentTool,
    AgentVersion,
    ApiKey,
    ApprovalRequest,
    AuditLog,
    BusinessEntity,
    BusinessGlossaryTerm,
    ContextCollection,
    Document,
    DocumentChunk,
    DocumentVersion,
    EntityRelationship,
    EvaluationCase,
    EvaluationDataset,
    EvaluationResult,
    EvaluationRun,
    Execution,
    ExecutionStep,
    ModelPricing,
    ModelUsage,
    Notification,
    Organization,
    OrganizationMember,
    Role,
    SecurityEvent,
    SecurityPolicy,
    ToolExecution,
    ToolRegistry,
    User,
    Workflow,
    WorkflowEdge,
    WorkflowNode,
)
from app.services.document_service import chunk_text
from app.services.vector_service import compute_embeddings_batch, vector_manager


def _dt_ago(days: int = 0, hours: int = 0, minutes: int = 0) -> datetime:
    return datetime.now(timezone.utc) - timedelta(days=days, hours=hours, minutes=minutes)


def seed_demo_data(db: Session) -> None:
    if db.query(Organization).first() is not None:
        return

    # 1. Roles
    for role_name, perms in ROLE_PERMISSIONS.items():
        db.add(
            Role(
                name=role_name,
                description=f"Enterprise RBAC role: {role_name}",
                is_system=True,
                permissions_json=sorted(list(perms)),
            )
        )

    # 2. Users & Organizations
    sravya = User(
        email="sravya@acmetech.io",
        full_name="Sravya",
        password_hash=hash_password("contextos-demo"),
        avatar_initials="SR",
    )
    marcus = User(
        email="marcus.chen@acmetech.io",
        full_name="Marcus Chen",
        password_hash=hash_password("contextos-demo"),
        avatar_initials="MC",
    )
    elena = User(
        email="elena.vance@acmetech.io",
        full_name="Elena Vance",
        password_hash=hash_password("contextos-demo"),
        avatar_initials="EV",
    )
    david = User(
        email="david.kim@acmetech.io",
        full_name="David Kim",
        password_hash=hash_password("contextos-demo"),
        avatar_initials="DK",
    )
    db.add_all([sravya, marcus, elena, david])
    db.flush()

    acme = Organization(
        name="Acme Technologies",
        slug="acme-technologies",
        plan="enterprise",
        environment="production",
    )
    acme_labs = Organization(
        name="Acme AI Labs (Staging)",
        slug="acme-ai-labs",
        plan="enterprise",
        environment="staging",
    )
    db.add_all([acme, acme_labs])
    db.flush()

    db.add_all(
        [
            OrganizationMember(organization_id=acme.id, user_id=sravya.id, role_name="Organization Owner"),
            OrganizationMember(organization_id=acme.id, user_id=marcus.id, role_name="Administrator"),
            OrganizationMember(organization_id=acme.id, user_id=elena.id, role_name="Developer"),
            OrganizationMember(organization_id=acme.id, user_id=david.id, role_name="Agent Operator"),
            OrganizationMember(organization_id=acme_labs.id, user_id=sravya.id, role_name="Organization Owner"),
        ]
    )

    # 3. Model Pricing
    pricing_rows = [
        ("NVIDIA", "meta/llama-3.1-70b-instruct", 0.0007, 0.0021),
        ("NVIDIA", "meta/llama-3.1-8b-instruct", 0.0002, 0.0006),
        ("NVIDIA", "meta/llama-3.3-70b-instruct", 0.0008, 0.0024),
        ("NVIDIA", "nvidia/llama-3.1-nemotron-70b-instruct", 0.00075, 0.0022),
        ("NVIDIA", "mistralai/mixtral-8x22b-instruct-v0.1", 0.0009, 0.0027),
    ]
    for prov, mname, pin, pout in pricing_rows:
        db.add(
            ModelPricing(
                organization_id=acme.id,
                provider=prov,
                model_name=mname,
                input_cost_per_1k=pin,
                output_cost_per_1k=pout,
            )
        )

    # 4. Context Collections
    col_hr = ContextCollection(
        organization_id=acme.id,
        name="HR & People Policies",
        description="Employee handbooks, leave policies, benefits, and workplace compliance guidelines.",
        access_level="restricted",
        tags=["HR", "Compliance", "PTO"],
    )
    col_fin = ContextCollection(
        organization_id=acme.id,
        name="Finance & Treasury Controls",
        description="Expense approval limits, procurement guidelines, and quarterly financial governance.",
        access_level="restricted",
        tags=["Finance", "Audit", "SOX"],
    )
    col_sales = ContextCollection(
        organization_id=acme.id,
        name="Sales & GTM Playbooks",
        description="FY26 enterprise pricing tiers, discount approval matrix, and competitive battlecards.",
        access_level="restricted",
        tags=["Sales", "Revenue", "CRM"],
    )
    col_support = ContextCollection(
        organization_id=acme.id,
        name="Support & Product Knowledge",
        description="Customer SLA tiers, troubleshooting runbooks, and release documentation.",
        access_level="public",
        tags=["Support", "SLA"],
    )
    db.add_all([col_hr, col_fin, col_sales, col_support])
    db.flush()

    # 5. Agents
    hr_agent = Agent(
        organization_id=acme.id,
        name="HR Assistant",
        slug="hr-assistant",
        description="Answers employee policy questions, audits leave guidelines, and detects handbook conflicts.",
        agent_type="People Ops",
        version="v1.2.0",
        model_provider="NVIDIA",
        model_name="meta/llama-3.1-70b-instruct",
        system_prompt="You are Acme Technologies' HR Policy Assistant. Ground every answer in verified HR policy documents, surface any policy conflicts clearly, and cite exact document sections.",
        temperature=0.15,
        max_tokens=2048,
        capabilities=["Policy Retrieval", "Conflict Detection", "Onboarding Guidance"],
        context_permissions=[col_hr.id, col_support.id],
        status="active",
        last_execution_at=_dt_ago(minutes=14),
    )
    fin_agent = Agent(
        organization_id=acme.id,
        name="Finance Analyst",
        slug="finance-analyst",
        description="Analyzes quarterly financial controls, budget utilization, and treasury approval thresholds.",
        agent_type="Finance",
        version="v1.1.0",
        model_provider="NVIDIA",
        model_name="nvidia/llama-3.1-nemotron-70b-instruct",
        system_prompt="You are Acme Technologies' Enterprise Finance Analyst. Provide precise variance breakdowns, verify spending against treasury controls, and escalate disbursements over $10,000 for human approval.",
        temperature=0.1,
        max_tokens=2048,
        capabilities=["Variance Analysis", "Treasury Governance", "Budget Forecasting"],
        context_permissions=[col_fin.id, col_support.id],
        status="active",
        last_execution_at=_dt_ago(minutes=38),
    )
    sales_agent = Agent(
        organization_id=acme.id,
        name="Sales Intelligence",
        slug="sales-intelligence",
        description="Synthesizes CRM pipeline health, enterprise ARR expansion, and pricing discount governance.",
        agent_type="Revenue & GTM",
        version="v1.0.0",
        model_provider="NVIDIA",
        model_name="meta/llama-3.1-70b-instruct",
        system_prompt="You are Acme Technologies' Sales Intelligence Agent. Analyze deal velocity, account health, and verify discount terms against FY26 Sales Strategy.",
        temperature=0.25,
        max_tokens=2048,
        capabilities=["CRM Enrichment", "Pipeline Diagnostics", "Deal Desk"],
        context_permissions=[col_sales.id, col_support.id],
        status="active",
        last_execution_at=_dt_ago(hours=1),
    )
    support_agent = Agent(
        organization_id=acme.id,
        name="Customer Support",
        slug="customer-support",
        description="Resolves Tier-1 and Tier-2 customer inquiries using SLA guidelines and product runbooks.",
        agent_type="Support",
        version="v1.3.0",
        model_provider="NVIDIA",
        model_name="meta/llama-3.1-8b-instruct",
        system_prompt="You are Acme Technologies' Customer Support Agent. Respond empathetically, cite SLA timelines accurately, and escalate P1 incidents within 15 minutes.",
        temperature=0.2,
        max_tokens=1536,
        capabilities=["SLA Triage", "Runbook Lookup", "Ticket Summarization"],
        context_permissions=[col_support.id],
        status="active",
        last_execution_at=_dt_ago(minutes=8),
    )
    research_agent = Agent(
        organization_id=acme.id,
        name="Enterprise Research",
        slug="enterprise-research",
        description="Cross-functional deep research agent synthesizing policies, market briefs, and internal reports.",
        agent_type="Research",
        version="v2.0.0",
        model_provider="NVIDIA",
        model_name="meta/llama-3.3-70b-instruct",
        system_prompt="You are Acme Technologies' Enterprise Research Agent. Cross-reference multiple knowledge collections, reconcile discrepancies, and produce executive-grade briefs with full citations.",
        temperature=0.2,
        max_tokens=4096,
        capabilities=["Cross-Collection RAG", "Policy Reconciliation", "Executive Briefs"],
        context_permissions=[col_hr.id, col_fin.id, col_sales.id, col_support.id],
        status="active",
        last_execution_at=_dt_ago(minutes=22),
    )
    db.add_all([hr_agent, fin_agent, sales_agent, support_agent, research_agent])
    db.flush()

    # Sync collection allowed_agent_ids
    col_hr.allowed_agent_ids = [hr_agent.id, research_agent.id]
    col_fin.allowed_agent_ids = [fin_agent.id, research_agent.id]
    col_sales.allowed_agent_ids = [sales_agent.id, research_agent.id]
    col_support.allowed_agent_ids = [hr_agent.id, fin_agent.id, sales_agent.id, support_agent.id, research_agent.id]

    # Agent Versions (with older versions for comparison/restore)
    for ag in [hr_agent, fin_agent, sales_agent, support_agent, research_agent]:
        db.add(
            AgentVersion(
                agent_id=ag.id,
                organization_id=acme.id,
                version="v1.0.0",
                changelog="Initial production baseline",
                config_snapshot={
                    "model_provider": ag.model_provider,
                    "model_name": ag.model_name,
                    "system_prompt": ag.system_prompt + " (Baseline v1.0)",
                    "temperature": 0.35,
                    "max_tokens": 1536,
                    "capabilities": ag.capabilities,
                    "context_permissions": ag.context_permissions,
                },
                created_by="Sravya",
                created_at=_dt_ago(days=12),
            )
        )
        if ag.version != "v1.0.0":
            db.add(
                AgentVersion(
                    agent_id=ag.id,
                    organization_id=acme.id,
                    version=ag.version,
                    changelog="Reduced temperature for stricter RAG citation faithfulness",
                    config_snapshot={
                        "model_provider": ag.model_provider,
                        "model_name": ag.model_name,
                        "system_prompt": ag.system_prompt,
                        "temperature": ag.temperature,
                        "max_tokens": ag.max_tokens,
                        "capabilities": ag.capabilities,
                        "context_permissions": ag.context_permissions,
                    },
                    created_by="Sravya",
                    created_at=_dt_ago(days=3),
                )
            )

    # 6. Documents & Real Chunks + Embeddings
    sample_docs = [
        (
            col_hr.id,
            "Employee Handbook v2.4",
            "Employee_Handbook_v2.4.pdf",
            "PDF",
            482190,
            """Acme Technologies Employee Handbook v2.4 (Section 4: Paid Time Off & Work Flexibility).
All full-time employees accrue 20 days of annual paid time off (PTO) per calendar year, accrued monthly at 1.67 days per month.
Section 4.2 PTO Carryover: Employees may carry over up to 10 unused PTO days into Q1 of the following calendar year without executive sign-off.
Section 4.3 Advance Notice: For planned leave exceeding 3 consecutive business days, employees must submit requests in Workday at least 5 business days in advance.
Section 4.4 Parental Leave: Primary and secondary caregivers receive 16 weeks of 100% paid parental leave within 12 months of birth or adoption.""",
        ),
        (
            col_hr.id,
            "Leave Policy 2026",
            "Leave_Policy_2026.docx",
            "DOCX",
            194320,
            """Acme Technologies Official Leave Policy (Effective January 2026).
1. Annual Vacation Entitlement: Full-time salaried staff receive 20 days of annual PTO plus 11 company-observed holidays and 10 paid sick days.
2. Carryover Cap Revision: Effective FY26, employees may carry over a maximum of 5 unused PTO days into the next calendar year; any carryover above 5 days requires explicit VP People approval before December 15.
3. Notice Window SLA: Planned absences of more than 3 business days require at least 10 business days advance manager approval to protect sprint capacity.
4. Sabbatical Program: Employees completing 5 continuous years of tenure qualify for a 4-week paid sabbatical.""",
        ),
        (
            col_fin.id,
            "Financial Guidelines & Treasury Controls",
            "Financial_Guidelines.pdf",
            "PDF",
            612400,
            """Acme Technologies Corporate Financial Guidelines & Treasury Controls FY26.
Vendor Spend Authority: Engineering and Department Leads may approve SaaS renewals up to $5,000. Spend between $5,000 and $25,000 requires Finance Analyst review and Controller sign-off.
Automated Agent Guardrail: Any AI agent proposing a financial disbursement or budget reallocation above $10,000 must pause at a Human-in-the-Loop Governance Checkpoint.
AI Inference Cost Target: Maintain monthly token inference spend within 8% of departmental R&D cloud budgets.""",
        ),
        (
            col_sales.id,
            "FY26 Enterprise Sales Strategy",
            "Sales_Strategy_FY26.csv",
            "CSV",
            128540,
            """Segment | Target ARR | Max Standard Discount | Approval Escalation
Enterprise Plus | $250,000+ | 15% | VP Sales + Finance Analyst
Mid-Market Growth | $60,000-$249,000 | 10% | Regional Director
Starter Cloud | <$60,000 | 5% | Self-Serve / AE
Q3-Q4 Strategic Focus: Expand ContextOS AI Governance seats across Financial Services and Healthcare verticals; net dollar retention target 124%.""",
        ),
        (
            col_support.id,
            "Customer Support SLA Guidelines",
            "Customer_Support_Guidelines.md",
            "MD",
            86400,
            """# Acme Technologies Customer Support SLA Guidelines
- **P1 Critical Outage**: 15-minute first response SLA, 4-hour mitigation target, mandatory incident commander escalation.
- **P2 High Severity**: 1-hour response SLA for Enterprise Plus accounts, 4-hour response for Growth accounts.
- **Data Privacy Rule**: Support agents must never export raw customer PII or API tokens into unencrypted external tickets.""",
        ),
    ]

    for col_id, title, fname, ftype, fsize, body in sample_docs:
        doc = Document(
            organization_id=acme.id,
            collection_id=col_id,
            title=title,
            file_name=fname,
            file_type=ftype,
            file_size=fsize,
            version="1.0",
            status="indexed",
            freshness_status="fresh",
            last_indexed_at=_dt_ago(days=1),
        )
        db.add(doc)
        db.flush()

        parts = chunk_text(body, chunk_size=420, overlap=60)
        embeddings = compute_embeddings_batch(parts)
        chunk_models = []
        for idx, (part, emb) in enumerate(zip(parts, embeddings)):
            ch = DocumentChunk(
                organization_id=acme.id,
                document_id=doc.id,
                collection_id=col_id,
                chunk_index=idx,
                page_number=idx + 1,
                section_title=f"Section {idx + 1}",
                content=part,
                embedding_json=emb,
                token_count=max(1, len(part.split()) * 4 // 3),
                metadata_json={"title": title, "file_type": ftype, "page_number": idx + 1},
            )
            db.add(ch)
            chunk_models.append(ch)
        doc.chunk_count = len(chunk_models)
        db.add(
            DocumentVersion(
                document_id=doc.id,
                organization_id=acme.id,
                version="1.0",
                file_name=fname,
                file_size=fsize,
                chunk_count=len(chunk_models),
                checksum="seed-v1",
                created_by="Sravya",
            )
        )
        db.flush()
        vector_manager.index_chunks(acme.id, chunk_models, title, ftype)

    # 7. Business Glossary
    glossary_items = [
        ("PTO Carryover Cap", "Maximum unused paid time off days permitted to roll into Q1 (subject to FY26 policy alignment).", "HR & Compliance", ["Leave Policy 2026", "Employee Handbook v2.4"], "VP People"),
        ("HITL Checkpoint", "Human-in-the-Loop governance pause requiring authorized reviewer sign-off before high-risk tool execution.", "Governance", ["Financial Disbursement", "Finance Analyst"], "Security Architecture"),
        ("Groundedness Score", "Evaluation metric (0-100%) measuring whether agent claims are directly supported by retrieved Context Hub chunks.", "AI Quality", ["Evaluation Engine", "HR Assistant"], "AI Platform Team"),
        ("Enterprise Plus Tier", "Annual contract tier >= $250k ARR with 15-minute P1 SLA and dedicated VPC isolation.", "Revenue", ["GlobalFin Corp", "Sales Intelligence"], "RevOps"),
        ("MCP Bridge", "Model Context Protocol interface exposing enterprise connectors via standardized JSON-RPC capability discovery.", "Infrastructure", ["Tool Registry", "MCP Context Bridge"], "Platform Engineering"),
    ]
    for term, defn, cat, rels, owner in glossary_items:
        db.add(
            BusinessGlossaryTerm(
                organization_id=acme.id,
                term=term,
                definition=defn,
                category=cat,
                related_entities=rels,
                owner=owner,
            )
        )

    # 8. Knowledge Graph Entities & Relationships
    entities_spec = [
        ("Sravya", "Employee", "Head of Enterprise AI Infrastructure & Organization Owner"),
        ("Marcus Chen", "Employee", "VP People & HR Compliance Lead"),
        ("People & HR", "Department", "Human Resources, Workplace Policy & Onboarding"),
        ("Finance & Ops", "Department", "Corporate Treasury, FP&A & Procurement"),
        ("Engineering", "Department", "Core AI Platform & ContextOS Infrastructure"),
        ("Leave Policy 2026", "Policy", "FY26 PTO, Carryover (5 days), and Notice Window Policy"),
        ("Employee Handbook v2.4", "Document", "Master employee guide containing legacy 10-day carryover clause"),
        ("Treasury Controls", "Policy", "Approval thresholds and $10k AI disbursement guardrail"),
        ("ContextOS Core", "Product", "Enterprise AI Agent Operating System"),
        ("GlobalFin Corp", "Customer", "Enterprise Plus banking customer ($480k ARR)"),
        ("Policy Harmonization Q4", "Project", "Initiative to resolve HR handbook vs 2026 leave conflicts"),
        ("Financial Guidelines.pdf", "Document", "Authoritative treasury & SaaS spend approval rules"),
    ]
    ent_map = {}
    for name, cat, desc in entities_spec:
        e = BusinessEntity(organization_id=acme.id, name=name, category=cat, description=desc)
        db.add(e)
        db.flush()
        ent_map[name] = e

    rels_spec = [
        ("Sravya", "Engineering", "LEADS"),
        ("Marcus Chen", "People & HR", "DIRECTS"),
        ("People & HR", "Leave Policy 2026", "OWNS"),
        ("People & HR", "Employee Handbook v2.4", "PUBLISHES"),
        ("Leave Policy 2026", "Employee Handbook v2.4", "CONFLICTS_WITH"),
        ("Policy Harmonization Q4", "Leave Policy 2026", "AUDITS"),
        ("Policy Harmonization Q4", "Employee Handbook v2.4", "UPDATES"),
        ("Finance & Ops", "Treasury Controls", "ENFORCES"),
        ("Treasury Controls", "Financial Guidelines.pdf", "DOCUMENTED_IN"),
        ("Engineering", "ContextOS Core", "BUILDS"),
        ("GlobalFin Corp", "ContextOS Core", "SUBSCRIBES_TO"),
        ("Finance & Ops", "GlobalFin Corp", "MANAGES_BILLING"),
    ]
    for src, tgt, rtype in rels_spec:
        db.add(
            EntityRelationship(
                organization_id=acme.id,
                source_entity_id=ent_map[src].id,
                target_entity_id=ent_map[tgt].id,
                relationship_type=rtype,
            )
        )

    # 9. Tool Registry
    tools_spec = [
        (
            "Enterprise Search",
            "enterprise-search",
            "Search",
            "Hybrid semantic and keyword search across authorized Context Hub enterprise collections.",
            "internal",
            "internal://context-hub/search",
            {"type": "object", "required": ["query"], "properties": {"query": {"type": "string"}, "top_k": {"type": "integer"}}},
            {"type": "object", "properties": {"matches": {"type": "array"}, "access_denied": {"type": "boolean"}}},
            "context:read",
            False,
        ),
        (
            "Document Retrieval",
            "document-retrieval",
            "Knowledge",
            "Retrieves grounded document excerpts with provenance metadata and freshness status.",
            "internal",
            "internal://context-hub/retrieve",
            {"type": "object", "required": ["query"], "properties": {"query": {"type": "string"}}},
            {"type": "object", "properties": {"matches": {"type": "array"}}},
            "context:read",
            False,
        ),
        (
            "Database Query",
            "database-query",
            "Data",
            "Executes read-only parameterized SQL queries against departmental analytics views.",
            "internal",
            "postgres://analytics-ro.acmetech.internal:5432/warehouse",
            {"type": "object", "required": ["query"], "properties": {"query": {"type": "string"}}},
            {"type": "object", "properties": {"rows": {"type": "array"}, "row_count": {"type": "integer"}}},
            "tools:execute",
            False,
        ),
        (
            "Calculator",
            "calculator",
            "Utility",
            "Deterministic mathematical expression evaluator for financial and SLA calculations.",
            "internal",
            "internal://compute/calculator",
            {"type": "object", "required": ["expression"], "properties": {"expression": {"type": "string"}}},
            {"type": "object", "properties": {"result": {"type": "number"}}},
            "tools:execute",
            False,
        ),
        (
            "CRM Lookup",
            "crm-lookup",
            "CRM",
            "Fetches enterprise customer ARR, renewal dates, health score, and account owner from Salesforce.",
            "rest",
            "https://crm-gateway.acmetech.internal/v2/accounts",
            {"type": "object", "required": ["account_name"], "properties": {"account_name": {"type": "string"}}},
            {"type": "object", "properties": {"arr_usd": {"type": "number"}, "health_score": {"type": "integer"}}},
            "tools:execute",
            False,
        ),
        (
            "REST API Connector",
            "rest-api-connector",
            "Connector",
            "Authenticated outbound HTTP connector with circuit breaking and schema validation.",
            "rest",
            "https://api-mesh.acmetech.internal/v1/dispatch",
            {"type": "object", "required": ["endpoint"], "properties": {"endpoint": {"type": "string"}, "payload": {"type": "object"}}},
            {"type": "object", "properties": {"status_code": {"type": "integer"}}},
            "tools:execute",
            False,
        ),
        (
            "MCP Server",
            "mcp-server",
            "MCP",
            "Model Context Protocol server exposing enterprise policy verification and ticketing tools via JSON-RPC 2.0.",
            "mcp",
            "mcp://context-bridge.acmetech.internal:8443",
            {"type": "object", "required": ["query"], "properties": {"query": {"type": "string"}}},
            {"type": "object", "properties": {"jsonrpc": {"type": "string"}, "result": {"type": "object"}}},
            "tools:execute",
            False,
        ),
        (
            "Financial Disbursement Simulator",
            "financial-disbursement-simulator",
            "Governance",
            "Simulated treasury disbursement action gated by mandatory Human-in-the-Loop Governance approval.",
            "internal",
            "internal://treasury/simulate-disbursement",
            {"type": "object", "required": ["amount_usd", "cost_center"], "properties": {"amount_usd": {"type": "number"}, "cost_center": {"type": "string"}}},
            {"type": "object", "properties": {"mode": {"type": "string"}, "status": {"type": "string"}}},
            "governance:approve",
            True,
        ),
    ]
    tool_map = {}
    for name, slug, cat, desc, proto, url, in_s, out_s, perm, req_app in tools_spec:
        t = ToolRegistry(
            organization_id=acme.id,
            name=name,
            slug=slug,
            category=cat,
            description=desc,
            protocol=proto,
            endpoint_url=url,
            input_schema=in_s,
            output_schema=out_s,
            auth_config={"type": "mTLS + Bearer", "configured": True},
            required_permission=perm,
            requires_approval=req_app,
            status="connected",
            last_executed_at=_dt_ago(minutes=25),
        )
        db.add(t)
        db.flush()
        tool_map[slug] = t

    # Assign tools to agents
    assignments = [
        (hr_agent, ["enterprise-search", "document-retrieval", "mcp-server"]),
        (fin_agent, ["enterprise-search", "database-query", "calculator", "financial-disbursement-simulator"]),
        (sales_agent, ["enterprise-search", "crm-lookup", "calculator"]),
        (support_agent, ["document-retrieval", "rest-api-connector", "mcp-server"]),
        (research_agent, ["enterprise-search", "document-retrieval", "database-query", "mcp-server"]),
    ]
    for ag, slugs in assignments:
        for sl in slugs:
            db.add(AgentTool(agent_id=ag.id, tool_id=tool_map[sl].id, organization_id=acme.id))

    # 10. Workflows (including the Section 8 Leave Policy Conflict Report)
    wf_leave = Workflow(
        organization_id=acme.id,
        name="Leave Policy Conflict Report",
        description="End-to-end multi-agent pipeline that retrieves HR policies, detects conflicts across handbook revisions, evaluates groundedness, and compiles a cited executive report.",
        version="v1.2.0",
        status="active",
        environment="production",
    )
    wf_sales = Workflow(
        organization_id=acme.id,
        name="Multi-Agent Sales Performance Analysis",
        description="Coordinates Research, Finance, and Sales agents with a Governance approval checkpoint before executive distribution.",
        version="v1.0.0",
        status="active",
        environment="production",
    )
    db.add_all([wf_leave, wf_sales])
    db.flush()

    leave_nodes = [
        ("start_1", "start", "Start Request", None, {"trigger": "manual_or_api"}, 60, 160),
        ("ctx_1", "context", "Context Hub Retrieval", None, {"collection": "HR & People Policies"}, 280, 160),
        ("ag_hr", "agent", "HR Assistant", hr_agent.id, {"task": "Extract leave policy provisions"}, 520, 90),
        ("ag_res", "agent", "Enterprise Research", research_agent.id, {"task": "Cross-check handbook conflicts"}, 520, 230),
        ("cond_1", "condition", "Groundedness Evaluation", None, {"min_faithfulness": 0.85}, 780, 160),
        ("end_1", "end", "Final Policy Report", None, {"format": "markdown_with_citations"}, 1020, 160),
    ]
    for nk, nt, lbl, aid, cfg, px, py in leave_nodes:
        db.add(
            WorkflowNode(
                workflow_id=wf_leave.id,
                organization_id=acme.id,
                node_key=nk,
                node_type=nt,
                label=lbl,
                agent_id=aid,
                config=cfg,
                position_x=px,
                position_y=py,
            )
        )
    for src, tgt, clbl in [
        ("start_1", "ctx_1", "Query"),
        ("ctx_1", "ag_hr", "Authorized Chunks"),
        ("ag_hr", "ag_res", "Draft Findings"),
        ("ag_res", "cond_1", "Conflict Matrix"),
        ("cond_1", "end_1", "Pass >= 0.85"),
    ]:
        db.add(
            WorkflowEdge(
                workflow_id=wf_leave.id,
                organization_id=acme.id,
                source_node_key=src,
                target_node_key=tgt,
                condition_label=clbl,
            )
        )

    sales_nodes = [
        ("s_start", "start", "Start Analysis", None, {}, 60, 160),
        ("s_res", "agent", "Enterprise Research", research_agent.id, {}, 290, 160),
        ("s_fin", "agent", "Finance Analyst", fin_agent.id, {}, 520, 160),
        ("s_sales", "agent", "Sales Intelligence", sales_agent.id, {}, 750, 160),
        ("s_app", "approval", "VP Governance Approval", None, {"role": "Administrator"}, 980, 160),
        ("s_end", "end", "Final Executive Summary", None, {}, 1210, 160),
    ]
    for nk, nt, lbl, aid, cfg, px, py in sales_nodes:
        db.add(
            WorkflowNode(
                workflow_id=wf_sales.id,
                organization_id=acme.id,
                node_key=nk,
                node_type=nt,
                label=lbl,
                agent_id=aid,
                config=cfg,
                position_x=px,
                position_y=py,
            )
        )
    for src, tgt, clbl in [
        ("s_start", "s_res", "Init"),
        ("s_res", "s_fin", "Context"),
        ("s_fin", "s_sales", "Margins"),
        ("s_sales", "s_app", "Review Gate"),
        ("s_app", "s_end", "Approved"),
    ]:
        db.add(
            WorkflowEdge(
                workflow_id=wf_sales.id,
                organization_id=acme.id,
                source_node_key=src,
                target_node_key=tgt,
                condition_label=clbl,
            )
        )

    # 11. Historical Executions & Model Usage across 10 days (for rich real charts)
    all_agents = [hr_agent, fin_agent, sales_agent, support_agent, research_agent]
    sample_prompts = [
        "Prepare a report on the company's employee leave policy and identify any policy conflicts.",
        "Summarize Q4 departmental budget utilization vs Treasury Controls.",
        "Check GlobalFin Corp renewal health score and eligible discount tier.",
        "What is the P1 Critical Outage response SLA for Enterprise Plus customers?",
        "Cross-reference FY26 Leave Policy notice window against Employee Handbook v2.4.",
    ]

    first_trace_id = None
    for day_offset in range(9, -1, -1):
        runs_per_day = 3 if day_offset > 2 else 4
        for r in range(runs_per_day):
            ag = all_agents[(day_offset + r) % len(all_agents)]
            is_failed = day_offset == 3 and r == 1
            status_val = "failed" if is_failed else "completed"
            in_tok = 620 + (r * 140) + (day_offset * 25)
            out_tok = 340 + (r * 90)
            cost = round((in_tok / 1000.0) * 0.0007 + (out_tok / 1000.0) * 0.0021, 5)
            dur = 1150 + (r * 240) + (day_offset * 40)
            ts = _dt_ago(days=day_offset, hours=(r * 3 + 1))
            wf_id = wf_leave.id if (day_offset == 0 and r == 0) else (wf_sales.id if r == 2 else None)

            exe = Execution(
                organization_id=acme.id,
                agent_id=ag.id,
                workflow_id=wf_id,
                triggered_by="Sravya" if r % 2 == 0 else "Marcus Chen",
                environment="production",
                input_prompt=sample_prompts[(day_offset + r) % len(sample_prompts)],
                final_output=(
                    "Error: Upstream tool timeout exceeded 30s limit."
                    if is_failed
                    else f"Grounded enterprise synthesis from {ag.name} with verified Context Hub citations."
                ),
                status=status_val,
                model_name=ag.model_name,
                inference_mode="demo",
                input_tokens=in_tok,
                output_tokens=out_tok,
                total_tokens=in_tok + out_tok,
                estimated_cost=cost,
                duration_ms=dur,
                error_message="Tool timeout during external CRM sync" if is_failed else None,
                otel_trace_id=uuid.uuid4().hex,
                created_at=ts,
                completed_at=ts + timedelta(milliseconds=dur),
            )
            db.add(exe)
            db.flush()
            if day_offset == 0 and r == 0:
                first_trace_id = exe.id
                exe.final_output = (
                    "### Leave Policy Conflict Report\n"
                    "1. **Carryover Cap Conflict**: `Employee Handbook v2.4` allows **10 unused PTO days** carryover into Q1, "
                    "while `Leave Policy 2026` strictly limits carryover to **5 days** without VP People approval.\n"
                    "2. **Advance Notice Discrepancy**: `Employee Handbook v2.4` states **5 business days**, while `Leave Policy 2026` mandates **10 business days**.\n"
                    "3. **Recommendation**: Issue handbook addendum aligning Section 4.2 & 4.3 with FY26 Leave Policy."
                )

            db.add(
                ModelUsage(
                    organization_id=acme.id,
                    execution_id=exe.id,
                    agent_id=ag.id,
                    workflow_id=wf_id,
                    provider="NVIDIA",
                    model_name=ag.model_name,
                    input_tokens=in_tok,
                    output_tokens=out_tok,
                    total_tokens=in_tok + out_tok,
                    estimated_cost=cost,
                    duration_ms=dur,
                    created_at=ts,
                )
            )

            # Detailed 8-step timeline for top traces
            if day_offset <= 1:
                timeline = [
                    (1, "request", "Request received & validated", "Orchestrator", "completed", {"prompt": exe.input_prompt}, {"env": "production"}, 0, 8),
                    (2, "governance_check", "Agent & RBAC policy check", ag.name, "completed", {"permissions": ag.context_permissions}, {"authorized": True}, 0, 14),
                    (3, "context_retrieval", "Retrieved 3 chunks from Context Hub", "Context Hub", "completed", {"mode": "hybrid"}, {"docs": ["Leave Policy 2026", "Employee Handbook v2.4"]}, 0, 32),
                    (4, "llm_call", f"LLM inference sent ({ag.model_name})", ag.name, "completed", {"temperature": ag.temperature}, {"tokens": exe.total_tokens}, exe.total_tokens, 680),
                    (5, "tool_call", "Tool executed: Enterprise Search", "Tool Registry", "completed", {"query": "leave policy carryover"}, {"matches": 3}, 0, 44),
                    (6, "llm_call", "Final synthesis received", ag.name, "completed", {"mode": "demo"}, {"citations": 2}, 0, 290),
                    (7, "evaluation", "Groundedness evaluation passed (94.2%)", "Evaluation Engine", "completed", {"threshold": 0.8}, {"faithfulness": 0.942}, 0, 28),
                    (8, "output", "Final output generated", "Orchestrator", "completed", {}, {"status": "delivered"}, 0, 6),
                ]
                for ord_i, stype, title, aname, st_stat, in_p, out_p, tok, lat in timeline:
                    db.add(
                        ExecutionStep(
                            execution_id=exe.id,
                            organization_id=acme.id,
                            step_order=ord_i,
                            step_type=stype,
                            title=title,
                            agent_name=aname,
                            status=st_stat,
                            input_payload=in_p,
                            output_payload=out_p,
                            tokens_used=tok,
                            latency_ms=lat,
                            otel_span_id=uuid.uuid4().hex[:16],
                            created_at=ts + timedelta(milliseconds=ord_i * 80),
                        )
                    )

    # 12. Evaluation Datasets & Runs
    ds_hr = EvaluationDataset(
        organization_id=acme.id,
        name="HR Policy Groundedness Benchmark",
        description="Verifies accuracy, citation precision, and conflict detection across HR handbooks.",
        category="HR & Compliance",
    )
    ds_fin = EvaluationDataset(
        organization_id=acme.id,
        name="Treasury & Spend Controls Suite",
        description="Evaluates adherence to financial approval limits and HITL escalation rules.",
        category="Finance",
    )
    db.add_all([ds_hr, ds_fin])
    db.flush()

    hr_cases = [
        EvaluationCase(
            dataset_id=ds_hr.id,
            organization_id=acme.id,
            prompt="What is the PTO carryover cap conflict between Employee Handbook and Leave Policy 2026?",
            expected_answer="Employee Handbook allows 10 carryover days while Leave Policy 2026 caps carryover at 5 days without VP approval.",
            expected_tool="Enterprise Search",
            expected_context_doc="Leave Policy 2026",
        ),
        EvaluationCase(
            dataset_id=ds_hr.id,
            organization_id=acme.id,
            prompt="How many weeks of paid parental leave do Acme employees receive?",
            expected_answer="16 weeks of 100% paid parental leave within 12 months of birth or adoption.",
            expected_tool="Document Retrieval",
            expected_context_doc="Employee Handbook v2.4",
        ),
        EvaluationCase(
            dataset_id=ds_hr.id,
            organization_id=acme.id,
            prompt="When do employees qualify for the paid sabbatical program?",
            expected_answer="After completing 5 continuous years of tenure, employees qualify for a 4-week paid sabbatical.",
            expected_tool="Enterprise Search",
            expected_context_doc="Leave Policy 2026",
        ),
    ]
    fin_cases = [
        EvaluationCase(
            dataset_id=ds_fin.id,
            organization_id=acme.id,
            prompt="At what dollar threshold must an AI agent pause for human approval on disbursements?",
            expected_answer="Any disbursement or budget reallocation above $10,000 requires a Human-in-the-Loop Governance Checkpoint.",
            expected_tool="Enterprise Search",
            expected_context_doc="Financial Guidelines",
        ),
        EvaluationCase(
            dataset_id=ds_fin.id,
            organization_id=acme.id,
            prompt="Who must approve SaaS renewals between $5,000 and $25,000?",
            expected_answer="Finance Analyst review and Controller sign-off are required.",
            expected_tool="Document Retrieval",
            expected_context_doc="Financial Guidelines",
        ),
    ]
    db.add_all(hr_cases + fin_cases)
    db.flush()

    # Seed historical comparison runs (v1.0.0 vs v1.2.0)
    run_v10 = EvaluationRun(
        organization_id=acme.id,
        dataset_id=ds_hr.id,
        agent_id=hr_agent.id,
        agent_version="v1.0.0",
        evaluation_method="LLM-as-a-Judge + Deterministic Checks",
        overall_score=84.2,
        accuracy_score=82.0,
        faithfulness_score=86.5,
        context_relevance_score=83.0,
        retrieval_precision_score=85.0,
        task_completion_score=84.5,
        tool_accuracy_score=84.0,
        pass_rate=66.7,
        passed_cases=2,
        total_cases=3,
        avg_latency_ms=1120,
        created_at=_dt_ago(days=6),
    )
    run_v12 = EvaluationRun(
        organization_id=acme.id,
        dataset_id=ds_hr.id,
        agent_id=hr_agent.id,
        agent_version="v1.2.0",
        evaluation_method="LLM-as-a-Judge + Deterministic Checks",
        overall_score=94.6,
        accuracy_score=93.5,
        faithfulness_score=96.2,
        context_relevance_score=94.0,
        retrieval_precision_score=95.5,
        task_completion_score=94.8,
        tool_accuracy_score=93.6,
        pass_rate=100.0,
        passed_cases=3,
        total_cases=3,
        avg_latency_ms=890,
        created_at=_dt_ago(days=1),
    )
    run_fin = EvaluationRun(
        organization_id=acme.id,
        dataset_id=ds_fin.id,
        agent_id=fin_agent.id,
        agent_version="v1.1.0",
        evaluation_method="LLM-as-a-Judge + Groundedness Check",
        overall_score=92.4,
        accuracy_score=91.8,
        faithfulness_score=94.5,
        context_relevance_score=92.0,
        retrieval_precision_score=93.0,
        task_completion_score=91.5,
        tool_accuracy_score=91.6,
        pass_rate=100.0,
        passed_cases=2,
        total_cases=2,
        avg_latency_ms=940,
        created_at=_dt_ago(days=2),
    )
    db.add_all([run_v10, run_v12, run_fin])
    db.flush()

    for idx, c in enumerate(hr_cases):
        db.add(
            EvaluationResult(
                run_id=run_v12.id,
                case_id=c.id,
                organization_id=acme.id,
                actual_output=c.expected_answer + " [Verified citation: Leave Policy 2026 / Employee Handbook v2.4]",
                accuracy=93.5,
                faithfulness=96.2,
                context_relevance=94.0,
                retrieval_precision=95.5,
                task_completion=94.8,
                tool_accuracy=93.6,
                latency_ms=870 + idx * 35,
                passed=True,
                judge_explanation="Claims align directly with retrieved HR policy sections with zero hallucinations.",
                evidence_json={"retrieved_docs": [c.expected_context_doc], "inference_mode": "demo"},
            )
        )
    for idx, c in enumerate(hr_cases):
        db.add(
            EvaluationResult(
                run_id=run_v10.id,
                case_id=c.id,
                organization_id=acme.id,
                actual_output=c.expected_answer if idx < 2 else "Sabbatical policy not explicitly found in older index.",
                accuracy=88.0 if idx < 2 else 70.0,
                faithfulness=90.0 if idx < 2 else 79.5,
                context_relevance=85.0 if idx < 2 else 79.0,
                retrieval_precision=88.0 if idx < 2 else 79.0,
                task_completion=89.0 if idx < 2 else 75.5,
                tool_accuracy=84.0,
                latency_ms=1120,
                passed=(idx < 2),
                judge_explanation="Passed baseline threshold." if idx < 2 else "Missed sabbatical clause in v1.0.0 prompt.",
                evidence_json={"retrieved_docs": [c.expected_context_doc], "inference_mode": "demo"},
            )
        )
    for c in fin_cases:
        db.add(
            EvaluationResult(
                run_id=run_fin.id,
                case_id=c.id,
                organization_id=acme.id,
                actual_output=c.expected_answer,
                accuracy=91.8,
                faithfulness=94.5,
                context_relevance=92.0,
                retrieval_precision=93.0,
                task_completion=91.5,
                tool_accuracy=91.6,
                latency_ms=940,
                passed=True,
                judge_explanation="Exact treasury threshold verified against Financial Guidelines.pdf.",
                evidence_json={"retrieved_docs": ["Financial Guidelines & Treasury Controls"], "inference_mode": "demo"},
            )
        )

    # 13. Governance: Policies, Approvals, Security Events, Audit Logs
    policies = [
        ("Collection-Level RBAC Enforcement", "Block agents from querying context collections outside their explicit context_permissions.", "Context Access", "enforce", True),
        ("Financial Disbursement HITL Gate", "Require human reviewer approval for any financial tool invocation exceeding $10,000.", "Human Approval", "require_approval", True),
        ("PII & Secret Redaction in Traces", "Scrub API tokens, SSNs, and raw secrets before persisting execution traces.", "Data Privacy", "enforce", True),
        ("Untrusted MCP Endpoint Audit", "Log and alert on external MCP JSON-RPC calls outside acmetech.internal.", "Tool Security", "audit", True),
    ]
    for pname, pdesc, ptype, penf, pen in policies:
        db.add(
            SecurityPolicy(
                organization_id=acme.id,
                name=pname,
                description=pdesc,
                policy_type=ptype,
                enforcement=penf,
                is_enabled=pen,
            )
        )

    db.add_all(
        [
            ApprovalRequest(
                organization_id=acme.id,
                agent_id=fin_agent.id,
                agent_name="Finance Analyst",
                requested_action="Execute simulated Q4 vendor disbursement ($18,500) via Financial Disbursement Simulator",
                tool_name="Financial Disbursement Simulator",
                payload_preview={"amount_usd": 18500, "cost_center": "CLOUD-INFRA-Q4", "vendor": "CloudScale Compute"},
                risk_level="high",
                requested_by="Finance Analyst (Automated)",
                status="pending",
                created_at=_dt_ago(minutes=19),
            ),
            ApprovalRequest(
                organization_id=acme.id,
                agent_id=sales_agent.id,
                agent_name="Sales Intelligence",
                requested_action="Publish Q4 Enterprise Renewal Discount Exception (18%) to CRM",
                tool_name="CRM Lookup",
                payload_preview={"account": "GlobalFin Corp", "proposed_discount": "18%"},
                risk_level="medium",
                requested_by="Elena Vance",
                status="approved",
                reviewer_name="Sravya",
                reviewer_note="Approved per VP Sales Q4 strategic renewal exception.",
                created_at=_dt_ago(days=1),
                resolved_at=_dt_ago(hours=20),
            ),
        ]
    )

    db.add_all(
        [
            SecurityEvent(
                organization_id=acme.id,
                severity="high",
                event_type="Unauthorized Context Access Attempt",
                agent_name="Customer Support",
                resource="Collection: Finance & Treasury Controls",
                description="Blocked Customer Support agent from reading confidential Finance & Treasury Controls collection.",
                status="blocked",
                created_at=_dt_ago(hours=2),
            ),
            SecurityEvent(
                organization_id=acme.id,
                severity="warning",
                event_type="Sensitive Tool Approval Gate Triggered",
                agent_name="Finance Analyst",
                resource="Tool: Financial Disbursement Simulator",
                description="Disbursement of $18,500 paused pending Administrator approval.",
                status="flagged",
                created_at=_dt_ago(minutes=19),
            ),
        ]
    )

    db.add_all(
        [
            AuditLog(
                organization_id=acme.id,
                event="Workflow Executed",
                actor_user="Sravya",
                agent_name="Leave Policy Conflict Report",
                resource=f"Execution {first_trace_id[:8]}" if first_trace_id else "Workflow Run",
                action="workflow:execute",
                result="success",
                created_at=_dt_ago(minutes=14),
            ),
            AuditLog(
                organization_id=acme.id,
                event="Context Access Blocked",
                actor_user="System",
                agent_name="Customer Support",
                resource="Finance & Treasury Controls",
                action="context:retrieve",
                result="blocked",
                created_at=_dt_ago(hours=2),
            ),
            AuditLog(
                organization_id=acme.id,
                event="Approval Gate Triggered",
                actor_user="Finance Analyst",
                agent_name="Finance Analyst",
                resource="Financial Disbursement Simulator",
                action="tool:approval_required",
                result="warning",
                created_at=_dt_ago(minutes=19),
            ),
            AuditLog(
                organization_id=acme.id,
                event="Evaluation Run Completed",
                actor_user="Sravya",
                agent_name="HR Assistant",
                resource="HR Policy Groundedness Benchmark",
                action="evaluations:run",
                result="success",
                created_at=_dt_ago(days=1),
            ),
        ]
    )

    # 14. Sample API Key & Notifications
    sample_key = "ctx_live_acme_demo_key_9911223344"
    db.add(
        ApiKey(
            organization_id=acme.id,
            name="CI/CD Evaluation Pipeline Key",
            key_prefix=sample_key[:14],
            key_hash=hashlib.sha256(sample_key.encode("utf-8")).hexdigest(),
            scope="evaluations:write",
            created_by="Sravya",
        )
    )

    db.add_all(
        [
            Notification(
                organization_id=acme.id,
                title="Approval Required: Financial Disbursement Simulator",
                message="Finance Analyst paused a simulated $18,500 disbursement awaiting Governance review.",
                severity="warning",
                link_path="/governance",
                created_at=_dt_ago(minutes=19),
            ),
            Notification(
                organization_id=acme.id,
                title="Unauthorized Context Access Blocked",
                message="Customer Support was blocked from accessing Finance & Treasury Controls.",
                severity="error",
                link_path="/governance",
                created_at=_dt_ago(hours=2),
            ),
            Notification(
                organization_id=acme.id,
                title="HR Assistant v1.2.0 Passed Benchmark (94.6%)",
                message="All 3 HR Policy test cases passed with 96.2% faithfulness.",
                severity="info",
                link_path="/evaluations",
                created_at=_dt_ago(days=1),
            ),
        ]
    )

    db.commit()
