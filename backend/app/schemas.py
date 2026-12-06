from datetime import datetime
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field


# ---------- Auth & Organizations ----------

class RegisterRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=255)
    password: str = Field(..., min_length=6, max_length=128)
    full_name: str = Field(..., min_length=1, max_length=160)
    organization_name: Optional[str] = None


class LoginRequest(BaseModel):
    email: str
    password: str


class OrganizationCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=160)
    plan: str = "enterprise"
    environment: str = "production"


class OrganizationOut(BaseModel):
    id: str
    name: str
    slug: str
    plan: str
    environment: str
    role_name: Optional[str] = None
    created_at: datetime

    model_config = {"from_attributes": True}


class UserOut(BaseModel):
    id: str
    email: str
    full_name: str
    avatar_initials: str
    organizations: List[OrganizationOut] = []

    model_config = {"from_attributes": True}


class TokenResponse(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    expires_in: int = 1800
    user: UserOut


class RefreshRequest(BaseModel):
    refresh_token: str


class LogoutRequest(BaseModel):
    refresh_token: Optional[str] = None


# ---------- Agents ----------

class AgentCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=160)
    description: str = ""
    objective: str = ""
    agent_type: str = "General"
    model_provider: str = "NVIDIA"
    model_name: str = "meta/llama-3.1-70b-instruct"
    system_prompt: str = "You are a helpful enterprise AI agent."
    temperature: float = Field(0.2, ge=0.0, le=2.0)
    max_tokens: int = Field(2048, ge=64, le=32768)
    max_execution_seconds: int = Field(60, ge=5, le=600)
    capabilities: List[str] = []
    context_permissions: List[str] = []
    tool_ids: List[str] = []
    environment: str = "production"


class AgentUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    objective: Optional[str] = None
    agent_type: Optional[str] = None
    model_provider: Optional[str] = None
    model_name: Optional[str] = None
    system_prompt: Optional[str] = None
    temperature: Optional[float] = Field(None, ge=0.0, le=2.0)
    max_tokens: Optional[int] = Field(None, ge=64, le=32768)
    max_execution_seconds: Optional[int] = None
    capabilities: Optional[List[str]] = None
    context_permissions: Optional[List[str]] = None
    tool_ids: Optional[List[str]] = None
    status: Optional[str] = None
    changelog: Optional[str] = "Configuration updated"


class AgentExecuteRequest(BaseModel):
    prompt: str = Field(..., min_length=1)
    collection_ids: Optional[List[str]] = None
    use_tools: bool = True
    environment: str = "production"


class AgentVersionOut(BaseModel):
    id: str
    version: str
    changelog: str
    config_snapshot: Dict[str, Any]
    created_by: str
    created_at: datetime

    model_config = {"from_attributes": True}


# ---------- Context Hub ----------

class CollectionCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=160)
    description: str = ""
    access_level: str = "restricted"
    allowed_agent_ids: List[str] = []
    tags: List[str] = []


class CollectionUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    access_level: Optional[str] = None
    allowed_agent_ids: Optional[List[str]] = None


class TextKnowledgeCreate(BaseModel):
    title: str = Field(..., min_length=2, max_length=255)
    content: str = Field(..., min_length=10)
    collection_id: Optional[str] = None
    category: str = "Policy"


class ContextSearchRequest(BaseModel):
    query: str = Field(..., min_length=1)
    mode: str = "hybrid"  # semantic, keyword, hybrid
    agent_id: Optional[str] = None
    collection_id: Optional[str] = None
    file_type: Optional[str] = None
    top_k: int = Field(5, ge=1, le=20)
    score_threshold: float = Field(0.05, ge=0.0, le=1.0)
    rerank: bool = True


class GlossaryTermCreate(BaseModel):
    term: str = Field(..., min_length=1, max_length=160)
    definition: str = Field(..., min_length=3)
    category: str = "Governance"
    related_entities: List[str] = []
    owner: str = "Enterprise Architecture"


class EntityCreate(BaseModel):
    name: str
    category: str
    description: str = ""
    properties: Dict[str, Any] = {}


class RelationshipCreate(BaseModel):
    source_entity_id: str
    target_entity_id: str
    relationship_type: str


# ---------- Workflows ----------

class WorkflowNodeIn(BaseModel):
    node_key: str
    node_type: str
    label: str
    agent_id: Optional[str] = None
    config: Dict[str, Any] = {}
    position_x: float = 0.0
    position_y: float = 0.0


class WorkflowEdgeIn(BaseModel):
    source_node_key: str
    target_node_key: str
    condition_label: str = ""


class WorkflowCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=200)
    description: str = ""
    environment: str = "production"
    nodes: List[WorkflowNodeIn] = []
    edges: List[WorkflowEdgeIn] = []


class WorkflowExecuteRequest(BaseModel):
    prompt: str = Field(..., min_length=1)
    environment: str = "production"


# ---------- Tools ----------

class ToolCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=160)
    category: str = "Connector"
    description: str = ""
    protocol: str = "internal"
    endpoint_url: str = ""
    input_schema: Dict[str, Any] = {}
    output_schema: Dict[str, Any] = {}
    auth_config: Dict[str, Any] = {}
    required_permission: str = "tools:execute"
    requires_approval: bool = False
    timeout_seconds: int = 30


class ToolExecuteRequest(BaseModel):
    agent_id: Optional[str] = None
    input_data: Dict[str, Any] = {}


# ---------- Evaluations ----------

class EvaluationCaseIn(BaseModel):
    prompt: str
    expected_answer: str
    expected_tool: Optional[str] = None
    expected_context_doc: Optional[str] = None


class EvaluationDatasetCreate(BaseModel):
    name: str
    description: str = ""
    category: str = "General"
    cases: List[EvaluationCaseIn] = []


class EvaluationRunRequest(BaseModel):
    dataset_id: str
    agent_id: str
    evaluation_method: str = "LLM-as-a-Judge + Groundedness Check"


# ---------- Governance & Settings ----------

class ApprovalDecisionRequest(BaseModel):
    note: str = ""


class SecurityPolicyCreate(BaseModel):
    name: str
    description: str = ""
    policy_type: str = "Context Access"
    enforcement: str = "enforce"
    rules_json: Dict[str, Any] = {}


class ApiKeyCreate(BaseModel):
    name: str
    scope: str = "full_access"


class ModelPricingUpdate(BaseModel):
    provider: str
    model_name: str
    input_cost_per_1k: float = Field(..., ge=0.0)
    output_cost_per_1k: float = Field(..., ge=0.0)


# ---------- AI Assistant Conversations ----------

class ConversationCreate(BaseModel):
    title: str = "New Conversation"
    model_name: str = "nvidia/nemotron-3.5-lightning-30b-a3b"
    temperature: float = Field(0.2, ge=0.0, le=1.5)
    max_tokens: int = Field(2048, ge=128, le=16384)
    collection_ids: List[str] = []
    attached_document_ids: List[str] = []
    top_k: int = Field(5, ge=1, le=15)
    score_threshold: float = Field(0.12, ge=0.0, le=1.0)


class ConversationUpdate(BaseModel):
    title: Optional[str] = None
    model_name: Optional[str] = None
    temperature: Optional[float] = Field(None, ge=0.0, le=1.5)
    max_tokens: Optional[int] = Field(None, ge=128, le=16384)
    collection_ids: Optional[List[str]] = None
    attached_document_ids: Optional[List[str]] = None
    top_k: Optional[int] = Field(None, ge=1, le=15)
    score_threshold: Optional[float] = Field(None, ge=0.0, le=1.0)


class AssistantMessageRequest(BaseModel):
    content: str = Field(..., min_length=1, max_length=8000)
    regenerate: bool = False
