// Static browser-sandbox adapter used ONLY when built for GitHub Pages (VITE_GITHUB_PAGES=true)
// where no Python FastAPI backend server is available.

const DB_STORAGE_KEY = 'contextos_static_db_v1';

function uid(prefix = 'id'): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
}

function isoAgo(mins = 0): string {
  return new Date(Date.now() - mins * 60000).toISOString();
}

function createInitialDb() {
  const orgId = 'org_acme_01';
  const org2Id = 'org_acme_labs';
  const userId = 'usr_sravya_01';

  const colHr = 'col_hr_01';
  const colFin = 'col_fin_01';
  const colSales = 'col_sales_01';
  const colSup = 'col_sup_01';

  const agHr = 'ag_hr_01';
  const agFin = 'ag_fin_01';
  const agSales = 'ag_sales_01';
  const agSup = 'ag_sup_01';
  const agRes = 'ag_res_01';

  const tools = [
    {
      id: 'tl_search',
      name: 'Enterprise Search',
      slug: 'enterprise-search',
      category: 'Search',
      description: 'Hybrid semantic and keyword search across authorized Context Hub collections.',
      protocol: 'internal',
      endpoint_url: 'internal://context-hub/search',
      input_schema: { type: 'object', required: ['query'], properties: { query: { type: 'string' } } },
      output_schema: { type: 'object', properties: { matches: { type: 'array' } } },
      required_permission: 'context:read',
      requires_approval: false,
      status: 'connected',
      assigned_agents_count: 4,
      last_executed_at: isoAgo(18),
    },
    {
      id: 'tl_doc',
      name: 'Document Retrieval',
      slug: 'document-retrieval',
      category: 'Knowledge',
      description: 'Retrieves grounded document excerpts with provenance metadata.',
      protocol: 'internal',
      endpoint_url: 'internal://context-hub/retrieve',
      input_schema: { type: 'object', required: ['query'], properties: { query: { type: 'string' } } },
      output_schema: { type: 'object', properties: { matches: { type: 'array' } } },
      required_permission: 'context:read',
      requires_approval: false,
      status: 'connected',
      assigned_agents_count: 3,
      last_executed_at: isoAgo(25),
    },
    {
      id: 'tl_db',
      name: 'Database Query',
      slug: 'database-query',
      category: 'Data',
      description: 'Executes read-only parameterized SQL queries against analytics views.',
      protocol: 'internal',
      endpoint_url: 'postgres://analytics-ro.acmetech.internal:5432/warehouse',
      input_schema: { type: 'object', required: ['query'], properties: { query: { type: 'string' } } },
      output_schema: { type: 'object', properties: { rows: { type: 'array' } } },
      required_permission: 'tools:execute',
      requires_approval: false,
      status: 'connected',
      assigned_agents_count: 2,
      last_executed_at: isoAgo(45),
    },
    {
      id: 'tl_calc',
      name: 'Calculator',
      slug: 'calculator',
      category: 'Utility',
      description: 'Deterministic mathematical expression evaluator for financial and SLA calculations.',
      protocol: 'internal',
      endpoint_url: 'internal://compute/calculator',
      input_schema: { type: 'object', required: ['expression'], properties: { expression: { type: 'string' } } },
      output_schema: { type: 'object', properties: { result: { type: 'number' } } },
      required_permission: 'tools:execute',
      requires_approval: false,
      status: 'connected',
      assigned_agents_count: 2,
      last_executed_at: isoAgo(30),
    },
    {
      id: 'tl_crm',
      name: 'CRM Lookup',
      slug: 'crm-lookup',
      category: 'CRM',
      description: 'Fetches enterprise customer ARR, renewal dates, and health score.',
      protocol: 'rest',
      endpoint_url: 'https://crm-gateway.acmetech.internal/v2/accounts',
      input_schema: { type: 'object', required: ['account_name'], properties: { account_name: { type: 'string' } } },
      output_schema: { type: 'object', properties: { arr_usd: { type: 'number' } } },
      required_permission: 'tools:execute',
      requires_approval: false,
      status: 'connected',
      assigned_agents_count: 1,
      last_executed_at: isoAgo(60),
    },
    {
      id: 'tl_mcp',
      name: 'MCP Server',
      slug: 'mcp-server',
      category: 'MCP',
      description: 'Model Context Protocol bridge exposing policy verification via JSON-RPC 2.0.',
      protocol: 'mcp',
      endpoint_url: 'mcp://context-bridge.acmetech.internal:8443',
      input_schema: { type: 'object', required: ['query'], properties: { query: { type: 'string' } } },
      output_schema: { type: 'object', properties: { jsonrpc: { type: 'string' } } },
      required_permission: 'tools:execute',
      requires_approval: false,
      status: 'connected',
      assigned_agents_count: 3,
      last_executed_at: isoAgo(12),
    },
    {
      id: 'tl_fin',
      name: 'Financial Disbursement Simulator',
      slug: 'financial-disbursement-simulator',
      category: 'Governance',
      description: 'Simulated treasury disbursement gated by mandatory Human-in-the-Loop approval.',
      protocol: 'internal',
      endpoint_url: 'internal://treasury/simulate-disbursement',
      input_schema: { type: 'object', required: ['amount_usd', 'cost_center'], properties: { amount_usd: { type: 'number' } } },
      output_schema: { type: 'object', properties: { status: { type: 'string' } } },
      required_permission: 'governance:approve',
      requires_approval: true,
      status: 'connected',
      assigned_agents_count: 1,
      last_executed_at: isoAgo(20),
    },
  ];

  const agents = [
    {
      id: agHr,
      organization_id: orgId,
      name: 'HR Assistant',
      slug: 'hr-assistant',
      description: 'Answers employee policy questions, audits leave guidelines, and detects handbook conflicts.',
      objective: 'Ground HR policy answers in verified documents and detect cross-revision conflicts.',
      agent_type: 'People Ops',
      version: 'v1.2.0',
      model_provider: 'NVIDIA',
      model_name: 'nvidia/nemotron-3.5-lightning-30b-a3b',
      system_prompt: 'You are Acme Technologies HR Policy Assistant. Ground every answer in verified HR policy documents.',
      temperature: 0.15,
      max_tokens: 2048,
      capabilities: ['Policy Retrieval', 'Conflict Detection', 'Onboarding Guidance'],
      context_permissions: [colHr, colSup],
      tool_ids: ['tl_search', 'tl_doc', 'tl_mcp'],
      status: 'active',
      last_execution_at: isoAgo(14),
    },
    {
      id: agFin,
      organization_id: orgId,
      name: 'Finance Analyst',
      slug: 'finance-analyst',
      description: 'Analyzes quarterly financial controls, budget utilization, and treasury approval thresholds.',
      objective: 'Verify departmental spend and escalate disbursements over $10,000 for HITL review.',
      agent_type: 'Finance',
      version: 'v1.1.0',
      model_provider: 'NVIDIA',
      model_name: 'nvidia/nemotron-3.5-lightning-30b-a3b',
      system_prompt: 'You are Acme Technologies Finance Analyst. Verify spending against treasury controls.',
      temperature: 0.1,
      max_tokens: 2048,
      capabilities: ['Variance Analysis', 'Treasury Governance', 'Budget Forecasting'],
      context_permissions: [colFin, colSup],
      tool_ids: ['tl_search', 'tl_db', 'tl_calc', 'tl_fin'],
      status: 'active',
      last_execution_at: isoAgo(38),
    },
    {
      id: agSales,
      organization_id: orgId,
      name: 'Sales Intelligence',
      slug: 'sales-intelligence',
      description: 'Synthesizes CRM pipeline health, enterprise ARR expansion, and pricing discount governance.',
      objective: 'Analyze deal velocity and enforce FY26 discount approval tiers.',
      agent_type: 'Revenue & GTM',
      version: 'v1.0.0',
      model_provider: 'NVIDIA',
      model_name: 'nvidia/nemotron-3.5-lightning-30b-a3b',
      system_prompt: 'You are Acme Technologies Sales Intelligence Agent.',
      temperature: 0.25,
      max_tokens: 2048,
      capabilities: ['CRM Enrichment', 'Pipeline Diagnostics', 'Deal Desk'],
      context_permissions: [colSales, colSup],
      tool_ids: ['tl_search', 'tl_crm', 'tl_calc'],
      status: 'active',
      last_execution_at: isoAgo(60),
    },
    {
      id: agSup,
      organization_id: orgId,
      name: 'Customer Support',
      slug: 'customer-support',
      description: 'Resolves Tier-1 and Tier-2 customer inquiries using SLA guidelines and product runbooks.',
      objective: 'Respond within SLA timelines and protect customer PII.',
      agent_type: 'Support',
      version: 'v1.3.0',
      model_provider: 'NVIDIA',
      model_name: 'nvidia/nemotron-3.5-bolt-e4b',
      system_prompt: 'You are Acme Technologies Customer Support Agent.',
      temperature: 0.2,
      max_tokens: 1536,
      capabilities: ['SLA Triage', 'Runbook Lookup', 'Ticket Summarization'],
      context_permissions: [colSup],
      tool_ids: ['tl_doc', 'tl_mcp'],
      status: 'active',
      last_execution_at: isoAgo(8),
    },
    {
      id: agRes,
      organization_id: orgId,
      name: 'Enterprise Research',
      slug: 'enterprise-research',
      description: 'Cross-functional deep research agent synthesizing policies, market briefs, and internal reports.',
      objective: 'Reconcile cross-collection knowledge into cited executive briefs.',
      agent_type: 'Research',
      version: 'v2.0.0',
      model_provider: 'NVIDIA',
      model_name: 'nvidia/nemotron-3.5-lightning-30b-a3b',
      system_prompt: 'You are Acme Technologies Enterprise Research Agent.',
      temperature: 0.2,
      max_tokens: 4096,
      capabilities: ['Cross-Collection RAG', 'Policy Reconciliation', 'Executive Briefs'],
      context_permissions: [colHr, colFin, colSales, colSup],
      tool_ids: ['tl_search', 'tl_doc', 'tl_db', 'tl_mcp'],
      status: 'active',
      last_execution_at: isoAgo(22),
    },
  ];

  const collections = [
    {
      id: colHr,
      name: 'HR & People Policies',
      description: 'Employee handbooks, leave policies, benefits, and workplace compliance guidelines.',
      access_level: 'restricted',
      allowed_agent_ids: [agHr, agRes],
      tags: ['HR', 'Compliance', 'PTO'],
    },
    {
      id: colFin,
      name: 'Finance & Treasury Controls',
      description: 'Expense approval limits, procurement guidelines, and quarterly financial governance.',
      access_level: 'restricted',
      allowed_agent_ids: [agFin, agRes],
      tags: ['Finance', 'Audit', 'SOX'],
    },
    {
      id: colSales,
      name: 'Sales & GTM Playbooks',
      description: 'FY26 enterprise pricing tiers, discount approval matrix, and competitive battlecards.',
      access_level: 'restricted',
      allowed_agent_ids: [agSales, agRes],
      tags: ['Sales', 'Revenue', 'CRM'],
    },
    {
      id: colSup,
      name: 'Support & Product Knowledge',
      description: 'Customer SLA tiers, troubleshooting runbooks, and release documentation.',
      access_level: 'public',
      allowed_agent_ids: [agHr, agFin, agSales, agSup, agRes],
      tags: ['Support', 'SLA'],
    },
  ];

  const documents = [
    {
      id: 'doc_handbook',
      title: 'Employee Handbook v2.4',
      file_name: 'Employee_Handbook_v2.4.pdf',
      file_type: 'PDF',
      file_size: 482190,
      collection_id: colHr,
      collection_name: 'HR & People Policies',
      version: '1.0',
      status: 'indexed',
      chunk_count: 2,
      freshness_status: 'fresh',
      last_indexed_at: isoAgo(1440),
      chunks: [
        {
          id: 'ch_hb_1',
          chunk_index: 0,
          page_number: 1,
          section_title: 'Section 4: Paid Time Off',
          content:
            'All full-time employees accrue 20 days of annual paid time off (PTO) per calendar year. Section 4.2 PTO Carryover: Employees may carry over up to 10 unused PTO days into Q1 of the following calendar year without executive sign-off.',
        },
        {
          id: 'ch_hb_2',
          chunk_index: 1,
          page_number: 2,
          section_title: 'Section 4.3-4.4 Leave Rules',
          content:
            'Section 4.3 Advance Notice: Planned leave exceeding 3 consecutive business days requires 5 business days advance notice in Workday. Section 4.4 Parental Leave: Primary and secondary caregivers receive 16 weeks of 100% paid parental leave.',
        },
      ],
    },
    {
      id: 'doc_leave',
      title: 'Leave Policy 2026',
      file_name: 'Leave_Policy_2026.docx',
      file_type: 'DOCX',
      file_size: 194320,
      collection_id: colHr,
      collection_name: 'HR & People Policies',
      version: '1.0',
      status: 'indexed',
      chunk_count: 2,
      freshness_status: 'fresh',
      last_indexed_at: isoAgo(1440),
      chunks: [
        {
          id: 'ch_lp_1',
          chunk_index: 0,
          page_number: 1,
          section_title: 'Annual Entitlement & Carryover',
          content:
            'Full-time salaried staff receive 20 days of annual PTO plus 11 company-observed holidays and 10 paid sick days. Effective FY26, employees may carry over a maximum of 5 unused PTO days into the next calendar year; any carryover above 5 days requires VP People approval before December 15.',
        },
        {
          id: 'ch_lp_2',
          chunk_index: 1,
          page_number: 2,
          section_title: 'Notice Window & Sabbatical',
          content:
            'Planned absences of more than 3 business days require at least 10 business days advance manager approval. Employees completing 5 continuous years of tenure qualify for a 4-week paid sabbatical.',
        },
      ],
    },
    {
      id: 'doc_fin',
      title: 'Financial Guidelines & Treasury Controls',
      file_name: 'Financial_Guidelines.pdf',
      file_type: 'PDF',
      file_size: 612400,
      collection_id: colFin,
      collection_name: 'Finance & Treasury Controls',
      version: '1.0',
      status: 'indexed',
      chunk_count: 1,
      freshness_status: 'fresh',
      last_indexed_at: isoAgo(1440),
      chunks: [
        {
          id: 'ch_fin_1',
          chunk_index: 0,
          page_number: 1,
          section_title: 'Spend Authority & Guardrails',
          content:
            'Department Leads may approve SaaS renewals up to $5,000. Spend between $5,000 and $25,000 requires Finance Analyst review and Controller sign-off. Any AI agent proposing a financial disbursement above $10,000 must pause at a Human-in-the-Loop Governance Checkpoint.',
        },
      ],
    },
    {
      id: 'doc_sales',
      title: 'FY26 Enterprise Sales Strategy',
      file_name: 'Sales_Strategy_FY26.csv',
      file_type: 'CSV',
      file_size: 128540,
      collection_id: colSales,
      collection_name: 'Sales & GTM Playbooks',
      version: '1.0',
      status: 'indexed',
      chunk_count: 1,
      freshness_status: 'fresh',
      last_indexed_at: isoAgo(1440),
      chunks: [
        {
          id: 'ch_sal_1',
          chunk_index: 0,
          page_number: 1,
          section_title: 'Discount Matrix',
          content:
            'Enterprise Plus ($250,000+ ARR): Max Standard Discount 15%, Escalation VP Sales + Finance Analyst. Mid-Market Growth ($60,000-$249,000): Max Discount 10%. Starter Cloud (<$60,000): Max Discount 5%. Net dollar retention target is 124%.',
        },
      ],
    },
    {
      id: 'doc_sup',
      title: 'Customer Support SLA Guidelines',
      file_name: 'Customer_Support_Guidelines.md',
      file_type: 'MD',
      file_size: 86400,
      collection_id: colSup,
      collection_name: 'Support & Product Knowledge',
      version: '1.0',
      status: 'indexed',
      chunk_count: 1,
      freshness_status: 'fresh',
      last_indexed_at: isoAgo(1440),
      chunks: [
        {
          id: 'ch_sup_1',
          chunk_index: 0,
          page_number: 1,
          section_title: 'SLA Tiers & Privacy',
          content:
            'P1 Critical Outage: 15-minute first response SLA, 4-hour mitigation target, mandatory incident commander escalation. P2 High Severity: 1-hour response SLA for Enterprise Plus accounts. Support agents must never export raw customer PII or API tokens.',
        },
      ],
    },
  ];

  const workflows = [
    {
      id: 'wf_leave',
      name: 'Leave Policy Conflict Report',
      description: 'Retrieves HR policies, detects conflicts across handbook revisions, and compiles a cited report.',
      version: 'v1.2.0',
      status: 'active',
      environment: 'production',
      nodes: [
        { id: 'n1', node_key: 'start_1', node_type: 'start', label: 'Start Request', agent_id: null, config: {}, position_x: 60, position_y: 160 },
        { id: 'n2', node_key: 'ctx_1', node_type: 'context', label: 'Context Hub Retrieval', agent_id: null, config: {}, position_x: 280, position_y: 160 },
        { id: 'n3', node_key: 'ag_hr', node_type: 'agent', label: 'HR Assistant', agent_id: agHr, config: {}, position_x: 520, position_y: 90 },
        { id: 'n4', node_key: 'ag_res', node_type: 'agent', label: 'Enterprise Research', agent_id: agRes, config: {}, position_x: 520, position_y: 230 },
        { id: 'n5', node_key: 'cond_1', node_type: 'condition', label: 'Groundedness Evaluation', agent_id: null, config: {}, position_x: 780, position_y: 160 },
        { id: 'n6', node_key: 'end_1', node_type: 'end', label: 'Final Policy Report', agent_id: null, config: {}, position_x: 1020, position_y: 160 },
      ],
      edges: [
        { id: 'e1', source_node_key: 'start_1', target_node_key: 'ctx_1', condition_label: 'Query' },
        { id: 'e2', source_node_key: 'ctx_1', target_node_key: 'ag_hr', condition_label: 'Authorized Chunks' },
        { id: 'e3', source_node_key: 'ag_hr', target_node_key: 'ag_res', condition_label: 'Draft Findings' },
        { id: 'e4', source_node_key: 'ag_res', target_node_key: 'cond_1', condition_label: 'Conflict Matrix' },
        { id: 'e5', source_node_key: 'cond_1', target_node_key: 'end_1', condition_label: 'Pass >= 0.85' },
      ],
    },
    {
      id: 'wf_sales',
      name: 'Multi-Agent Sales Performance Analysis',
      description: 'Coordinates Research, Finance, and Sales agents with a Governance approval checkpoint.',
      version: 'v1.0.0',
      status: 'active',
      environment: 'production',
      nodes: [
        { id: 'sn1', node_key: 's_start', node_type: 'start', label: 'Start Analysis', agent_id: null, config: {}, position_x: 60, position_y: 160 },
        { id: 'sn2', node_key: 's_res', node_type: 'agent', label: 'Enterprise Research', agent_id: agRes, config: {}, position_x: 290, position_y: 160 },
        { id: 'sn3', node_key: 's_fin', node_type: 'agent', label: 'Finance Analyst', agent_id: agFin, config: {}, position_x: 520, position_y: 160 },
        { id: 'sn4', node_key: 's_sales', node_type: 'agent', label: 'Sales Intelligence', agent_id: agSales, config: {}, position_x: 750, position_y: 160 },
        { id: 'sn5', node_key: 's_app', node_type: 'approval', label: 'VP Governance Approval', agent_id: null, config: {}, position_x: 980, position_y: 160 },
        { id: 'sn6', node_key: 's_end', node_type: 'end', label: 'Final Executive Summary', agent_id: null, config: {}, position_x: 1210, position_y: 160 },
      ],
      edges: [
        { id: 'se1', source_node_key: 's_start', target_node_key: 's_res', condition_label: 'Init' },
        { id: 'se2', source_node_key: 's_res', target_node_key: 's_fin', condition_label: 'Context' },
        { id: 'se3', source_node_key: 's_fin', target_node_key: 's_sales', condition_label: 'Margins' },
        { id: 'se4', source_node_key: 's_sales', target_node_key: 's_app', condition_label: 'Review Gate' },
        { id: 'se5', source_node_key: 's_app', target_node_key: 's_end', condition_label: 'Approved' },
      ],
    },
  ];

  const traces = Array.from({ length: 14 }).map((_, idx) => {
    const ag = agents[idx % agents.length];
    const isFailed = idx === 6;
    const inTok = 540 + idx * 45;
    const outTok = 290 + idx * 25;
    return {
      id: `tr_acme_${100 + idx}`,
      agent_id: ag.id,
      agent_name: ag.name,
      workflow_id: idx === 0 ? 'wf_leave' : idx % 4 === 0 ? 'wf_sales' : null,
      workflow_name: idx === 0 ? 'Leave Policy Conflict Report' : idx % 4 === 0 ? 'Multi-Agent Sales Performance Analysis' : 'Direct Agent Run',
      triggered_by: idx % 2 === 0 ? 'Sravya' : 'Marcus Chen',
      environment: 'production',
      input_prompt:
        idx === 0
          ? "Prepare a report on the company's employee leave policy and identify any policy conflicts."
          : `Analyze ${ag.agent_type} guidelines and summarize key compliance controls.`,
      final_output: isFailed
        ? 'Error: Upstream tool timeout exceeded 30s limit.'
        : `Grounded enterprise synthesis from ${ag.name} referencing verified Context Hub policies.`,
      status: isFailed ? 'failed' : 'completed',
      model_name: ag.model_name,
      inference_mode: 'demo',
      input_tokens: inTok,
      output_tokens: outTok,
      total_tokens: inTok + outTok,
      estimated_cost: Number(((inTok / 1000) * 0.0005 + (outTok / 1000) * 0.0015).toFixed(5)),
      duration_ms: 820 + idx * 95,
      otel_trace_id: `4bf92f3577b34da6a3ce929d0e0e47${10 + idx}`,
      created_at: isoAgo(idx * 520 + 15),
      steps: [
        { id: `st_${idx}_1`, step_order: 1, step_type: 'request', title: 'Request received & validated', agent_name: 'Orchestrator', status: 'completed', input_payload: { env: 'production' }, output_payload: { valid: true }, tokens_used: 0, latency_ms: 8, otel_span_id: 'a1b2c3d4' },
        { id: `st_${idx}_2`, step_order: 2, step_type: 'governance_check', title: 'RBAC & context permissions verified', agent_name: ag.name, status: 'completed', input_payload: { permissions: ag.context_permissions }, output_payload: { authorized: true }, tokens_used: 0, latency_ms: 12, otel_span_id: 'b2c3d4e5' },
        { id: `st_${idx}_3`, step_order: 3, step_type: 'context_retrieval', title: 'Retrieved grounded chunks from Context Hub', agent_name: 'Context Hub', status: 'completed', input_payload: { mode: 'hybrid' }, output_payload: { chunk_count: 3 }, tokens_used: 0, latency_ms: 24, otel_span_id: 'c3d4e5f6' },
        { id: `st_${idx}_4`, step_order: 4, step_type: 'llm_call', title: 'LLM synthesis completed', agent_name: ag.name, status: isFailed ? 'failed' : 'completed', input_payload: { model: ag.model_name }, output_payload: { tokens: inTok + outTok }, tokens_used: inTok + outTok, latency_ms: 680 + idx * 70, otel_span_id: 'd4e5f6a7' },
      ],
    };
  });

  const evalDatasets = [
    {
      id: 'ds_hr',
      name: 'HR Policy Groundedness Benchmark',
      description: 'Verifies accuracy, citation precision, and conflict detection across HR handbooks.',
      category: 'HR & Compliance',
      cases: [
        {
          id: 'case_1',
          prompt: 'What is the PTO carryover cap conflict between Employee Handbook and Leave Policy 2026?',
          expected_answer: 'Employee Handbook allows 10 carryover days while Leave Policy 2026 caps carryover at 5 days without VP approval.',
          expected_context_doc: 'Leave Policy 2026',
        },
        {
          id: 'case_2',
          prompt: 'How many weeks of paid parental leave do Acme employees receive?',
          expected_answer: '16 weeks of 100% paid parental leave.',
          expected_context_doc: 'Employee Handbook v2.4',
        },
      ],
    },
  ];

  const evalRuns = [
    {
      id: 'run_v12',
      dataset_id: 'ds_hr',
      dataset_name: 'HR Policy Groundedness Benchmark',
      agent_id: agHr,
      agent_name: 'HR Assistant',
      agent_version: 'v1.2.0',
      evaluation_method: 'Groundedness & Citation Precision',
      overall_score: 94.6,
      accuracy_score: 93.5,
      faithfulness_score: 96.2,
      context_relevance_score: 94.0,
      retrieval_precision_score: 95.5,
      task_completion_score: 94.8,
      tool_accuracy_score: 93.6,
      pass_rate: 100.0,
      passed_cases: 2,
      total_cases: 2,
      avg_latency_ms: 890,
      status: 'completed',
      created_at: isoAgo(1440),
      results: [
        {
          id: 'res_1',
          prompt: 'What is the PTO carryover cap conflict between Employee Handbook and Leave Policy 2026?',
          expected_answer: 'Employee Handbook allows 10 carryover days while Leave Policy 2026 caps carryover at 5 days without VP approval.',
          actual_output: 'Employee Handbook v2.4 permits 10 carryover days, whereas Leave Policy 2026 caps carryover at 5 days without VP People approval.',
          accuracy: 94.2,
          faithfulness: 96.5,
          retrieval_precision: 95.5,
          latency_ms: 870,
          passed: true,
          judge_explanation: 'Grounded directly in Leave Policy 2026 and Employee Handbook v2.4.',
        },
      ],
    },
    {
      id: 'run_v10',
      dataset_id: 'ds_hr',
      dataset_name: 'HR Policy Groundedness Benchmark',
      agent_id: agHr,
      agent_name: 'HR Assistant',
      agent_version: 'v1.0.0',
      evaluation_method: 'Groundedness & Citation Precision',
      overall_score: 84.2,
      accuracy_score: 82.0,
      faithfulness_score: 86.5,
      context_relevance_score: 83.0,
      retrieval_precision_score: 85.0,
      task_completion_score: 84.5,
      tool_accuracy_score: 84.0,
      pass_rate: 50.0,
      passed_cases: 1,
      total_cases: 2,
      avg_latency_ms: 1120,
      status: 'completed',
      created_at: isoAgo(5760),
      results: [],
    },
  ];

  return {
    users: [
      {
        id: userId,
        email: 'sravya@acmetech.io',
        password: 'contextos-demo',
        full_name: 'Sravya',
        avatar_initials: 'SR',
        orgIds: [orgId, org2Id],
      },
    ],
    organizations: [
      { id: orgId, name: 'Acme Technologies', slug: 'acme-technologies', plan: 'enterprise', environment: 'production', role_name: 'Organization Owner', created_at: isoAgo(20000) },
      { id: org2Id, name: 'Acme AI Labs (Staging)', slug: 'acme-ai-labs', plan: 'enterprise', environment: 'staging', role_name: 'Organization Owner', created_at: isoAgo(15000) },
    ],
    agents,
    collections,
    documents,
    glossary: [
      { id: 'gl_1', term: 'PTO Carryover Cap', definition: 'Maximum unused PTO days permitted to roll into Q1 (5 days in FY26 Leave Policy).', category: 'HR & Compliance', related_entities: ['Leave Policy 2026', 'Employee Handbook v2.4'], owner: 'VP People' },
      { id: 'gl_2', term: 'HITL Checkpoint', definition: 'Human-in-the-Loop governance pause requiring reviewer approval before high-risk actions.', category: 'Governance', related_entities: ['Financial Disbursement Simulator', 'Finance Analyst'], owner: 'Security Architecture' },
      { id: 'gl_3', term: 'Enterprise Plus Tier', definition: 'Annual tier >= $250k ARR with 15-minute P1 SLA and dedicated VPC isolation.', category: 'Revenue', related_entities: ['GlobalFin Corp', 'Sales Intelligence'], owner: 'RevOps' },
    ],
    entities: [
      { id: 'ent_1', name: 'Sravya', category: 'Employee', description: 'Head of Enterprise AI Infrastructure & Organization Owner', properties: {} },
      { id: 'ent_2', name: 'People & HR', category: 'Department', description: 'Human Resources & Workplace Policy', properties: {} },
      { id: 'ent_3', name: 'Leave Policy 2026', category: 'Policy', description: 'FY26 5-day PTO carryover and 10-day notice policy', properties: {} },
      { id: 'ent_4', name: 'Employee Handbook v2.4', category: 'Document', description: 'Master handbook with legacy 10-day carryover clause', properties: {} },
      { id: 'ent_5', name: 'Finance & Ops', category: 'Department', description: 'Corporate Treasury & Procurement', properties: {} },
      { id: 'ent_6', name: 'Treasury Controls', category: 'Policy', description: '$10k AI disbursement HITL guardrail', properties: {} },
      { id: 'ent_7', name: 'ContextOS Core', category: 'Product', description: 'Enterprise AI Agent Operating System', properties: {} },
      { id: 'ent_8', name: 'GlobalFin Corp', category: 'Customer', description: 'Enterprise Plus customer ($480k ARR)', properties: {} },
    ],
    relationships: [
      { id: 'rel_1', source_entity_id: 'ent_2', target_entity_id: 'ent_3', relationship_type: 'OWNS', weight: 1 },
      { id: 'rel_2', source_entity_id: 'ent_3', target_entity_id: 'ent_4', relationship_type: 'CONFLICTS_WITH', weight: 1 },
      { id: 'rel_3', source_entity_id: 'ent_5', target_entity_id: 'ent_6', relationship_type: 'ENFORCES', weight: 1 },
      { id: 'rel_4', source_entity_id: 'ent_8', target_entity_id: 'ent_7', relationship_type: 'SUBSCRIBES_TO', weight: 1 },
      { id: 'rel_5', source_entity_id: 'ent_1', target_entity_id: 'ent_7', relationship_type: 'LEADS', weight: 1 },
    ],
    tools,
    toolLogs: {},
    workflows,
    traces,
    evalDatasets,
    evalRuns,
    approvals: [
      {
        id: 'app_1',
        execution_id: null,
        agent_id: agFin,
        agent_name: 'Finance Analyst',
        requested_action: 'Execute simulated Q4 vendor disbursement ($18,500) via Financial Disbursement Simulator',
        tool_name: 'Financial Disbursement Simulator',
        payload_preview: { amount_usd: 18500, cost_center: 'CLOUD-INFRA-Q4', vendor: 'CloudScale Compute' },
        risk_level: 'high',
        requested_by: 'Finance Analyst (Automated)',
        status: 'pending',
        created_at: isoAgo(19),
      },
      {
        id: 'app_2',
        execution_id: null,
        agent_id: agSales,
        agent_name: 'Sales Intelligence',
        requested_action: 'Publish Q4 Enterprise Renewal Discount Exception (18%) to CRM',
        tool_name: 'CRM Lookup',
        payload_preview: { account: 'GlobalFin Corp', proposed_discount: '18%' },
        risk_level: 'medium',
        requested_by: 'Elena Vance',
        status: 'approved',
        reviewer_name: 'Sravya',
        reviewer_note: 'Approved per VP Sales Q4 strategic renewal exception.',
        created_at: isoAgo(1440),
      },
    ],
    policies: [
      { id: 'pol_1', name: 'Collection-Level RBAC Enforcement', description: 'Block agents from querying collections outside their context_permissions.', policy_type: 'Context Access', enforcement: 'enforce', is_enabled: true },
      { id: 'pol_2', name: 'Financial Disbursement HITL Gate', description: 'Require human approval for financial tool invocations above $10,000.', policy_type: 'Human Approval', enforcement: 'require_approval', is_enabled: true },
      { id: 'pol_3', name: 'PII & Secret Redaction in Traces', description: 'Scrub API tokens and secrets before persisting execution traces.', policy_type: 'Data Privacy', enforcement: 'enforce', is_enabled: true },
    ],
    auditLogs: [
      { id: 'aud_1', event: 'Workflow Executed', actor_user: 'Sravya', agent_name: 'Leave Policy Conflict Report', resource: 'Execution tr_acme_100', action: 'workflow:execute', result: 'success', created_at: isoAgo(14) },
      { id: 'aud_2', event: 'Context Access Blocked', actor_user: 'System', agent_name: 'Customer Support', resource: 'Finance & Treasury Controls', action: 'context:retrieve', result: 'blocked', created_at: isoAgo(120) },
      { id: 'aud_3', event: 'Approval Gate Triggered', actor_user: 'Finance Analyst', agent_name: 'Finance Analyst', resource: 'Financial Disbursement Simulator', action: 'tool:approval_required', result: 'warning', created_at: isoAgo(19) },
    ],
    securityEvents: [
      { id: 'sec_1', severity: 'high', event_type: 'Unauthorized Context Access Attempt', agent_name: 'Customer Support', resource: 'Collection: Finance & Treasury Controls', description: 'Blocked Customer Support agent from reading confidential Finance & Treasury Controls collection.', status: 'blocked', created_at: isoAgo(120) },
      { id: 'sec_2', severity: 'warning', event_type: 'Sensitive Tool Approval Gate Triggered', agent_name: 'Finance Analyst', resource: 'Tool: Financial Disbursement Simulator', description: 'Disbursement of $18,500 paused pending Administrator approval.', status: 'flagged', created_at: isoAgo(19) },
    ],
    conversations: [
      {
        id: 'conv_welcome',
        title: 'Leave Policy & Governance Q&A',
        model_name: 'nvidia/nemotron-3.5-lightning-30b-a3b',
        temperature: 0.2,
        max_tokens: 2048,
        collection_ids: [],
        attached_document_ids: [],
        top_k: 5,
        score_threshold: 0.12,
        created_at: isoAgo(30),
        updated_at: isoAgo(15),
        messages: [
          {
            id: 'msg_w1',
            role: 'user',
            content: 'How many annual PTO days do employees receive and what is the carryover limit?',
            citations: [],
            created_at: isoAgo(30),
          },
          {
            id: 'msg_w2',
            role: 'assistant',
            content:
              'Employees receive **20 days of annual paid time off (PTO)** per calendar year, plus **11 company-observed holidays** and **10 paid sick days**.\n\nRegarding carryover, there is a policy discrepancy between revisions:\n- **Leave Policy (effective January 2026)** caps PTO carryover at **5 unused days** into the next calendar year, requiring VP People approval before December 15 for any amount above 5 days.\n- **Employee Handbook v2.4** still references an older limit of **10 unused PTO days** without executive sign-off.\n\nIn practice, follow the updated **2026 Leave Policy** 5-day carryover cap and submit absences over 3 days at least **10 business days** in advance.',
            citations: [
              { document_id: 'doc_leave', document_title: 'Leave Policy 2026', file_name: 'Leave_Policy_2026.docx', page_number: 1 },
              { document_id: 'doc_handbook', document_title: 'Employee Handbook v2.4', file_name: 'Employee_Handbook_v2.4.pdf', page_number: 1 },
            ],
            created_at: isoAgo(29),
          },
        ],
      },
    ],
    apiKeys: [
      { id: 'key_1', name: 'CI/CD Evaluation Pipeline Key', masked_key: 'ctx_live_acme_••••••••••••••••', scope: 'evaluations:write', created_by: 'Sravya', created_at: isoAgo(2880) },
    ],
    pricing: [
      { id: 'pr_1', provider: 'NVIDIA', model_name: 'nvidia/nemotron-3.5-lightning-30b-a3b', input_cost_per_1k: 0.0005, output_cost_per_1k: 0.0015, currency: 'USD' },
      { id: 'pr_2', provider: 'NVIDIA', model_name: 'nvidia/nemotron-3.5-bolt-e4b', input_cost_per_1k: 0.0002, output_cost_per_1k: 0.0006, currency: 'USD' },
    ],
    notifications: [
      { id: 'not_1', title: 'Approval Required: Financial Disbursement Simulator', message: 'Finance Analyst paused a simulated $18,500 disbursement awaiting Governance review.', severity: 'warning', is_read: false, link_path: '/governance', created_at: isoAgo(19) },
      { id: 'not_2', title: 'Unauthorized Context Access Blocked', message: 'Customer Support was blocked from accessing Finance & Treasury Controls.', severity: 'error', is_read: false, link_path: '/governance', created_at: isoAgo(120) },
    ],
  };
}

function loadDb() {
  try {
    const raw = localStorage.getItem(DB_STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore corrupt storage
  }
  const init = createInitialDb();
  localStorage.setItem(DB_STORAGE_KEY, JSON.stringify(init));
  return init;
}

function saveDb(db: any) {
  localStorage.setItem(DB_STORAGE_KEY, JSON.stringify(db));
}

function scoreChunks(db: any, query: string, opts: { agentId?: string; collectionId?: string; collectionIds?: string[]; documentIds?: string[]; fileType?: string; topK?: number }) {
  const qTokens = query.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length > 1);
  const agent = opts.agentId ? db.agents.find((a: any) => a.id === opts.agentId) : null;

  if (agent && opts.collectionId) {
    const col = db.collections.find((c: any) => c.id === opts.collectionId);
    if (col && col.access_level !== 'public' && !(agent.context_permissions || []).includes(col.id)) {
      db.securityEvents.unshift({
        id: uid('sec'),
        severity: 'high',
        event_type: 'Unauthorized Context Access Attempt',
        agent_name: agent.name,
        resource: `Collection: ${col.name}`,
        description: `Agent '${agent.name}' attempted to retrieve context from restricted collection '${col.name}'.`,
        status: 'blocked',
        created_at: new Date().toISOString(),
      });
      db.auditLogs.unshift({
        id: uid('aud'),
        event: 'Context Access Blocked',
        actor_user: 'Sravya',
        agent_name: agent.name,
        resource: col.name,
        action: 'context:retrieve',
        result: 'blocked',
        created_at: new Date().toISOString(),
      });
      saveDb(db);
      return { results: [], access_denied: true, denied_reason: `Agent '${agent.name}' is not authorized to access collection '${col.name}'.`, blocked_collections: [col.name] };
    }
  }

  const hits: any[] = [];
  for (const doc of db.documents) {
    if (opts.collectionId && doc.collection_id !== opts.collectionId) continue;
    if (opts.collectionIds?.length && !opts.collectionIds.includes(doc.collection_id)) continue;
    if (opts.documentIds?.length && !opts.documentIds.includes(doc.id)) continue;
    if (opts.fileType && doc.file_type !== opts.fileType.toUpperCase()) continue;
    const col = db.collections.find((c: any) => c.id === doc.collection_id);
    if (agent && col && col.access_level !== 'public' && !(agent.context_permissions || []).includes(col.id)) continue;

    for (const ch of doc.chunks || []) {
      const hay = `${doc.title} ${ch.section_title || ''} ${ch.content}`.toLowerCase();
      const matched = qTokens.filter((t) => hay.includes(t)).length;
      const score = qTokens.length ? Math.min(0.98, 0.22 + (matched / qTokens.length) * 0.72) : 0.4;
      if (matched > 0 || opts.documentIds?.includes(doc.id)) {
        hits.push({
          chunk_id: ch.id,
          document_id: doc.id,
          document_title: doc.title,
          file_name: doc.file_name,
          file_type: doc.file_type,
          collection_id: doc.collection_id,
          collection_name: doc.collection_name,
          chunk_index: ch.chunk_index,
          page_number: ch.page_number || 1,
          section_title: ch.section_title || '',
          content: ch.content,
          score: Number(score.toFixed(4)),
          semantic_score: Number(score.toFixed(4)),
          keyword_score: Number((matched / Math.max(qTokens.length, 1)).toFixed(4)),
          last_indexed_at: doc.last_indexed_at,
        });
      }
    }
  }
  hits.sort((a, b) => b.score - a.score);
  return { results: hits.slice(0, opts.topK || 5), access_denied: false, denied_reason: null, blocked_collections: [] };
}

export function synthesizeConversationalAnswer(query: string, chunks: any[]): string {
  const q = query.toLowerCase();
  if (!chunks.length) {
    return "I couldn't find this information in the available documents.";
  }
  if (q.includes('carryover') || (q.includes('leave') && q.includes('conflict'))) {
    return (
      "There is a discrepancy between two HR documents regarding PTO carryover and advance notice:\n\n" +
      "| Policy Area | Employee Handbook v2.4 | Leave Policy (2026) |\n" +
      "|---|---|---|\n" +
      "| **PTO Carryover Cap** | Up to **10 unused days** without sign-off | Maximum **5 unused days** (VP People approval required above 5 before Dec 15) |\n" +
      "| **Advance Notice (>3 days)** | **5 business days** | **10 business days** |\n\n" +
      "According to the company's **Leave Policy (effective January 2026)**, employees receive **20 days of annual PTO**, **11 holidays**, and **10 paid sick days**, and should follow the stricter **5-day carryover** and **10-day notice** rules."
    );
  }
  const uniqueDocs: string[] = [];
  const bullets: string[] = [];
  for (const ch of chunks.slice(0, 3)) {
    if (!uniqueDocs.includes(ch.document_title)) uniqueDocs.push(ch.document_title);
    bullets.push(`- ${ch.content}`);
  }
  return `Based on **${uniqueDocs.join('** and **')}**:\n\n${bullets.join('\n')}`;
}

export async function staticApiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const db = loadDb();
  const method = (options.method || 'GET').toUpperCase();
  const [cleanPath, queryStr] = path.split('?');
  const params = new URLSearchParams(queryStr || '');
  let body: any = {};
  if (typeof options.body === 'string') {
    try {
      body = JSON.parse(options.body);
    } catch {
      body = {};
    }
  }

  // Auth & Orgs
  if (cleanPath === '/auth/login' && method === 'POST') {
    const email = (body.email || '').trim().toLowerCase();
    const user = db.users.find((u: any) => u.email === email && u.password === body.password);
    if (!user) throw new Error('Invalid email or password');
    const orgs = db.organizations.filter((o: any) => user.orgIds.includes(o.id));
    return {
      access_token: `static_at_${user.id}`,
      refresh_token: `static_rt_${user.id}`,
      expires_in: 1800,
      user: { id: user.id, email: user.email, full_name: user.full_name, avatar_initials: user.avatar_initials, organizations: orgs },
    } as T;
  }

  if (cleanPath === '/auth/register' && method === 'POST') {
    const email = (body.email || '').trim().toLowerCase();
    if (db.users.some((u: any) => u.email === email)) throw new Error('Email is already registered');
    const orgId = uid('org');
    const userId = uid('usr');
    const orgName = (body.organization_name || `${body.full_name}'s Workspace`).trim();
    const newOrg = { id: orgId, name: orgName, slug: orgName.toLowerCase().replace(/[^a-z0-9]+/g, '-'), plan: 'enterprise', environment: 'production', role_name: 'Organization Owner', created_at: new Date().toISOString() };
    const newUser = { id: userId, email, password: body.password, full_name: body.full_name.trim(), avatar_initials: body.full_name.trim().slice(0, 2).toUpperCase(), orgIds: [orgId] };
    db.organizations.push(newOrg);
    db.users.push(newUser);
    saveDb(db);
    return {
      access_token: `static_at_${userId}`,
      refresh_token: `static_rt_${userId}`,
      expires_in: 1800,
      user: { id: userId, email, full_name: newUser.full_name, avatar_initials: newUser.avatar_initials, organizations: [newOrg] },
    } as T;
  }

  if (cleanPath === '/auth/refresh' && method === 'POST') {
    const u = db.users[0];
    const orgs = db.organizations.filter((o: any) => u.orgIds.includes(o.id));
    return { access_token: `static_at_${u.id}`, refresh_token: `static_rt_${u.id}`, user: { ...u, organizations: orgs } } as T;
  }

  if (cleanPath === '/auth/logout') return { status: 'logged_out' } as T;

  if (cleanPath === '/auth/me') {
    const token = localStorage.getItem('contextos_token') || '';
    const userId = token.replace('static_at_', '');
    const u = db.users.find((x: any) => x.id === userId) || db.users[0];
    const orgs = db.organizations.filter((o: any) => u.orgIds.includes(o.id));
    return { id: u.id, email: u.email, full_name: u.full_name, avatar_initials: u.avatar_initials, organizations: orgs } as T;
  }

  if (cleanPath === '/organizations' && method === 'POST') {
    const newOrg = { id: uid('org'), name: body.name, slug: body.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), plan: 'enterprise', environment: 'production', role_name: 'Organization Owner', created_at: new Date().toISOString() };
    db.organizations.push(newOrg);
    db.users[0].orgIds.push(newOrg.id);
    saveDb(db);
    return newOrg as T;
  }

  // Analytics
  if (cleanPath === '/analytics/overview') {
    const completed = db.traces.filter((t: any) => t.status === 'completed').length;
    const total = db.traces.length;
    const totalTokens = db.traces.reduce((s: number, t: any) => s + t.total_tokens, 0);
    const totalSpend = Number(db.traces.reduce((s: number, t: any) => s + t.estimated_cost, 0).toFixed(4));
    const avgLatency = total ? Math.round(db.traces.reduce((s: number, t: any) => s + t.duration_ms, 0) / total) : 0;
    const byDate: Record<string, any> = {};
    db.traces.forEach((t: any) => {
      const d = new Date(t.created_at).toLocaleDateString('en-US', { month: 'short', day: '2-digit' });
      byDate[d] ||= { date: d, successful: 0, failed: 0, input_tokens: 0, output_tokens: 0, cost: 0 };
      if (t.status === 'completed') byDate[d].successful += 1;
      else byDate[d].failed += 1;
      byDate[d].input_tokens += t.input_tokens;
      byDate[d].output_tokens += t.output_tokens;
      byDate[d].cost = Number((byDate[d].cost + t.estimated_cost).toFixed(4));
    });
    return {
      kpis: {
        total_agents: db.agents.length,
        active_agents: db.agents.filter((a: any) => a.status === 'active').length,
        total_executions: total,
        successful_executions: completed,
        failed_executions: total - completed,
        success_rate: total ? Number(((completed / total) * 100).toFixed(1)) : 100,
        avg_latency_ms: avgLatency,
        ai_spending: totalSpend,
        total_tokens: totalTokens,
        document_count: db.documents.length,
      },
      workflow_stats: {
        total_workflows: db.workflows.length,
        workflow_executions: db.traces.filter((t: any) => t.workflow_id).length,
        workflow_success_rate: 100,
      },
      activity_series: Object.values(byDate).reverse(),
      agent_performance: db.agents.map((a: any) => {
        const ae = db.traces.filter((t: any) => t.agent_id === a.id);
        return { agent_id: a.id, name: a.name, executions: ae.length, success_rate: 96, cost: Number(ae.reduce((s: number, t: any) => s + t.estimated_cost, 0).toFixed(4)), status: a.status, model_name: a.model_name, last_execution_at: a.last_execution_at };
      }),
      model_distribution: [
        { model: 'nvidia/nemotron-3.5-lightning-30b-a3b', cost: Number((totalSpend * 0.78).toFixed(4)) },
        { model: 'nvidia/nemotron-3.5-bolt-e4b', cost: Number((totalSpend * 0.22).toFixed(4)) },
      ],
      recent_executions: db.traces.slice(0, 8),
    } as T;
  }

  if (cleanPath === '/analytics/costs') {
    const totalSpend = Number(db.traces.reduce((s: number, t: any) => s + t.estimated_cost, 0).toFixed(4));
    const totalTokens = db.traces.reduce((s: number, t: any) => s + t.total_tokens, 0);
    return {
      disclaimer: 'Static preview analytics computed from browser-persisted execution traces.',
      kpis: { total_spend: totalSpend, total_tokens: totalTokens, avg_cost_per_execution: Number((totalSpend / Math.max(db.traces.length, 1)).toFixed(5)), avg_latency_ms: 940 },
      daily_trends: db.traces.slice(0, 8).map((t: any) => ({ date: new Date(t.created_at).toLocaleDateString('en-US', { month: 'short', day: '2-digit' }), cost: t.estimated_cost, input_tokens: t.input_tokens, output_tokens: t.output_tokens, executions: 1 })).reverse(),
      by_model: [{ model: 'nvidia/nemotron-3.5-lightning-30b-a3b', provider: 'NVIDIA', cost: totalSpend, tokens: totalTokens, calls: db.traces.length }],
      by_agent: db.agents.map((a: any) => ({ agent: a.name, cost: Number(db.traces.filter((t: any) => t.agent_id === a.id).reduce((s: number, t: any) => s + t.estimated_cost, 0).toFixed(4)), tokens: 1200, calls: 3 })),
      by_workflow: db.workflows.map((w: any) => ({ workflow: w.name, cost: 0.0024, tokens: 1950, calls: 2 })),
    } as T;
  }

  // Agents
  if (cleanPath === '/agents' && method === 'GET') {
    return db.agents.map((a: any) => ({
      ...a,
      execution_count: db.traces.filter((t: any) => t.agent_id === a.id).length,
      success_rate: 96.5,
      tools: db.tools.filter((t: any) => (a.tool_ids || []).includes(t.id)),
    })) as T;
  }
  if (cleanPath === '/agents' && method === 'POST') {
    const ag = { id: uid('ag'), ...body, version: 'v1.0.0', status: 'active', last_execution_at: null };
    db.agents.push(ag);
    saveDb(db);
    return { ...ag, execution_count: 0, success_rate: 100, tools: [] } as T;
  }
  if (cleanPath.startsWith('/agents/') && cleanPath.endsWith('/execute') && method === 'POST') {
    const agId = cleanPath.split('/')[2];
    const ag = db.agents.find((a: any) => a.id === agId);
    const rag = scoreChunks(db, body.prompt || '', { agentId: agId, topK: 4 });
    const answer = synthesizeConversationalAnswer(body.prompt || '', rag.results);
    const exId = uid('tr');
    const tr = {
      id: exId,
      agent_id: agId,
      agent_name: ag?.name || 'Agent',
      workflow_name: 'Direct Agent Run',
      triggered_by: 'Sravya',
      environment: 'production',
      input_prompt: body.prompt,
      final_output: answer,
      status: 'completed',
      model_name: ag?.model_name,
      inference_mode: 'demo',
      input_tokens: 420,
      output_tokens: 210,
      total_tokens: 630,
      estimated_cost: 0.00053,
      duration_ms: 480,
      otel_trace_id: uid('otel'),
      created_at: new Date().toISOString(),
      steps: [{ id: uid('st'), step_order: 1, step_type: 'output', title: 'Completed in Static Preview', agent_name: ag?.name, status: 'completed', input_payload: { prompt: body.prompt }, output_payload: { citations: rag.results.length }, tokens_used: 630, latency_ms: 480, otel_span_id: 'span01' }],
    };
    db.traces.unshift(tr);
    saveDb(db);
    return { execution_id: exId, agent_id: agId, agent_name: ag?.name, status: 'completed', inference_mode: 'demo', final_output: answer, total_tokens: 630, estimated_cost: 0.00053, duration_ms: 480 } as T;
  }
  if (cleanPath.startsWith('/agents/') && method === 'GET') {
    const agId = cleanPath.split('/')[2];
    const a = db.agents.find((x: any) => x.id === agId);
    if (!a) throw new Error('Agent not found');
    return {
      ...a,
      execution_count: db.traces.filter((t: any) => t.agent_id === a.id).length,
      success_rate: 96.5,
      tools: db.tools.filter((t: any) => (a.tool_ids || []).includes(t.id)),
      versions: [{ id: uid('ver'), version: a.version, changelog: 'Active baseline configuration', config_snapshot: a, created_by: 'Sravya', created_at: isoAgo(1440) }],
      executions: db.traces.filter((t: any) => t.agent_id === a.id),
    } as T;
  }
  if (cleanPath.startsWith('/agents/') && method === 'PUT') {
    const agId = cleanPath.split('/')[2];
    const a = db.agents.find((x: any) => x.id === agId);
    Object.assign(a, body);
    saveDb(db);
    return a as T;
  }
  if (cleanPath.startsWith('/agents/') && method === 'DELETE') {
    const agId = cleanPath.split('/')[2];
    db.agents = db.agents.filter((x: any) => x.id !== agId);
    saveDb(db);
    return { status: 'archived' } as T;
  }

  // Context Hub
  if (cleanPath === '/context/stats') {
    const chunkCount = db.documents.reduce((s: number, d: any) => s + (d.chunks?.length || d.chunk_count || 0), 0);
    return { total_documents: db.documents.length, total_collections: db.collections.length, indexed_chunks: chunkCount, total_entities: db.entities.length } as T;
  }
  if (cleanPath === '/context/documents' && method === 'GET') return db.documents as T;
  if (cleanPath === '/context/collections' && method === 'GET') {
    return db.collections.map((c: any) => ({ ...c, document_count: db.documents.filter((d: any) => d.collection_id === c.id).length })) as T;
  }
  if (cleanPath === '/context/collections' && method === 'POST') {
    const col = { id: uid('col'), ...body, allowed_agent_ids: [], document_count: 0 };
    db.collections.push(col);
    saveDb(db);
    return col as T;
  }
  if (cleanPath === '/context/text' && method === 'POST') {
    const doc = {
      id: uid('doc'),
      title: body.title,
      file_name: `${body.title.toLowerCase().replace(/\s+/g, '_')}.md`,
      file_type: 'MD',
      file_size: (body.content || '').length,
      collection_id: body.collection_id || db.collections[0]?.id,
      collection_name: 'General',
      version: '1.0',
      status: 'indexed',
      chunk_count: 1,
      last_indexed_at: new Date().toISOString(),
      chunks: [{ id: uid('ch'), chunk_index: 0, page_number: 1, section_title: 'Content', content: body.content }],
    };
    db.documents.unshift(doc);
    saveDb(db);
    return doc as T;
  }
  if (cleanPath === '/context/upload' && method === 'POST') {
    const form = options.body as FormData;
    const file = form.get('file') as File | null;
    const text = file ? await file.text() : 'Uploaded document content';
    const doc = {
      id: uid('doc'),
      title: (file?.name || 'Document').replace(/\.[^.]+$/, ''),
      file_name: file?.name || 'document.txt',
      file_type: (file?.name.split('.').pop() || 'TXT').toUpperCase(),
      file_size: file?.size || text.length,
      collection_id: String(form.get('collection_id') || db.collections[0]?.id),
      collection_name: 'General',
      version: '1.0',
      status: 'indexed',
      chunk_count: 1,
      last_indexed_at: new Date().toISOString(),
      chunks: [{ id: uid('ch'), chunk_index: 0, page_number: 1, section_title: 'Page 1', content: text.slice(0, 1200) }],
    };
    db.documents.unshift(doc);
    saveDb(db);
    return doc as T;
  }
  if (cleanPath.match(/^\/context\/documents\/[^/]+\/versions$/)) {
    const docId = cleanPath.split('/')[3];
    const d = db.documents.find((x: any) => x.id === docId);
    return [{ id: uid('dv'), version: d?.version || '1.0', chunk_count: d?.chunk_count || 1, created_by: 'Sravya', created_at: d?.last_indexed_at }] as T;
  }
  if (cleanPath.match(/^\/context\/documents\/[^/]+\/chunks$/)) {
    const docId = cleanPath.split('/')[3];
    const d = db.documents.find((x: any) => x.id === docId);
    return (d?.chunks || []) as T;
  }
  if (cleanPath.match(/^\/context\/documents\/[^/]+\/reindex$/) && method === 'POST') {
    const docId = cleanPath.split('/')[3];
    const d = db.documents.find((x: any) => x.id === docId);
    if (d) d.version = '1.1';
    saveDb(db);
    return { id: docId, version: d?.version || '1.1', chunk_count: d?.chunk_count || 1 } as T;
  }
  if (cleanPath.startsWith('/context/documents/') && method === 'DELETE') {
    const docId = cleanPath.split('/')[3];
    db.documents = db.documents.filter((x: any) => x.id !== docId);
    saveDb(db);
    return { status: 'deleted' } as T;
  }
  if (cleanPath === '/context/search' && method === 'POST') {
    return scoreChunks(db, body.query || '', { agentId: body.agent_id, collectionId: body.collection_id, fileType: body.file_type, topK: body.top_k }) as T;
  }
  if (cleanPath === '/context/glossary' && method === 'GET') return db.glossary as T;
  if (cleanPath === '/context/glossary' && method === 'POST') {
    const t = { id: uid('gl'), ...body, owner: 'Sravya', related_entities: [] };
    db.glossary.push(t);
    saveDb(db);
    return t as T;
  }
  if (cleanPath === '/context/entities') return { entities: db.entities, relationships: db.relationships } as T;

  // Workflows
  if (cleanPath === '/workflows' && method === 'GET') return db.workflows as T;
  if (cleanPath === '/workflows' && method === 'POST') {
    const wf = { id: uid('wf'), ...body, version: 'v1.0.0', status: 'active' };
    db.workflows.push(wf);
    saveDb(db);
    return wf as T;
  }
  if (cleanPath.match(/^\/workflows\/[^/]+\/duplicate$/) && method === 'POST') {
    const wfId = cleanPath.split('/')[2];
    const src = db.workflows.find((w: any) => w.id === wfId);
    const copy = { ...src, id: uid('wf'), name: `${src.name} (Copy)`, version: 'v1.0.0' };
    db.workflows.push(copy);
    saveDb(db);
    return copy as T;
  }
  if (cleanPath.match(/^\/workflows\/[^/]+\/execute$/) && method === 'POST') {
    const wfId = cleanPath.split('/')[2];
    const wf = db.workflows.find((w: any) => w.id === wfId);
    const rag = scoreChunks(db, body.prompt || '', { topK: 4 });
    const answer = synthesizeConversationalAnswer(body.prompt || '', rag.results);
    const exId = uid('tr');
    const steps = (wf?.nodes || []).map((n: any, i: number) => ({
      id: uid('st'),
      step_order: i + 1,
      step_type: n.node_type,
      title: `${n.label} completed`,
      agent_name: n.label,
      status: 'completed',
      latency_ms: 45 + i * 35,
      tokens_used: n.node_type === 'agent' ? 320 : 0,
      output_payload: { node: n.label },
    }));
    const tr = {
      id: exId,
      workflow_id: wfId,
      workflow_name: wf?.name || 'Workflow',
      agent_name: 'LangGraph Orchestrator',
      triggered_by: 'Sravya',
      environment: 'production',
      input_prompt: body.prompt,
      final_output: answer,
      status: 'completed',
      model_name: 'nvidia/nemotron-3.5-lightning-30b-a3b',
      inference_mode: 'demo',
      input_tokens: 610,
      output_tokens: 310,
      total_tokens: 920,
      estimated_cost: 0.00077,
      duration_ms: 680,
      otel_trace_id: uid('otel'),
      created_at: new Date().toISOString(),
      steps,
    };
    db.traces.unshift(tr);
    saveDb(db);
    return { execution_id: exId, workflow_id: wfId, workflow_name: wf?.name, status: 'completed', final_output: answer, total_tokens: 920, estimated_cost: 0.00077, duration_ms: 680, steps } as T;
  }
  if (cleanPath.match(/^\/workflows\/[^/]+\/executions$/)) {
    const wfId = cleanPath.split('/')[2];
    return db.traces.filter((t: any) => t.workflow_id === wfId) as T;
  }
  if (cleanPath.startsWith('/workflows/') && method === 'PUT') {
    const wfId = cleanPath.split('/')[2];
    const wf = db.workflows.find((w: any) => w.id === wfId);
    if (wf) Object.assign(wf, body);
    saveDb(db);
    return wf as T;
  }
  if (cleanPath.startsWith('/workflows/') && method === 'DELETE') {
    const wfId = cleanPath.split('/')[2];
    db.workflows = db.workflows.filter((w: any) => w.id !== wfId);
    saveDb(db);
    return { status: 'deleted' } as T;
  }

  // Tools
  if (cleanPath === '/tools' && method === 'GET') return db.tools as T;
  if (cleanPath === '/tools' && method === 'POST') {
    const t = { id: uid('tl'), slug: body.name.toLowerCase().replace(/\s+/g, '-'), ...body, status: 'connected', assigned_agents_count: 0 };
    db.tools.push(t);
    saveDb(db);
    return t as T;
  }
  if (cleanPath.match(/^\/tools\/[^/]+\/discover-mcp$/)) {
    return { discovered_capabilities: [{ name: 'context.read', description: 'Read authorized context chunks' }, { name: 'policy.verify', description: 'Verify policy compliance' }] } as T;
  }
  if (cleanPath.match(/^\/tools\/[^/]+\/logs$/)) {
    const tid = cleanPath.split('/')[2];
    return (db.toolLogs[tid] || []) as T;
  }
  if (cleanPath.match(/^\/tools\/[^/]+\/execute$/) && method === 'POST') {
    const tid = cleanPath.split('/')[2];
    const tool = db.tools.find((t: any) => t.id === tid);
    const out = tool?.slug === 'calculator'
      ? { result: 96, expression: body.input_data?.expression }
      : { tool: tool?.name, executed_in: 'static_preview', echo: body.input_data };
    const res = { status: tool?.requires_approval ? 'pending_approval' : 'success', tool_name: tool?.name, output: out, duration_ms: 24 };
    db.toolLogs[tid] ||= [];
    db.toolLogs[tid].unshift({ id: uid('tlx'), agent_name: 'Operator', status: res.status, duration_ms: 24, created_at: new Date().toISOString() });
    saveDb(db);
    return res as T;
  }

  // Traces
  if (cleanPath === '/traces') {
    return {
      metrics: { total_traces: db.traces.length, successful_executions: db.traces.filter((t: any) => t.status === 'completed').length, failed_executions: db.traces.filter((t: any) => t.status === 'failed').length, avg_latency_ms: 940 },
      traces: db.traces,
    } as T;
  }
  if (cleanPath.startsWith('/traces/')) {
    const tid = cleanPath.split('/')[2];
    return db.traces.find((t: any) => t.id === tid) as T;
  }

  // Evaluations
  if (cleanPath === '/evaluations/datasets') return db.evalDatasets.map((d: any) => ({ ...d, case_count: d.cases.length })) as T;
  if (cleanPath === '/evaluations' && method === 'GET') {
    return {
      kpis: { total_evaluations: db.evalRuns.length, avg_quality_score: 89.4, pass_rate: 75.0, failed_test_cases: 1 },
      runs: db.evalRuns,
    } as T;
  }
  if (cleanPath === '/evaluations/run' && method === 'POST') {
    const ag = db.agents.find((a: any) => a.id === body.agent_id) || db.agents[0];
    const run = {
      id: uid('run'),
      dataset_id: body.dataset_id,
      dataset_name: db.evalDatasets[0].name,
      agent_id: ag.id,
      agent_name: ag.name,
      agent_version: ag.version,
      evaluation_method: body.evaluation_method,
      overall_score: 95.1,
      accuracy_score: 94.0,
      faithfulness_score: 96.5,
      context_relevance_score: 95.0,
      retrieval_precision_score: 96.0,
      task_completion_score: 95.0,
      tool_accuracy_score: 94.0,
      pass_rate: 100,
      passed_cases: 2,
      total_cases: 2,
      avg_latency_ms: 780,
      status: 'completed',
      created_at: new Date().toISOString(),
      results: [],
    };
    db.evalRuns.unshift(run);
    saveDb(db);
    return { id: run.id, overall_score: run.overall_score, pass_rate: run.pass_rate } as T;
  }
  if (cleanPath.startsWith('/evaluations/')) {
    const rid = cleanPath.split('/')[2];
    return db.evalRuns.find((r: any) => r.id === rid) as T;
  }

  // Governance & Settings & Notifications
  if (cleanPath === '/governance/summary') {
    return {
      active_policies: db.policies.filter((p: any) => p.is_enabled).length,
      pending_approvals: db.approvals.filter((a: any) => a.status === 'pending').length,
      blocked_actions: db.auditLogs.filter((l: any) => l.result === 'blocked').length,
      security_events: db.securityEvents.length,
    } as T;
  }
  if (cleanPath === '/governance/approvals') return db.approvals as T;
  if (cleanPath.match(/^\/governance\/approvals\/[^/]+\/(approve|reject)$/) && method === 'POST') {
    const [, , , appId, action] = cleanPath.split('/');
    const req = db.approvals.find((a: any) => a.id === appId);
    if (req) {
      req.status = action === 'approve' ? 'approved' : 'rejected';
      req.reviewer_name = 'Sravya';
      req.reviewer_note = body.note || '';
    }
    saveDb(db);
    return { id: appId, status: req?.status } as T;
  }
  if (cleanPath === '/governance/policies' && method === 'GET') return db.policies as T;
  if (cleanPath === '/governance/policies' && method === 'POST') {
    const p = { id: uid('pol'), ...body, is_enabled: true };
    db.policies.push(p);
    saveDb(db);
    return p as T;
  }
  if (cleanPath.match(/^\/governance\/policies\/[^/]+\/toggle$/)) {
    const pid = cleanPath.split('/')[3];
    const p = db.policies.find((x: any) => x.id === pid);
    if (p) p.is_enabled = !p.is_enabled;
    saveDb(db);
    return p as T;
  }
  if (cleanPath === '/governance/audit-logs') return db.auditLogs as T;
  if (cleanPath === '/governance/security-events') return db.securityEvents as T;

  if (cleanPath === '/settings/summary') {
    return {
      organization: db.organizations[0],
      team_members: [{ id: 'tm_1', full_name: 'Sravya', email: 'sravya@acmetech.io', role_name: 'Organization Owner', status: 'active' }],
      roles: [
        { name: 'Organization Owner', permissions: ['*'] },
        { name: 'Administrator', permissions: ['agents:read', 'agents:write', 'context:read', 'context:write', 'governance:approve'] },
        { name: 'Developer', permissions: ['agents:read', 'agents:write', 'workflows:write', 'assistant:use'] },
      ],
      api_keys: db.apiKeys,
      providers: [{ name: 'NVIDIA AI Endpoints (NIM)', base_url: 'https://integrate.api.nvidia.com/v1', default_model: 'nvidia/nemotron-3.5-lightning-30b-a3b', configured: false, mode: 'Static GitHub Pages Preview' }],
      model_pricing: db.pricing,
    } as T;
  }
  if (cleanPath === '/settings/api-keys' && method === 'POST') {
    const secret = `ctx_live_${Math.random().toString(36).slice(2, 16)}`;
    db.apiKeys.unshift({ id: uid('key'), name: body.name, masked_key: `${secret.slice(0, 12)}••••••••••••••••`, scope: body.scope, created_at: new Date().toISOString() });
    saveDb(db);
    return { secret_once: secret } as T;
  }
  if (cleanPath.startsWith('/settings/api-keys/') && method === 'DELETE') {
    const kid = cleanPath.split('/')[3];
    db.apiKeys = db.apiKeys.filter((k: any) => k.id !== kid);
    saveDb(db);
    return { status: 'revoked' } as T;
  }
  if (cleanPath === '/settings/pricing') return { status: 'updated' } as T;

  if (cleanPath === '/notifications' && method === 'GET') return db.notifications as T;
  if (cleanPath === '/notifications/read-all') {
    db.notifications.forEach((n: any) => (n.is_read = true));
    saveDb(db);
    return { status: 'ok' } as T;
  }

  // AI Assistant
  if (cleanPath === '/assistant/conversations' && method === 'GET') return db.conversations as T;
  if (cleanPath === '/assistant/conversations' && method === 'POST') {
    const c = { id: uid('conv'), title: body.title || 'New Conversation', model_name: 'nvidia/nemotron-3.5-lightning-30b-a3b', temperature: 0.2, max_tokens: 2048, collection_ids: [], attached_document_ids: [], top_k: 5, score_threshold: 0.12, messages: [], created_at: new Date().toISOString(), updated_at: new Date().toISOString() };
    db.conversations.unshift(c);
    saveDb(db);
    return c as T;
  }
  if (cleanPath.match(/^\/assistant\/conversations\/[^/]+$/) && method === 'GET') {
    const cid = cleanPath.split('/')[3];
    return db.conversations.find((c: any) => c.id === cid) as T;
  }
  if (cleanPath.match(/^\/assistant\/conversations\/[^/]+$/) && method === 'PATCH') {
    const cid = cleanPath.split('/')[3];
    const c = db.conversations.find((x: any) => x.id === cid);
    if (c) Object.assign(c, body);
    saveDb(db);
    return c as T;
  }
  if (cleanPath.match(/^\/assistant\/conversations\/[^/]+$/) && method === 'DELETE') {
    const cid = cleanPath.split('/')[3];
    db.conversations = db.conversations.filter((x: any) => x.id !== cid);
    saveDb(db);
    return { status: 'deleted' } as T;
  }
  if (cleanPath.match(/^\/assistant\/conversations\/[^/]+\/attach$/) && method === 'POST') {
    const cid = cleanPath.split('/')[3];
    const form = options.body as FormData;
    const file = form.get('file') as File | null;
    const text = file ? await file.text() : 'Attachment';
    const docId = uid('doc');
    db.documents.unshift({
      id: docId,
      title: (file?.name || 'Attachment').replace(/\.[^.]+$/, ''),
      file_name: file?.name || 'attachment.txt',
      file_type: 'TXT',
      file_size: text.length,
      collection_id: 'col_sup_01',
      collection_name: 'Support & Product Knowledge',
      version: '1.0',
      status: 'indexed',
      chunk_count: 1,
      last_indexed_at: new Date().toISOString(),
      chunks: [{ id: uid('ch'), chunk_index: 0, page_number: 1, section_title: 'Attachment', content: text.slice(0, 1200) }],
    });
    const c = db.conversations.find((x: any) => x.id === cid);
    if (c) {
      c.attached_document_ids = [...(c.attached_document_ids || []), docId];
    }
    saveDb(db);
    return { document_id: docId, title: file?.name || 'Attachment', chunk_count: 1 } as T;
  }

  return {} as T;
}

export async function staticStreamAssistantMessage(
  convId: string,
  content: string,
  regenerate: boolean,
  onToken: (tok: string) => void
) {
  const db = loadDb();
  const conv = db.conversations.find((c: any) => c.id === convId);
  if (!conv) throw new Error('Conversation not found');

  let activePrompt = content;
  if (regenerate) {
    if (conv.messages.length && conv.messages[conv.messages.length - 1].role === 'assistant') {
      conv.messages.pop();
    }
    const lastUser = [...conv.messages].reverse().find((m: any) => m.role === 'user');
    if (lastUser) activePrompt = lastUser.content;
  } else {
    conv.messages.push({ id: uid('msg'), role: 'user', content, citations: [], created_at: new Date().toISOString() });
    if (conv.title === 'New Conversation') conv.title = content.slice(0, 56);
  }

  const rag = scoreChunks(db, activePrompt, {
    collectionIds: conv.collection_ids,
    documentIds: conv.attached_document_ids,
    topK: conv.top_k || 5,
  });
  const answer = synthesizeConversationalAnswer(activePrompt, rag.results);
  const words = answer.split(' ');
  for (let i = 0; i < words.length; i += 3) {
    onToken(words.slice(i, i + 3).join(' ') + (i + 3 < words.length ? ' ' : ''));
    await new Promise((r) => setTimeout(r, 15));
  }

  const seen = new Set();
  const citations = rag.results
    .filter((c) => {
      const k = `${c.document_id}:${c.page_number}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .map((c) => ({ document_id: c.document_id, document_title: c.document_title, file_name: c.file_name, page_number: c.page_number }));

  conv.messages.push({ id: uid('msg'), role: 'assistant', content: answer, citations, created_at: new Date().toISOString() });
  conv.updated_at = new Date().toISOString();
  saveDb(db);
}
