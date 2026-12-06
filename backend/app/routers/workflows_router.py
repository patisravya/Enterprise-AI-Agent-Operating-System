from typing import Any, Dict
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.auth import require_permission
from app.database import get_db
from app.models import Agent, Execution, ExecutionStep, Workflow, WorkflowEdge, WorkflowNode
from app.schemas import WorkflowCreate, WorkflowExecuteRequest
from app.services.orchestrator import execute_langgraph_workflow

router = APIRouter(prefix="/api/workflows", tags=["Workflows"])


def _serialize_workflow(db: Session, wf: Workflow) -> Dict[str, Any]:
    nodes = db.query(WorkflowNode).filter(WorkflowNode.workflow_id == wf.id).all()
    edges = db.query(WorkflowEdge).filter(WorkflowEdge.workflow_id == wf.id).all()
    return {
        "id": wf.id,
        "name": wf.name,
        "description": wf.description,
        "version": wf.version,
        "status": wf.status,
        "environment": wf.environment,
        "created_at": wf.created_at.isoformat() if wf.created_at else None,
        "updated_at": wf.updated_at.isoformat() if wf.updated_at else None,
        "nodes": [
            {
                "id": n.id,
                "node_key": n.node_key,
                "node_type": n.node_type,
                "label": n.label,
                "agent_id": n.agent_id,
                "config": n.config or {},
                "position_x": n.position_x,
                "position_y": n.position_y,
            }
            for n in nodes
        ],
        "edges": [
            {
                "id": e.id,
                "source_node_key": e.source_node_key,
                "target_node_key": e.target_node_key,
                "condition_label": e.condition_label,
            }
            for e in edges
        ],
    }


def _validate_workflow_agents(db: Session, org_id: str, nodes) -> None:
    agent_ids = {n.agent_id for n in nodes if n.agent_id}
    if agent_ids:
        found = db.query(Agent.id).filter(Agent.organization_id == org_id, Agent.id.in_(agent_ids)).count()
        if found != len(agent_ids):
            raise HTTPException(status_code=403, detail="One or more assigned agents do not belong to this organization")


@router.get("")
def list_workflows(
    ctx=Depends(require_permission("workflows:read")),
    db: Session = Depends(get_db),
):
    _, org, _ = ctx
    wfs = db.query(Workflow).filter(Workflow.organization_id == org.id).order_by(Workflow.created_at.asc()).all()
    return [_serialize_workflow(db, wf) for wf in wfs]


@router.post("", status_code=status.HTTP_201_CREATED)
def create_workflow(
    payload: WorkflowCreate,
    ctx=Depends(require_permission("workflows:write")),
    db: Session = Depends(get_db),
):
    _, org, _ = ctx
    _validate_workflow_agents(db, org.id, payload.nodes)
    wf = Workflow(
        organization_id=org.id,
        name=payload.name.strip(),
        description=payload.description,
        version="v1.0.0",
        environment=payload.environment,
    )
    db.add(wf)
    db.flush()

    for n in payload.nodes:
        db.add(
            WorkflowNode(
                workflow_id=wf.id,
                organization_id=org.id,
                node_key=n.node_key,
                node_type=n.node_type,
                label=n.label,
                agent_id=n.agent_id,
                config=n.config,
                position_x=n.position_x,
                position_y=n.position_y,
            )
        )
    for e in payload.edges:
        db.add(
            WorkflowEdge(
                workflow_id=wf.id,
                organization_id=org.id,
                source_node_key=e.source_node_key,
                target_node_key=e.target_node_key,
                condition_label=e.condition_label,
            )
        )
    db.commit()
    db.refresh(wf)
    return _serialize_workflow(db, wf)


@router.put("/{workflow_id}")
def update_workflow(
    workflow_id: str,
    payload: WorkflowCreate,
    ctx=Depends(require_permission("workflows:write")),
    db: Session = Depends(get_db),
):
    _, org, _ = ctx
    wf = db.query(Workflow).filter(Workflow.id == workflow_id, Workflow.organization_id == org.id).first()
    if not wf:
        raise HTTPException(status_code=404, detail="Workflow not found")
    _validate_workflow_agents(db, org.id, payload.nodes)

    wf.name = payload.name.strip()
    wf.description = payload.description
    wf.environment = payload.environment
    parts = wf.version.lstrip("v").split(".")
    try:
        wf.version = f"v{parts[0]}.{int(parts[1]) + 1}.0"
    except Exception:
        wf.version = "v1.1.0"

    db.query(WorkflowNode).filter(WorkflowNode.workflow_id == wf.id).delete()
    db.query(WorkflowEdge).filter(WorkflowEdge.workflow_id == wf.id).delete()
    for n in payload.nodes:
        db.add(
            WorkflowNode(
                workflow_id=wf.id,
                organization_id=org.id,
                node_key=n.node_key,
                node_type=n.node_type,
                label=n.label,
                agent_id=n.agent_id,
                config=n.config,
                position_x=n.position_x,
                position_y=n.position_y,
            )
        )
    for e in payload.edges:
        db.add(
            WorkflowEdge(
                workflow_id=wf.id,
                organization_id=org.id,
                source_node_key=e.source_node_key,
                target_node_key=e.target_node_key,
                condition_label=e.condition_label,
            )
        )
    db.commit()
    db.refresh(wf)
    return _serialize_workflow(db, wf)


@router.post("/{workflow_id}/duplicate", status_code=status.HTTP_201_CREATED)
def duplicate_workflow(
    workflow_id: str,
    ctx=Depends(require_permission("workflows:write")),
    db: Session = Depends(get_db),
):
    _, org, _ = ctx
    src = db.query(Workflow).filter(Workflow.id == workflow_id, Workflow.organization_id == org.id).first()
    if not src:
        raise HTTPException(status_code=404, detail="Workflow not found")
    copy = Workflow(
        organization_id=org.id,
        name=f"{src.name} (Copy)",
        description=src.description,
        version="v1.0.0",
        status="active",
        environment=src.environment,
    )
    db.add(copy)
    db.flush()
    for n in db.query(WorkflowNode).filter(WorkflowNode.workflow_id == src.id).all():
        db.add(
            WorkflowNode(
                workflow_id=copy.id,
                organization_id=org.id,
                node_key=n.node_key,
                node_type=n.node_type,
                label=n.label,
                agent_id=n.agent_id,
                config=n.config,
                position_x=n.position_x,
                position_y=n.position_y,
            )
        )
    for e in db.query(WorkflowEdge).filter(WorkflowEdge.workflow_id == src.id).all():
        db.add(
            WorkflowEdge(
                workflow_id=copy.id,
                organization_id=org.id,
                source_node_key=e.source_node_key,
                target_node_key=e.target_node_key,
                condition_label=e.condition_label,
            )
        )
    db.commit()
    db.refresh(copy)
    return _serialize_workflow(db, copy)


@router.delete("/{workflow_id}")
def delete_workflow(
    workflow_id: str,
    ctx=Depends(require_permission("workflows:write")),
    db: Session = Depends(get_db),
):
    _, org, _ = ctx
    wf = db.query(Workflow).filter(Workflow.id == workflow_id, Workflow.organization_id == org.id).first()
    if not wf:
        raise HTTPException(status_code=404, detail="Workflow not found")
    db.delete(wf)
    db.commit()
    return {"status": "deleted", "id": workflow_id}


@router.post("/{workflow_id}/execute")
async def execute_workflow(
    workflow_id: str,
    payload: WorkflowExecuteRequest,
    ctx=Depends(require_permission("workflows:execute")),
    db: Session = Depends(get_db),
):
    user, org, _ = ctx
    wf = db.query(Workflow).filter(Workflow.id == workflow_id, Workflow.organization_id == org.id).first()
    if not wf:
        raise HTTPException(status_code=404, detail="Workflow not found")

    execution = await execute_langgraph_workflow(
        db=db,
        organization_id=org.id,
        workflow=wf,
        prompt=payload.prompt,
        actor_name=user.full_name,
        environment=payload.environment,
    )
    steps = (
        db.query(ExecutionStep)
        .filter(ExecutionStep.execution_id == execution.id)
        .order_by(ExecutionStep.step_order.asc())
        .all()
    )
    return {
        "execution_id": execution.id,
        "workflow_id": wf.id,
        "workflow_name": wf.name,
        "status": execution.status,
        "inference_mode": execution.inference_mode,
        "final_output": execution.final_output,
        "error_message": execution.error_message,
        "total_tokens": execution.total_tokens,
        "estimated_cost": execution.estimated_cost,
        "duration_ms": execution.duration_ms,
        "retry_count": execution.retry_count,
        "otel_trace_id": execution.otel_trace_id,
        "steps": [
            {
                "id": s.id,
                "step_order": s.step_order,
                "step_type": s.step_type,
                "title": s.title,
                "agent_name": s.agent_name,
                "status": s.status,
                "latency_ms": s.latency_ms,
                "tokens_used": s.tokens_used,
                "output_payload": s.output_payload,
            }
            for s in steps
        ],
    }


@router.get("/{workflow_id}/executions")
def list_workflow_executions(
    workflow_id: str,
    ctx=Depends(require_permission("workflows:read")),
    db: Session = Depends(get_db),
):
    _, org, _ = ctx
    execs = (
        db.query(Execution)
        .filter(Execution.workflow_id == workflow_id, Execution.organization_id == org.id)
        .order_by(Execution.created_at.desc())
        .limit(25)
        .all()
    )
    return [
        {
            "id": e.id,
            "input_prompt": e.input_prompt,
            "status": e.status,
            "duration_ms": e.duration_ms,
            "total_tokens": e.total_tokens,
            "estimated_cost": e.estimated_cost,
            "retry_count": e.retry_count,
            "created_at": e.created_at.isoformat() if e.created_at else None,
        }
        for e in execs
    ]
