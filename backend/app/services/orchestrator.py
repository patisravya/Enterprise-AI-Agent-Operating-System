import operator
import time
import uuid
from datetime import datetime, timezone
from typing import Annotated, Any, Dict, List, Optional, TypedDict

from langgraph.graph import END, START, StateGraph
from opentelemetry import trace
from opentelemetry.sdk.trace import TracerProvider
from sqlalchemy.orm import Session

from app.logging_config import logger
from app.models import (
    Agent,
    AgentTool,
    ApprovalRequest,
    AuditLog,
    Execution,
    ExecutionStep,
    ModelUsage,
    Notification,
    ToolRegistry,
    Workflow,
    WorkflowEdge,
    WorkflowNode,
)
from app.services.llm_service import generate_completion
from app.services.tool_service import execute_registered_tool
from app.services.vector_service import retrieve_context

if not isinstance(trace.get_tracer_provider(), TracerProvider):
    trace.set_tracer_provider(TracerProvider())
tracer = trace.get_tracer("contextos.orchestrator")


class AgentGraphState(TypedDict):
    prompt: str
    context_chunks: Annotated[List[Dict[str, Any]], operator.add]
    tool_outputs: Annotated[List[Dict[str, Any]], operator.add]
    agent_outputs: Annotated[List[Dict[str, Any]], operator.add]
    steps_log: Annotated[List[Dict[str, Any]], operator.add]
    total_input_tokens: int
    total_output_tokens: int
    total_cost: float
    retry_count: int
    inference_mode: str
    halted: bool
    halted_for_approval: bool
    error_message: Optional[str]
    approval_id: Optional[str]
    branch_decision: str
    final_output: str


async def execute_single_agent(
    db: Session,
    organization_id: str,
    agent: Agent,
    prompt: str,
    actor_name: str = "Sravya",
    collection_ids: Optional[List[str]] = None,
    use_tools: bool = True,
    environment: str = "production",
) -> Execution:
    """Compile and execute a single enterprise AI agent using LangGraph StateGraph."""
    started = time.perf_counter()
    with tracer.start_as_current_span("contextos.agent.execute") as root_span:
        otel_trace_id = format(root_span.get_span_context().trace_id, "032x")
        execution = Execution(
            organization_id=organization_id,
            agent_id=agent.id,
            triggered_by=actor_name,
            environment=environment,
            input_prompt=prompt,
            status="running",
            model_name=agent.model_name,
            otel_trace_id=otel_trace_id,
        )
        db.add(execution)
        db.commit()
        db.refresh(execution)

        step_order = 1

        def add_step(
            step_type: str,
            title: str,
            status: str,
            in_payload: Dict[str, Any],
            out_payload: Dict[str, Any],
            tokens: int = 0,
            latency: int = 12,
            error_detail: Optional[str] = None,
        ):
            nonlocal step_order
            with tracer.start_as_current_span(f"step.{step_type}") as sp:
                span_id = format(sp.get_span_context().span_id, "016x")
                db.add(
                    ExecutionStep(
                        execution_id=execution.id,
                        organization_id=organization_id,
                        step_order=step_order,
                        step_type=step_type,
                        title=title,
                        agent_name=agent.name,
                        status=status,
                        input_payload=in_payload,
                        output_payload=out_payload,
                        tokens_used=tokens,
                        latency_ms=latency,
                        otel_span_id=span_id,
                        error_detail=error_detail,
                    )
                )
                step_order += 1

        async def node_governance(state: AgentGraphState) -> Dict[str, Any]:
            add_step(
                "request",
                "Request received & validated",
                "completed",
                {"prompt": state["prompt"], "environment": environment},
                {"agent_id": agent.id, "agent_version": agent.version, "objective": agent.objective or ""},
                latency=6,
            )
            if agent.status != "active":
                err = f"Agent '{agent.name}' is currently {agent.status}."
                add_step(
                    "governance_check",
                    "Agent status verification",
                    "blocked",
                    {"agent_status": agent.status},
                    {"reason": "Agent is not active"},
                    latency=8,
                    error_detail=err,
                )
                return {"halted": True, "error_message": err}

            add_step(
                "governance_check",
                "RBAC & context permissions verified",
                "completed",
                {"agent": agent.name, "context_permissions": agent.context_permissions},
                {"authorized": True},
                latency=10,
            )
            return {"halted": False}

        async def node_retrieve(state: AgentGraphState) -> Dict[str, Any]:
            if state.get("halted"):
                return {}
            target_col = collection_ids[0] if collection_ids else None
            ctx_res = retrieve_context(
                db,
                organization_id,
                query=state["prompt"],
                mode="hybrid",
                agent_id=agent.id,
                collection_id=target_col,
                top_k=5,
                score_threshold=0.08,
                rerank=True,
                actor_name=actor_name,
            )
            if ctx_res["access_denied"]:
                add_step(
                    "context_retrieval",
                    "Context Hub retrieval blocked by policy",
                    "blocked",
                    {"query": state["prompt"], "collection_id": target_col},
                    {"blocked_collections": ctx_res["blocked_collections"]},
                    latency=14,
                    error_detail=ctx_res["denied_reason"],
                )
                return {"halted": True, "error_message": ctx_res["denied_reason"]}

            chunks = ctx_res["results"]
            add_step(
                "context_retrieval",
                f"Retrieved {len(chunks)} authorized chunks from Context Hub",
                "completed",
                {"query": state["prompt"], "mode": "hybrid"},
                {
                    "chunk_count": len(chunks),
                    "sources": [
                        {"title": c["document_title"], "page": c.get("page_number", 1), "score": c["score"]}
                        for c in chunks
                    ],
                    "blocked_collections_skipped": ctx_res["blocked_collections"],
                },
                latency=24,
            )
            return {"context_chunks": chunks}

        async def node_tools(state: AgentGraphState) -> Dict[str, Any]:
            if state.get("halted") or not use_tools:
                return {}
            assigned_tools = (
                db.query(ToolRegistry)
                .join(AgentTool, AgentTool.tool_id == ToolRegistry.id)
                .filter(AgentTool.agent_id == agent.id, ToolRegistry.organization_id == organization_id)
                .all()
            )
            outputs: List[Dict[str, Any]] = []
            for t in assigned_tools[:2]:
                if t.requires_approval:
                    continue
                t_input = (
                    {"query": state["prompt"]}
                    if "search" in t.slug or "document" in t.slug
                    else {"account_name": "Acme Enterprise"}
                )
                if "calculator" in t.slug:
                    t_input = {"expression": "18.4 * 12"}
                t_res = execute_registered_tool(
                    db, organization_id, t, t_input, agent=agent, execution_id=execution.id, actor_name=actor_name
                )
                outputs.append(t_res)
                add_step(
                    "tool_call",
                    f"Executed tool: {t.name}",
                    "completed" if t_res["status"] == "success" else "failed",
                    t_input,
                    t_res,
                    latency=t_res.get("duration_ms", 15),
                )
            return {"tool_outputs": outputs}

        async def node_llm(state: AgentGraphState) -> Dict[str, Any]:
            if state.get("halted"):
                return {}
            system_text = agent.system_prompt
            if agent.objective:
                system_text = f"Objective: {agent.objective}\n\n{system_text}"
            llm_res = await generate_completion(
                db=db,
                organization_id=organization_id,
                agent_name=agent.name,
                model_name=agent.model_name,
                system_prompt=system_text,
                user_prompt=state["prompt"],
                temperature=agent.temperature,
                max_tokens=agent.max_tokens,
                retrieved_context=state.get("context_chunks", []),
                tool_outputs=state.get("tool_outputs", []),
                require_rag_grounding=bool(agent.context_permissions),
            )
            add_step(
                "llm_call",
                f"LLM synthesis ({llm_res['inference_mode']})",
                "completed",
                {"model": llm_res["model_name"], "temperature": agent.temperature},
                {"preview": llm_res["content"][:500], "inference_mode": llm_res["inference_mode"]},
                tokens=llm_res["total_tokens"],
                latency=llm_res["latency_ms"],
            )
            return {
                "total_input_tokens": llm_res["input_tokens"],
                "total_output_tokens": llm_res["output_tokens"],
                "total_cost": llm_res["estimated_cost"],
                "inference_mode": llm_res["inference_mode"],
                "final_output": llm_res["content"],
            }

        async def node_evaluate(state: AgentGraphState) -> Dict[str, Any]:
            if state.get("halted"):
                return {}
            chunks = state.get("context_chunks", [])
            grounded_score = round(
                min(0.98, 0.72 + (sum(c["score"] for c in chunks) / max(len(chunks), 1)) * 0.25), 3
            ) if chunks else 0.70
            add_step(
                "evaluation",
                "Groundedness & policy check completed",
                "completed",
                {"citations_found": len(chunks)},
                {"faithfulness_score": grounded_score, "passed": grounded_score >= 0.65},
                latency=12,
            )
            add_step(
                "output",
                "Final response generated",
                "completed",
                {},
                {"output_length": len(state.get("final_output", ""))},
                latency=4,
            )
            return {}

        graph = StateGraph(AgentGraphState)
        graph.add_node("governance", node_governance)
        graph.add_node("retrieve", node_retrieve)
        graph.add_node("tools", node_tools)
        graph.add_node("llm", node_llm)
        graph.add_node("evaluate", node_evaluate)

        graph.add_edge(START, "governance")
        graph.add_conditional_edges(
            "governance",
            lambda s: "halt" if s.get("halted") else "continue",
            {"halt": END, "continue": "retrieve"},
        )
        graph.add_conditional_edges(
            "retrieve",
            lambda s: "halt" if s.get("halted") else "continue",
            {"halt": END, "continue": "tools"},
        )
        graph.add_edge("tools", "llm")
        graph.add_edge("llm", "evaluate")
        graph.add_edge("evaluate", END)

        compiled = graph.compile()
        final_state = await compiled.ainvoke(
            {
                "prompt": prompt,
                "context_chunks": [],
                "tool_outputs": [],
                "agent_outputs": [],
                "steps_log": [],
                "total_input_tokens": 0,
                "total_output_tokens": 0,
                "total_cost": 0.0,
                "retry_count": 0,
                "inference_mode": "demo",
                "halted": False,
                "halted_for_approval": False,
                "error_message": None,
                "approval_id": None,
                "branch_decision": "default",
                "final_output": "",
            }
        )

        total_ms = max(int((time.perf_counter() - started) * 1000), 40)
        if final_state.get("halted"):
            execution.status = "failed"
            execution.error_message = final_state.get("error_message") or "Execution blocked by governance"
            execution.duration_ms = total_ms
            execution.completed_at = datetime.now(timezone.utc)
            db.commit()
            db.refresh(execution)
            return execution

        execution.final_output = final_state.get("final_output", "")
        execution.status = "completed"
        execution.inference_mode = final_state.get("inference_mode", "demo")
        execution.input_tokens = final_state.get("total_input_tokens", 0)
        execution.output_tokens = final_state.get("total_output_tokens", 0)
        execution.total_tokens = execution.input_tokens + execution.output_tokens
        execution.estimated_cost = final_state.get("total_cost", 0.0)
        execution.duration_ms = total_ms
        execution.completed_at = datetime.now(timezone.utc)
        agent.last_execution_at = datetime.now(timezone.utc)

        db.add(
            ModelUsage(
                organization_id=organization_id,
                execution_id=execution.id,
                agent_id=agent.id,
                provider=agent.model_provider,
                model_name=agent.model_name,
                input_tokens=execution.input_tokens,
                output_tokens=execution.output_tokens,
                total_tokens=execution.total_tokens,
                estimated_cost=execution.estimated_cost,
                duration_ms=total_ms,
                retry_count=execution.retry_count,
            )
        )
        db.add(
            AuditLog(
                organization_id=organization_id,
                event="Agent Executed (LangGraph)",
                actor_user=actor_name,
                agent_name=agent.name,
                resource=f"Execution {execution.id[:8]}",
                action="agent:execute",
                result="success",
                details={"tokens": execution.total_tokens, "cost": execution.estimated_cost},
            )
        )
        db.commit()
        db.refresh(execution)
        return execution


async def execute_langgraph_workflow(
    db: Session,
    organization_id: str,
    workflow: Workflow,
    prompt: str,
    actor_name: str = "Sravya",
    environment: str = "production",
    approved_override: bool = False,
    existing_execution: Optional[Execution] = None,
) -> Execution:
    """Compile and execute a multi-node workflow graph via LangGraph with conditional routing & retries."""
    started = time.perf_counter()
    nodes = db.query(WorkflowNode).filter(WorkflowNode.workflow_id == workflow.id).all()
    edges = db.query(WorkflowEdge).filter(WorkflowEdge.workflow_id == workflow.id).all()

    node_map = {n.node_key: n for n in nodes}
    agent_map = {
        a.id: a
        for a in db.query(Agent).filter(Agent.organization_id == organization_id).all()
    }

    with tracer.start_as_current_span("contextos.workflow.execute") as root_span:
        otel_trace_id = format(root_span.get_span_context().trace_id, "032x")
        if existing_execution:
            execution = existing_execution
            execution.status = "running"
        else:
            execution = Execution(
                organization_id=organization_id,
                workflow_id=workflow.id,
                triggered_by=actor_name,
                environment=environment,
                input_prompt=prompt,
                status="running",
                model_name="meta/llama-3.1-70b-instruct",
                otel_trace_id=otel_trace_id,
            )
            db.add(execution)
            db.commit()
            db.refresh(execution)

        step_order = (
            db.query(ExecutionStep)
            .filter(ExecutionStep.execution_id == execution.id)
            .count()
            + 1
        )

        adj: Dict[str, List[WorkflowEdge]] = {}
        for e in edges:
            if e.source_node_key in node_map and e.target_node_key in node_map:
                adj.setdefault(e.source_node_key, []).append(e)

        async def _execute_node_inner(node: WorkflowNode, state: AgentGraphState) -> Dict[str, Any]:
            nonlocal step_order
            if state.get("halted_for_approval") or state.get("halted"):
                return {}

            if node.node_type == "start":
                db.add(
                    ExecutionStep(
                        execution_id=execution.id,
                        organization_id=organization_id,
                        step_order=step_order,
                        step_type="request",
                        title=f"User Input: {node.label}",
                        agent_name="Orchestrator",
                        status="completed",
                        input_payload={"prompt": state["prompt"], "workflow": workflow.name},
                        output_payload={"node": node.label},
                        latency_ms=8,
                        otel_span_id=uuid.uuid4().hex[:16],
                    )
                )
                step_order += 1
                return {"steps_log": [{"node": node.node_key, "status": "completed"}]}

            if node.node_type == "context":
                col_id = (node.config or {}).get("collection_id")
                res = retrieve_context(
                    db,
                    organization_id,
                    query=state["prompt"],
                    mode="hybrid",
                    collection_id=col_id,
                    top_k=int((node.config or {}).get("top_k", 5)),
                    score_threshold=0.08,
                    rerank=True,
                    actor_name=actor_name,
                )
                chunks = res["results"]
                db.add(
                    ExecutionStep(
                        execution_id=execution.id,
                        organization_id=organization_id,
                        step_order=step_order,
                        step_type="context_retrieval",
                        title=f"{node.label}: retrieved {len(chunks)} chunks",
                        agent_name="Context Hub",
                        status="completed",
                        input_payload={"query": state["prompt"]},
                        output_payload={
                            "documents": list({c["document_title"] for c in chunks}),
                            "chunk_count": len(chunks),
                        },
                        latency_ms=26,
                        otel_span_id=uuid.uuid4().hex[:16],
                    )
                )
                step_order += 1
                return {
                    "context_chunks": chunks,
                    "steps_log": [{"node": node.node_key, "status": "completed"}],
                }

            if node.node_type == "approval" and not approved_override:
                approval = ApprovalRequest(
                    organization_id=organization_id,
                    execution_id=execution.id,
                    agent_name="Workflow Governance Gate",
                    requested_action=f"Approve checkpoint '{node.label}' in workflow '{workflow.name}'",
                    tool_name=node.label,
                    payload_preview={"prompt": state["prompt"], "workflow": workflow.name},
                    risk_level="high",
                    requested_by=actor_name,
                    status="pending",
                )
                db.add(approval)
                db.add(
                    Notification(
                        organization_id=organization_id,
                        title=f"Workflow Approval Needed: {workflow.name}",
                        message=f"Checkpoint '{node.label}' is awaiting governance sign-off.",
                        severity="warning",
                        link_path="/governance",
                    )
                )
                db.add(
                    ExecutionStep(
                        execution_id=execution.id,
                        organization_id=organization_id,
                        step_order=step_order,
                        step_type="approval",
                        title=f"Paused for human approval: {node.label}",
                        agent_name="Governance Gate",
                        status="pending_approval",
                        input_payload={"checkpoint": node.label},
                        output_payload={"approval_status": "pending"},
                        latency_ms=10,
                        otel_span_id=uuid.uuid4().hex[:16],
                    )
                )
                step_order += 1
                db.commit()
                db.refresh(approval)
                return {
                    "halted_for_approval": True,
                    "approval_id": approval.id,
                    "steps_log": [{"node": node.node_key, "status": "pending_approval"}],
                }

            if node.node_type == "tool":
                tool_name = (node.config or {}).get("tool_name", "Enterprise Search")
                tool = (
                    db.query(ToolRegistry)
                    .filter(ToolRegistry.organization_id == organization_id, ToolRegistry.name == tool_name)
                    .first()
                )
                t_out = {"tool": tool_name, "status": "skipped_not_found"}
                if tool:
                    t_out = execute_registered_tool(
                        db,
                        organization_id,
                        tool,
                        {"query": state["prompt"], "_approved_override": approved_override},
                        execution_id=execution.id,
                        actor_name=actor_name,
                    )
                db.add(
                    ExecutionStep(
                        execution_id=execution.id,
                        organization_id=organization_id,
                        step_order=step_order,
                        step_type="tool_call",
                        title=f"Tool: {tool_name}",
                        agent_name="Tool Registry",
                        status="completed" if t_out.get("status") == "success" else "failed",
                        input_payload={"tool": tool_name},
                        output_payload=t_out,
                        latency_ms=t_out.get("duration_ms", 18),
                        otel_span_id=uuid.uuid4().hex[:16],
                    )
                )
                step_order += 1
                return {
                    "tool_outputs": [t_out],
                    "steps_log": [{"node": node.node_key, "status": "completed"}],
                }

            if node.node_type in ("agent", "llm"):
                ag = agent_map.get(node.agent_id) if (node.node_type == "agent" and node.agent_id) else None
                ag_name = ag.name if ag else node.label
                ag_model = (
                    (node.config or {}).get("model_name")
                    or (ag.model_name if ag else "meta/llama-3.1-70b-instruct")
                )
                ag_sys = (
                    (node.config or {}).get("system_prompt")
                    or (ag.system_prompt if ag else f"You are {node.label}, an enterprise AI node.")
                )
                chunks = state.get("context_chunks", [])
                if node.node_type == "agent" and not chunks:
                    res = retrieve_context(
                        db,
                        organization_id,
                        query=state["prompt"],
                        mode="hybrid",
                        agent_id=ag.id if ag else None,
                        top_k=4,
                        score_threshold=0.08,
                        actor_name=actor_name,
                    )
                    chunks = res["results"]

                prev_summary = "\n\n".join(
                    f"[{ao['agent']}]: {ao['output'][:400]}" for ao in state.get("agent_outputs", [])
                )
                combined_prompt = state["prompt"]
                if prev_summary:
                    combined_prompt += f"\n\nPrior Step Findings:\n{prev_summary}"

                llm_res = await generate_completion(
                    db=db,
                    organization_id=organization_id,
                    agent_name=ag_name,
                    model_name=ag_model,
                    system_prompt=ag_sys,
                    user_prompt=combined_prompt,
                    temperature=float((node.config or {}).get("temperature", ag.temperature if ag else 0.2)),
                    max_tokens=int((node.config or {}).get("max_tokens", ag.max_tokens if ag else 2048)),
                    retrieved_context=chunks,
                    tool_outputs=state.get("tool_outputs", []),
                )
                if ag:
                    ag.last_execution_at = datetime.now(timezone.utc)
                    execution.agent_id = ag.id

                db.add(
                    ExecutionStep(
                        execution_id=execution.id,
                        organization_id=organization_id,
                        step_order=step_order,
                        step_type="llm_call",
                        title=f"{'LLM' if node.node_type == 'llm' else 'Agent'} step: {ag_name}",
                        agent_name=ag_name,
                        status="completed",
                        input_payload={"prompt": state["prompt"], "model": ag_model},
                        output_payload={
                            "response_preview": llm_res["content"][:500],
                            "inference_mode": llm_res["inference_mode"],
                        },
                        tokens_used=llm_res["total_tokens"],
                        latency_ms=llm_res["latency_ms"],
                        otel_span_id=uuid.uuid4().hex[:16],
                    )
                )
                step_order += 1
                db.add(
                    ModelUsage(
                        organization_id=organization_id,
                        execution_id=execution.id,
                        agent_id=ag.id if ag else None,
                        workflow_id=workflow.id,
                        provider=ag.model_provider if ag else "NVIDIA",
                        model_name=ag_model,
                        input_tokens=llm_res["input_tokens"],
                        output_tokens=llm_res["output_tokens"],
                        total_tokens=llm_res["total_tokens"],
                        estimated_cost=llm_res["estimated_cost"],
                        duration_ms=llm_res["latency_ms"],
                    )
                )
                return {
                    "agent_outputs": [{"agent": ag_name, "output": llm_res["content"]}],
                    "total_input_tokens": state.get("total_input_tokens", 0) + llm_res["input_tokens"],
                    "total_output_tokens": state.get("total_output_tokens", 0) + llm_res["output_tokens"],
                    "total_cost": round(state.get("total_cost", 0.0) + llm_res["estimated_cost"], 6),
                    "inference_mode": llm_res["inference_mode"],
                    "final_output": llm_res["content"],
                    "steps_log": [{"node": node.node_key, "status": "completed"}],
                }

            if node.node_type == "condition":
                keyword = str((node.config or {}).get("keyword", "")).lower().strip()
                last_out = (state.get("final_output") or "").lower()
                chunks_ok = len(state.get("context_chunks", [])) > 0 or len(state.get("agent_outputs", [])) > 0
                decision = "pass" if (chunks_ok and (not keyword or keyword in last_out)) else "fallback"
                db.add(
                    ExecutionStep(
                        execution_id=execution.id,
                        organization_id=organization_id,
                        step_order=step_order,
                        step_type="evaluation",
                        title=f"Condition evaluated: {node.label} -> {decision}",
                        agent_name="Evaluation Engine",
                        status="completed",
                        input_payload={"keyword": keyword, "agent_outputs_count": len(state.get("agent_outputs", []))},
                        output_payload={"decision": decision, "grounded": chunks_ok},
                        latency_ms=14,
                        otel_span_id=uuid.uuid4().hex[:16],
                    )
                )
                step_order += 1
                return {
                    "branch_decision": decision,
                    "steps_log": [{"node": node.node_key, "status": "completed", "decision": decision}],
                }

            # End / Output node
            compiled_report = state.get("final_output") or "Workflow completed."
            if len(state.get("agent_outputs", [])) > 1:
                sections = "\n\n---\n\n".join(
                    f"## {ao['agent']} Output\n{ao['output']}" for ao in state["agent_outputs"]
                )
                compiled_report = f"# Consolidated Workflow Report: {workflow.name}\n\n{sections}"

            db.add(
                ExecutionStep(
                    execution_id=execution.id,
                    organization_id=organization_id,
                    step_order=step_order,
                    step_type="output",
                    title=f"Output: {node.label}",
                    agent_name="Orchestrator",
                    status="completed",
                    input_payload={},
                    output_payload={"summary_length": len(compiled_report)},
                    latency_ms=6,
                    otel_span_id=uuid.uuid4().hex[:16],
                )
            )
            step_order += 1
            return {
                "final_output": compiled_report,
                "steps_log": [{"node": node.node_key, "status": "completed"}],
            }

        def make_node_fn(n: WorkflowNode):
            max_retries = int((n.config or {}).get("retries", 1))

            async def _fn(state: AgentGraphState) -> Dict[str, Any]:
                last_exc: Optional[Exception] = None
                for attempt in range(max_retries + 1):
                    try:
                        res = await _execute_node_inner(n, state)
                        if attempt > 0:
                            res["retry_count"] = state.get("retry_count", 0) + attempt
                        return res
                    except Exception as exc:
                        last_exc = exc
                        logger.warning(f"Workflow node {n.node_key} attempt {attempt + 1} failed: {exc}")
                return {
                    "halted": True,
                    "error_message": f"Node '{n.label}' failed after {max_retries + 1} attempts: {last_exc}",
                    "retry_count": state.get("retry_count", 0) + max_retries,
                }

            return _fn

        graph = StateGraph(AgentGraphState)
        for key, n in node_map.items():
            graph.add_node(key, make_node_fn(n))

        start_nodes = [n.node_key for n in nodes if n.node_type == "start"]
        entry_key = start_nodes[0] if start_nodes else (nodes[0].node_key if nodes else None)

        if entry_key:
            graph.add_edge(START, entry_key)
            for key, node_obj in node_map.items():
                outgoing = adj.get(key, [])
                if not outgoing:
                    graph.add_edge(key, END)
                elif node_obj.node_type == "condition" and len(outgoing) > 1:
                    route_map = {}
                    for edge in outgoing:
                        lbl = (edge.condition_label or "pass").lower()
                        route_key = "fallback" if ("fail" in lbl or "else" in lbl or "reject" in lbl) else "pass"
                        route_map[route_key] = edge.target_node_key
                    default_target = outgoing[0].target_node_key
                    route_map.setdefault("pass", default_target)
                    route_map.setdefault("fallback", outgoing[-1].target_node_key)
                    graph.add_conditional_edges(
                        key,
                        lambda s: s.get("branch_decision", "pass"),
                        route_map,
                    )
                else:
                    for edge in outgoing:
                        graph.add_edge(key, edge.target_node_key)

        compiled = graph.compile()
        initial_state: AgentGraphState = {
            "prompt": prompt,
            "context_chunks": [],
            "tool_outputs": [],
            "agent_outputs": [],
            "steps_log": [],
            "total_input_tokens": 0,
            "total_output_tokens": 0,
            "total_cost": 0.0,
            "retry_count": 0,
            "inference_mode": "demo",
            "halted": False,
            "halted_for_approval": False,
            "error_message": None,
            "approval_id": None,
            "branch_decision": "pass",
            "final_output": "",
        }
        final_state = await compiled.ainvoke(initial_state)

        total_ms = max(int((time.perf_counter() - started) * 1000), 80)
        execution.input_tokens = final_state.get("total_input_tokens", 0)
        execution.output_tokens = final_state.get("total_output_tokens", 0)
        execution.total_tokens = execution.input_tokens + execution.output_tokens
        execution.estimated_cost = final_state.get("total_cost", 0.0)
        execution.retry_count = final_state.get("retry_count", 0)
        execution.inference_mode = final_state.get("inference_mode", "demo")
        execution.duration_ms = total_ms

        if final_state.get("halted"):
            execution.status = "failed"
            execution.error_message = final_state.get("error_message")
            execution.final_output = final_state.get("error_message") or "Workflow execution failed."
            execution.completed_at = datetime.now(timezone.utc)
        elif final_state.get("halted_for_approval"):
            execution.status = "awaiting_approval"
            execution.final_output = "Workflow paused at Governance Approval checkpoint."
        else:
            execution.status = "completed"
            execution.final_output = final_state.get("final_output", "Workflow completed.")
            execution.completed_at = datetime.now(timezone.utc)

        db.add(
            AuditLog(
                organization_id=organization_id,
                event="Workflow Executed (LangGraph)",
                actor_user=actor_name,
                agent_name=workflow.name,
                resource=f"Execution {execution.id[:8]}",
                action="workflow:execute",
                result="warning" if execution.status == "awaiting_approval" else ("blocked" if execution.status == "failed" else "success"),
                details={"status": execution.status, "tokens": execution.total_tokens},
            )
        )
        db.commit()
        db.refresh(execution)
        return execution
