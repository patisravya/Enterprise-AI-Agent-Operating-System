import uuid
from datetime import datetime, timezone
from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    JSON,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import relationship
from app.database import Base


def gen_uuid() -> str:
    return str(uuid.uuid4())


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Organization(Base):
    __tablename__ = "organizations"

    id = Column(String, primary_key=True, default=gen_uuid)
    name = Column(String(160), nullable=False)
    slug = Column(String(160), nullable=False, unique=True, index=True)
    plan = Column(String(50), default="enterprise")
    environment = Column(String(32), default="production")
    settings_json = Column(JSON, default=dict)
    created_at = Column(DateTime(timezone=True), default=utcnow)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)

    members = relationship("OrganizationMember", back_populates="organization", cascade="all, delete-orphan")


class User(Base):
    __tablename__ = "users"

    id = Column(String, primary_key=True, default=gen_uuid)
    email = Column(String(255), nullable=False, unique=True, index=True)
    full_name = Column(String(160), nullable=False)
    password_hash = Column(String(255), nullable=False)
    avatar_initials = Column(String(8), default="U")
    is_active = Column(Boolean, default=True)
    created_at = Column(DateTime(timezone=True), default=utcnow)

    memberships = relationship("OrganizationMember", back_populates="user", cascade="all, delete-orphan")
    refresh_tokens = relationship("RefreshToken", back_populates="user", cascade="all, delete-orphan")


class RefreshToken(Base):
    __tablename__ = "refresh_tokens"

    id = Column(String, primary_key=True, default=gen_uuid)
    user_id = Column(String, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    token_hash = Column(String(128), nullable=False, unique=True, index=True)
    family_id = Column(String(64), nullable=False, index=True)
    expires_at = Column(DateTime(timezone=True), nullable=False)
    revoked_at = Column(DateTime(timezone=True), nullable=True)
    replaced_by_id = Column(String, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow)

    user = relationship("User", back_populates="refresh_tokens")


class Role(Base):
    __tablename__ = "roles"

    id = Column(String, primary_key=True, default=gen_uuid)
    name = Column(String(80), nullable=False, unique=True)
    description = Column(Text, default="")
    is_system = Column(Boolean, default=True)
    permissions_json = Column(JSON, default=list)


class Permission(Base):
    __tablename__ = "permissions"

    id = Column(String, primary_key=True, default=gen_uuid)
    code = Column(String(120), nullable=False, unique=True, index=True)
    resource = Column(String(80), nullable=False)
    action = Column(String(80), nullable=False)
    description = Column(Text, default="")


class OrganizationMember(Base):
    __tablename__ = "organization_members"
    __table_args__ = (UniqueConstraint("organization_id", "user_id", name="uq_org_user"),)

    id = Column(String, primary_key=True, default=gen_uuid)
    organization_id = Column(String, ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(String, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    role_name = Column(String(80), nullable=False, default="Organization Owner")
    status = Column(String(32), default="active")
    joined_at = Column(DateTime(timezone=True), default=utcnow)

    organization = relationship("Organization", back_populates="members")
    user = relationship("User", back_populates="memberships")


class Agent(Base):
    __tablename__ = "agents"

    id = Column(String, primary_key=True, default=gen_uuid)
    organization_id = Column(String, ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(160), nullable=False)
    slug = Column(String(160), nullable=False, index=True)
    description = Column(Text, default="")
    objective = Column(Text, default="")
    agent_type = Column(String(80), default="General")
    version = Column(String(32), default="v1.0.0")
    model_provider = Column(String(80), default="NVIDIA")
    model_name = Column(String(160), default="nvidia/nemotron-3.5-lightning-30b-a3b")
    system_prompt = Column(Text, default="")
    temperature = Column(Float, default=0.2)
    max_tokens = Column(Integer, default=2048)
    max_execution_seconds = Column(Integer, default=60)
    capabilities = Column(JSON, default=list)
    context_permissions = Column(JSON, default=list)  # list of collection IDs or "*"
    status = Column(String(32), default="active", index=True)  # active, inactive, degraded, archived
    environment = Column(String(32), default="production")
    last_execution_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)

    versions = relationship("AgentVersion", back_populates="agent", cascade="all, delete-orphan")
    agent_tools = relationship("AgentTool", back_populates="agent", cascade="all, delete-orphan")


class AgentVersion(Base):
    __tablename__ = "agent_versions"

    id = Column(String, primary_key=True, default=gen_uuid)
    agent_id = Column(String, ForeignKey("agents.id", ondelete="CASCADE"), nullable=False, index=True)
    organization_id = Column(String, ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False, index=True)
    version = Column(String(32), nullable=False)
    changelog = Column(Text, default="")
    config_snapshot = Column(JSON, nullable=False)
    created_by = Column(String(160), default="System")
    created_at = Column(DateTime(timezone=True), default=utcnow)

    agent = relationship("Agent", back_populates="versions")


class ToolRegistry(Base):
    __tablename__ = "tool_registry"

    id = Column(String, primary_key=True, default=gen_uuid)
    organization_id = Column(String, ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(160), nullable=False)
    slug = Column(String(160), nullable=False, index=True)
    category = Column(String(80), default="Connector")
    description = Column(Text, default="")
    protocol = Column(String(40), default="internal")  # internal, rest, mcp
    endpoint_url = Column(String(500), default="")
    input_schema = Column(JSON, default=dict)
    output_schema = Column(JSON, default=dict)
    auth_config = Column(JSON, default=dict)  # masked secrets
    required_permission = Column(String(120), default="tools:execute")
    requires_approval = Column(Boolean, default=False)
    timeout_seconds = Column(Integer, default=30)
    status = Column(String(32), default="connected")  # connected, degraded, disconnected
    last_executed_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow)


class AgentTool(Base):
    __tablename__ = "agent_tools"
    __table_args__ = (UniqueConstraint("agent_id", "tool_id", name="uq_agent_tool"),)

    id = Column(String, primary_key=True, default=gen_uuid)
    agent_id = Column(String, ForeignKey("agents.id", ondelete="CASCADE"), nullable=False, index=True)
    tool_id = Column(String, ForeignKey("tool_registry.id", ondelete="CASCADE"), nullable=False, index=True)
    organization_id = Column(String, ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False, index=True)
    permission_scope = Column(String(64), default="execute")
    created_at = Column(DateTime(timezone=True), default=utcnow)

    agent = relationship("Agent", back_populates="agent_tools")


class ContextCollection(Base):
    __tablename__ = "context_collections"

    id = Column(String, primary_key=True, default=gen_uuid)
    organization_id = Column(String, ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(160), nullable=False)
    description = Column(Text, default="")
    access_level = Column(String(64), default="restricted")  # public, internal, restricted, confidential
    allowed_agent_ids = Column(JSON, default=list)
    tags = Column(JSON, default=list)
    created_at = Column(DateTime(timezone=True), default=utcnow)


class Document(Base):
    __tablename__ = "documents"

    id = Column(String, primary_key=True, default=gen_uuid)
    organization_id = Column(String, ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False, index=True)
    collection_id = Column(String, ForeignKey("context_collections.id", ondelete="SET NULL"), nullable=True, index=True)
    title = Column(String(255), nullable=False)
    file_name = Column(String(255), nullable=False)
    file_type = Column(String(32), nullable=False)
    file_size = Column(Integer, default=0)
    version = Column(String(32), default="1.0")
    status = Column(String(32), default="indexed")  # processing, indexed, failed
    chunk_count = Column(Integer, default=0)
    metadata_json = Column(JSON, default=dict)
    freshness_status = Column(String(32), default="fresh")
    last_indexed_at = Column(DateTime(timezone=True), default=utcnow)
    created_at = Column(DateTime(timezone=True), default=utcnow)

    chunks = relationship("DocumentChunk", back_populates="document", cascade="all, delete-orphan")
    versions = relationship("DocumentVersion", back_populates="document", cascade="all, delete-orphan")


class DocumentVersion(Base):
    __tablename__ = "document_versions"

    id = Column(String, primary_key=True, default=gen_uuid)
    document_id = Column(String, ForeignKey("documents.id", ondelete="CASCADE"), nullable=False, index=True)
    organization_id = Column(String, ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False, index=True)
    version = Column(String(32), nullable=False)
    file_name = Column(String(255), nullable=False)
    file_size = Column(Integer, default=0)
    chunk_count = Column(Integer, default=0)
    checksum = Column(String(64), default="")
    created_by = Column(String(160), default="System")
    created_at = Column(DateTime(timezone=True), default=utcnow)

    document = relationship("Document", back_populates="versions")


class DocumentChunk(Base):
    __tablename__ = "document_chunks"

    id = Column(String, primary_key=True, default=gen_uuid)
    organization_id = Column(String, ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False, index=True)
    document_id = Column(String, ForeignKey("documents.id", ondelete="CASCADE"), nullable=False, index=True)
    collection_id = Column(String, nullable=True, index=True)
    chunk_index = Column(Integer, nullable=False)
    page_number = Column(Integer, nullable=True)
    section_title = Column(String(200), default="")
    content = Column(Text, nullable=False)
    embedding_json = Column(JSON, default=list)
    token_count = Column(Integer, default=0)
    metadata_json = Column(JSON, default=dict)
    created_at = Column(DateTime(timezone=True), default=utcnow)

    document = relationship("Document", back_populates="chunks")


class BusinessGlossaryTerm(Base):
    __tablename__ = "business_glossary_terms"

    id = Column(String, primary_key=True, default=gen_uuid)
    organization_id = Column(String, ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False, index=True)
    term = Column(String(160), nullable=False)
    definition = Column(Text, nullable=False)
    category = Column(String(80), default="Governance")
    related_entities = Column(JSON, default=list)
    owner = Column(String(160), default="Enterprise Architecture")
    created_at = Column(DateTime(timezone=True), default=utcnow)


class BusinessEntity(Base):
    __tablename__ = "business_entities"

    id = Column(String, primary_key=True, default=gen_uuid)
    organization_id = Column(String, ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(160), nullable=False)
    category = Column(String(80), nullable=False)  # Employee, Department, Policy, Product, Customer, Project, Document
    description = Column(Text, default="")
    properties = Column(JSON, default=dict)
    created_at = Column(DateTime(timezone=True), default=utcnow)


class EntityRelationship(Base):
    __tablename__ = "entity_relationships"

    id = Column(String, primary_key=True, default=gen_uuid)
    organization_id = Column(String, ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False, index=True)
    source_entity_id = Column(String, ForeignKey("business_entities.id", ondelete="CASCADE"), nullable=False, index=True)
    target_entity_id = Column(String, ForeignKey("business_entities.id", ondelete="CASCADE"), nullable=False, index=True)
    relationship_type = Column(String(120), nullable=False)
    weight = Column(Float, default=1.0)
    created_at = Column(DateTime(timezone=True), default=utcnow)


class Workflow(Base):
    __tablename__ = "workflows"

    id = Column(String, primary_key=True, default=gen_uuid)
    organization_id = Column(String, ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(200), nullable=False)
    description = Column(Text, default="")
    version = Column(String(32), default="v1.0.0")
    status = Column(String(32), default="active")
    environment = Column(String(32), default="production")
    created_at = Column(DateTime(timezone=True), default=utcnow)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)

    nodes = relationship("WorkflowNode", back_populates="workflow", cascade="all, delete-orphan")
    edges = relationship("WorkflowEdge", back_populates="workflow", cascade="all, delete-orphan")


class WorkflowNode(Base):
    __tablename__ = "workflow_nodes"

    id = Column(String, primary_key=True, default=gen_uuid)
    workflow_id = Column(String, ForeignKey("workflows.id", ondelete="CASCADE"), nullable=False, index=True)
    organization_id = Column(String, ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False, index=True)
    node_key = Column(String(80), nullable=False)
    node_type = Column(String(64), nullable=False)  # start, agent, context, tool, condition, approval, end
    label = Column(String(160), nullable=False)
    agent_id = Column(String, ForeignKey("agents.id", ondelete="SET NULL"), nullable=True)
    config = Column(JSON, default=dict)
    position_x = Column(Float, default=0.0)
    position_y = Column(Float, default=0.0)

    workflow = relationship("Workflow", back_populates="nodes")


class WorkflowEdge(Base):
    __tablename__ = "workflow_edges"

    id = Column(String, primary_key=True, default=gen_uuid)
    workflow_id = Column(String, ForeignKey("workflows.id", ondelete="CASCADE"), nullable=False, index=True)
    organization_id = Column(String, ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False, index=True)
    source_node_key = Column(String(80), nullable=False)
    target_node_key = Column(String(80), nullable=False)
    condition_label = Column(String(120), default="")

    workflow = relationship("Workflow", back_populates="edges")


class Execution(Base):
    __tablename__ = "executions"

    id = Column(String, primary_key=True, default=gen_uuid)
    organization_id = Column(String, ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False, index=True)
    agent_id = Column(String, ForeignKey("agents.id", ondelete="SET NULL"), nullable=True, index=True)
    workflow_id = Column(String, ForeignKey("workflows.id", ondelete="SET NULL"), nullable=True, index=True)
    triggered_by = Column(String(160), default="Sravya")
    environment = Column(String(32), default="production", index=True)
    input_prompt = Column(Text, default="")
    final_output = Column(Text, default="")
    status = Column(String(32), default="running", index=True)  # running, completed, failed, awaiting_approval, cancelled
    model_name = Column(String(160), default="nvidia/nemotron-3.5-lightning-30b-a3b")
    inference_mode = Column(String(32), default="demo")  # nvidia_live | demo
    input_tokens = Column(Integer, default=0)
    output_tokens = Column(Integer, default=0)
    total_tokens = Column(Integer, default=0)
    estimated_cost = Column(Float, default=0.0)
    duration_ms = Column(Integer, default=0)
    retry_count = Column(Integer, default=0)
    error_message = Column(Text, nullable=True)
    otel_trace_id = Column(String(64), default="")
    metadata_json = Column(JSON, default=dict)
    created_at = Column(DateTime(timezone=True), default=utcnow, index=True)
    completed_at = Column(DateTime(timezone=True), nullable=True)

    steps = relationship("ExecutionStep", back_populates="execution", cascade="all, delete-orphan")


class ExecutionStep(Base):
    __tablename__ = "execution_steps"

    id = Column(String, primary_key=True, default=gen_uuid)
    execution_id = Column(String, ForeignKey("executions.id", ondelete="CASCADE"), nullable=False, index=True)
    organization_id = Column(String, ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False, index=True)
    step_order = Column(Integer, nullable=False)
    step_type = Column(String(64), nullable=False)  # request, governance_check, context_retrieval, llm_call, tool_call, evaluation, approval, output
    title = Column(String(200), nullable=False)
    agent_name = Column(String(160), default="")
    status = Column(String(32), default="completed")  # running, completed, failed, blocked, pending_approval
    input_payload = Column(JSON, default=dict)
    output_payload = Column(JSON, default=dict)
    tokens_used = Column(Integer, default=0)
    latency_ms = Column(Integer, default=0)
    otel_span_id = Column(String(32), default="")
    error_detail = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow)

    execution = relationship("Execution", back_populates="steps")


class ToolExecution(Base):
    __tablename__ = "tool_executions"

    id = Column(String, primary_key=True, default=gen_uuid)
    organization_id = Column(String, ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False, index=True)
    tool_id = Column(String, ForeignKey("tool_registry.id", ondelete="CASCADE"), nullable=False, index=True)
    agent_id = Column(String, ForeignKey("agents.id", ondelete="SET NULL"), nullable=True)
    execution_id = Column(String, ForeignKey("executions.id", ondelete="SET NULL"), nullable=True)
    input_data = Column(JSON, default=dict)
    output_data = Column(JSON, default=dict)
    status = Column(String(32), default="success")  # success, failed, blocked, pending_approval
    duration_ms = Column(Integer, default=0)
    created_at = Column(DateTime(timezone=True), default=utcnow)


class EvaluationDataset(Base):
    __tablename__ = "evaluation_datasets"

    id = Column(String, primary_key=True, default=gen_uuid)
    organization_id = Column(String, ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(200), nullable=False)
    description = Column(Text, default="")
    category = Column(String(80), default="General")
    created_at = Column(DateTime(timezone=True), default=utcnow)

    cases = relationship("EvaluationCase", back_populates="dataset", cascade="all, delete-orphan")


class EvaluationCase(Base):
    __tablename__ = "evaluation_cases"

    id = Column(String, primary_key=True, default=gen_uuid)
    dataset_id = Column(String, ForeignKey("evaluation_datasets.id", ondelete="CASCADE"), nullable=False, index=True)
    organization_id = Column(String, ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False, index=True)
    prompt = Column(Text, nullable=False)
    expected_answer = Column(Text, nullable=False)
    expected_tool = Column(String(120), nullable=True)
    expected_context_doc = Column(String(200), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow)

    dataset = relationship("EvaluationDataset", back_populates="cases")


class EvaluationRun(Base):
    __tablename__ = "evaluation_runs"

    id = Column(String, primary_key=True, default=gen_uuid)
    organization_id = Column(String, ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False, index=True)
    dataset_id = Column(String, ForeignKey("evaluation_datasets.id", ondelete="CASCADE"), nullable=False, index=True)
    agent_id = Column(String, ForeignKey("agents.id", ondelete="CASCADE"), nullable=False, index=True)
    agent_version = Column(String(32), default="v1.0.0")
    evaluation_method = Column(String(80), default="LLM-as-a-Judge + Deterministic Checks")
    overall_score = Column(Float, default=0.0)
    accuracy_score = Column(Float, default=0.0)
    faithfulness_score = Column(Float, default=0.0)
    context_relevance_score = Column(Float, default=0.0)
    retrieval_precision_score = Column(Float, default=0.0)
    task_completion_score = Column(Float, default=0.0)
    tool_accuracy_score = Column(Float, default=0.0)
    pass_rate = Column(Float, default=0.0)
    passed_cases = Column(Integer, default=0)
    total_cases = Column(Integer, default=0)
    avg_latency_ms = Column(Integer, default=0)
    status = Column(String(32), default="completed")
    created_at = Column(DateTime(timezone=True), default=utcnow)

    results = relationship("EvaluationResult", back_populates="run", cascade="all, delete-orphan")


class EvaluationResult(Base):
    __tablename__ = "evaluation_results"

    id = Column(String, primary_key=True, default=gen_uuid)
    run_id = Column(String, ForeignKey("evaluation_runs.id", ondelete="CASCADE"), nullable=False, index=True)
    case_id = Column(String, ForeignKey("evaluation_cases.id", ondelete="CASCADE"), nullable=False)
    organization_id = Column(String, ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False, index=True)
    actual_output = Column(Text, default="")
    accuracy = Column(Float, default=0.0)
    faithfulness = Column(Float, default=0.0)
    context_relevance = Column(Float, default=0.0)
    retrieval_precision = Column(Float, default=0.0)
    task_completion = Column(Float, default=0.0)
    tool_accuracy = Column(Float, default=0.0)
    latency_ms = Column(Integer, default=0)
    passed = Column(Boolean, default=True)
    judge_explanation = Column(Text, default="")
    evidence_json = Column(JSON, default=dict)

    run = relationship("EvaluationRun", back_populates="results")


class ApprovalRequest(Base):
    __tablename__ = "approval_requests"

    id = Column(String, primary_key=True, default=gen_uuid)
    organization_id = Column(String, ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False, index=True)
    execution_id = Column(String, ForeignKey("executions.id", ondelete="SET NULL"), nullable=True, index=True)
    agent_id = Column(String, ForeignKey("agents.id", ondelete="SET NULL"), nullable=True)
    agent_name = Column(String(160), nullable=False)
    requested_action = Column(String(255), nullable=False)
    tool_name = Column(String(160), default="")
    payload_preview = Column(JSON, default=dict)
    risk_level = Column(String(32), default="high")  # low, medium, high, critical
    requested_by = Column(String(160), default="Sravya")
    status = Column(String(32), default="pending", index=True)  # pending, approved, rejected
    reviewer_name = Column(String(160), nullable=True)
    reviewer_note = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow)
    resolved_at = Column(DateTime(timezone=True), nullable=True)


class SecurityPolicy(Base):
    __tablename__ = "security_policies"

    id = Column(String, primary_key=True, default=gen_uuid)
    organization_id = Column(String, ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(200), nullable=False)
    description = Column(Text, default="")
    policy_type = Column(String(80), default="Context Access")
    enforcement = Column(String(32), default="enforce")  # enforce, audit, require_approval
    rules_json = Column(JSON, default=dict)
    is_enabled = Column(Boolean, default=True)
    created_at = Column(DateTime(timezone=True), default=utcnow)


class SecurityEvent(Base):
    __tablename__ = "security_events"

    id = Column(String, primary_key=True, default=gen_uuid)
    organization_id = Column(String, ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False, index=True)
    severity = Column(String(32), default="warning")  # info, warning, high, critical
    event_type = Column(String(120), nullable=False)
    agent_name = Column(String(160), default="")
    resource = Column(String(200), default="")
    description = Column(Text, default="")
    status = Column(String(32), default="blocked")  # blocked, flagged, resolved
    created_at = Column(DateTime(timezone=True), default=utcnow, index=True)


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id = Column(String, primary_key=True, default=gen_uuid)
    organization_id = Column(String, ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False, index=True)
    event = Column(String(160), nullable=False)
    actor_user = Column(String(160), default="System")
    agent_name = Column(String(160), default="-")
    resource = Column(String(200), default="")
    action = Column(String(120), nullable=False)
    result = Column(String(32), default="success")  # success, warning, blocked
    details = Column(JSON, default=dict)
    created_at = Column(DateTime(timezone=True), default=utcnow, index=True)


class ModelPricing(Base):
    __tablename__ = "model_pricing"

    id = Column(String, primary_key=True, default=gen_uuid)
    organization_id = Column(String, ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False, index=True)
    provider = Column(String(80), nullable=False)
    model_name = Column(String(160), nullable=False)
    input_cost_per_1k = Column(Float, default=0.0007)
    output_cost_per_1k = Column(Float, default=0.0021)
    currency = Column(String(16), default="USD")
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)


class ModelUsage(Base):
    __tablename__ = "model_usage"

    id = Column(String, primary_key=True, default=gen_uuid)
    organization_id = Column(String, ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False, index=True)
    execution_id = Column(String, ForeignKey("executions.id", ondelete="SET NULL"), nullable=True, index=True)
    agent_id = Column(String, ForeignKey("agents.id", ondelete="SET NULL"), nullable=True, index=True)
    workflow_id = Column(String, ForeignKey("workflows.id", ondelete="SET NULL"), nullable=True, index=True)
    provider = Column(String(80), default="NVIDIA")
    model_name = Column(String(160), nullable=False)
    input_tokens = Column(Integer, default=0)
    output_tokens = Column(Integer, default=0)
    total_tokens = Column(Integer, default=0)
    estimated_cost = Column(Float, default=0.0)
    duration_ms = Column(Integer, default=0)
    retry_count = Column(Integer, default=0)
    created_at = Column(DateTime(timezone=True), default=utcnow, index=True)


class ApiKey(Base):
    __tablename__ = "api_keys"

    id = Column(String, primary_key=True, default=gen_uuid)
    organization_id = Column(String, ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(160), nullable=False)
    key_prefix = Column(String(24), nullable=False)
    key_hash = Column(String(255), nullable=False)
    scope = Column(String(80), default="full_access")
    created_by = Column(String(160), default="Sravya")
    last_used_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow)


class Notification(Base):
    __tablename__ = "notifications"

    id = Column(String, primary_key=True, default=gen_uuid)
    organization_id = Column(String, ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False, index=True)
    title = Column(String(200), nullable=False)
    message = Column(Text, default="")
    severity = Column(String(32), default="info")
    is_read = Column(Boolean, default=False)
    link_path = Column(String(200), default="/governance")
    created_at = Column(DateTime(timezone=True), default=utcnow)


class Conversation(Base):
    __tablename__ = "conversations"

    id = Column(String, primary_key=True, default=gen_uuid)
    organization_id = Column(String, ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(String, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    title = Column(String(200), nullable=False, default="New Conversation")
    model_name = Column(String(160), default="nvidia/nemotron-3.5-lightning-30b-a3b")
    temperature = Column(Float, default=0.2)
    max_tokens = Column(Integer, default=2048)
    collection_ids = Column(JSON, default=list)
    attached_document_ids = Column(JSON, default=list)
    top_k = Column(Integer, default=5)
    score_threshold = Column(Float, default=0.15)
    created_at = Column(DateTime(timezone=True), default=utcnow)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)

    messages = relationship("ConversationMessage", back_populates="conversation", cascade="all, delete-orphan")


class ConversationMessage(Base):
    __tablename__ = "conversation_messages"

    id = Column(String, primary_key=True, default=gen_uuid)
    conversation_id = Column(String, ForeignKey("conversations.id", ondelete="CASCADE"), nullable=False, index=True)
    organization_id = Column(String, ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False, index=True)
    role = Column(String(32), nullable=False)  # user, assistant, system
    content = Column(Text, nullable=False)
    citations_json = Column(JSON, default=list)
    model_name = Column(String(160), nullable=True)
    inference_mode = Column(String(32), default="demo")
    input_tokens = Column(Integer, default=0)
    output_tokens = Column(Integer, default=0)
    latency_ms = Column(Integer, default=0)
    created_at = Column(DateTime(timezone=True), default=utcnow)

    conversation = relationship("Conversation", back_populates="messages")
