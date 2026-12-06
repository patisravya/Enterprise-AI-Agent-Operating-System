import re
from typing import Any, Dict, List
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.auth import require_permission
from app.database import get_db
from app.models import (
    Agent,
    AgentTool,
    AgentVersion,
    AuditLog,
    Execution,
    ToolRegistry,
)
from app.schemas import AgentCreate, AgentExecuteRequest, AgentUpdate
from app.services.orchestrator import execute_single_agent

router = APIRouter(prefix="/api/agents", tags=["Agents"])


def _slugify(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-") or "agent"


def _bump_version(ver: str) -> str:
    parts = ver.lstrip("v").split(".")
    try:
        major, minor, patch = int(parts[0]), int(parts[1]), int(parts[2])
        return f"v{major}.{minor + 1}.0"
    except Exception:
        return "v1.1.0"


def _serialize_agent(db: Session, agent: Agent) -> Dict[str, Any]:
    exec_count = db.query(func.count(Execution.id)).filter(Execution.agent_id == agent.id).scalar() or 0
    success_count = (
        db.query(func.count(Execution.id))
        .filter(Execution.agent_id == agent.id, Execution.status == "completed")
        .scalar()
        or 0
    )
    success_rate = round((success_count / exec_count) * 100, 1) if exec_count > 0 else 100.0
    tools = (
        db.query(ToolRegistry)
        .join(AgentTool, AgentTool.tool_id == ToolRegistry.id)
        .filter(AgentTool.agent_id == agent.id)
        .all()
    )
    return {
        "id": agent.id,
        "organization_id": agent.organization_id,
        "name": agent.name,
        "slug": agent.slug,
        "description": agent.description,
        "objective": agent.objective or "",
        "agent_type": agent.agent_type,
        "version": agent.version,
        "model_provider": agent.model_provider,
        "model_name": agent.model_name,
        "system_prompt": agent.system_prompt,
        "temperature": agent.temperature,
        "max_tokens": agent.max_tokens,
        "max_execution_seconds": agent.max_execution_seconds,
        "capabilities": agent.capabilities or [],
        "context_permissions": agent.context_permissions or [],
        "status": agent.status,
        "environment": agent.environment,
        "execution_count": exec_count,
        "success_rate": success_rate,
        "tools": [{"id": t.id, "name": t.name, "protocol": t.protocol, "status": t.status} for t in tools],
        "tool_ids": [t.id for t in tools],
        "last_execution_at": agent.last_execution_at.isoformat() if agent.last_execution_at else None,
        "created_at": agent.created_at.isoformat() if agent.created_at else None,
        "updated_at": agent.updated_at.isoformat() if agent.updated_at else None,
    }


@router.get("")
def list_agents(
    ctx=Depends(require_permission("agents:read")),
    db: Session = Depends(get_db),
):
    _, org, _ = ctx
    agents = (
        db.query(Agent)
        .filter(Agent.organization_id == org.id, Agent.status != "archived")
        .order_by(Agent.created_at.asc())
        .all()
    )
    return [_serialize_agent(db, a) for a in agents]


@router.post("", status_code=status.HTTP_201_CREATED)
def create_agent(
    payload: AgentCreate,
    ctx=Depends(require_permission("agents:write")),
    db: Session = Depends(get_db),
):
    user, org, _ = ctx
    if payload.tool_ids:
        valid_count = (
            db.query(func.count(ToolRegistry.id))
            .filter(ToolRegistry.organization_id == org.id, ToolRegistry.id.in_(payload.tool_ids))
            .scalar()
            or 0
        )
        if valid_count != len(set(payload.tool_ids)):
            raise HTTPException(status_code=403, detail="One or more tools do not belong to this organization")

    agent = Agent(
        organization_id=org.id,
        name=payload.name.strip(),
        slug=_slugify(payload.name),
        description=payload.description,
        objective=payload.objective,
        agent_type=payload.agent_type,
        version="v1.0.0",
        model_provider=payload.model_provider,
        model_name=payload.model_name,
        system_prompt=payload.system_prompt,
        temperature=payload.temperature,
        max_tokens=payload.max_tokens,
        max_execution_seconds=payload.max_execution_seconds,
        capabilities=payload.capabilities,
        context_permissions=payload.context_permissions,
        environment=payload.environment,
        status="active",
    )
    db.add(agent)
    db.flush()

    for tid in payload.tool_ids:
        db.add(AgentTool(agent_id=agent.id, tool_id=tid, organization_id=org.id))

    db.add(
        AgentVersion(
            agent_id=agent.id,
            organization_id=org.id,
            version="v1.0.0",
            changelog="Initial agent registration",
            config_snapshot={
                "model_provider": payload.model_provider,
                "model_name": payload.model_name,
                "system_prompt": payload.system_prompt,
                "temperature": payload.temperature,
                "max_tokens": payload.max_tokens,
                "capabilities": payload.capabilities,
                "context_permissions": payload.context_permissions,
            },
            created_by=user.full_name,
        )
    )
    db.add(
        AuditLog(
            organization_id=org.id,
            event="Agent Registered",
            actor_user=user.full_name,
            agent_name=agent.name,
            resource=agent.name,
            action="agents:create",
            result="success",
        )
    )
    db.commit()
    db.refresh(agent)
    return _serialize_agent(db, agent)


@router.get("/{agent_id}")
def get_agent(
    agent_id: str,
    ctx=Depends(require_permission("agents:read")),
    db: Session = Depends(get_db),
):
    _, org, _ = ctx
    agent = db.query(Agent).filter(Agent.id == agent_id, Agent.organization_id == org.id).first()
    if not agent:
        raise HTTPException(status_code=404, detail="Agent not found")
    data = _serialize_agent(db, agent)
    versions = (
        db.query(AgentVersion)
        .filter(AgentVersion.agent_id == agent.id)
        .order_by(AgentVersion.created_at.desc())
        .all()
    )
    executions = (
        db.query(Execution)
        .filter(Execution.agent_id == agent.id)
        .order_by(Execution.created_at.desc())
        .limit(20)
        .all()
    )
    data["versions"] = [
        {
            "id": v.id,
            "version": v.version,
            "changelog": v.changelog,
            "config_snapshot": v.config_snapshot,
            "created_by": v.created_by,
            "created_at": v.created_at.isoformat() if v.created_at else None,
        }
        for v in versions
    ]
    data["executions"] = [
        {
            "id": e.id,
            "input_prompt": e.input_prompt,
            "status": e.status,
            "duration_ms": e.duration_ms,
            "total_tokens": e.total_tokens,
            "estimated_cost": e.estimated_cost,
            "inference_mode": e.inference_mode,
            "created_at": e.created_at.isoformat() if e.created_at else None,
        }
        for e in executions
    ]
    return data


@router.put("/{agent_id}")
def update_agent(
    agent_id: str,
    payload: AgentUpdate,
    ctx=Depends(require_permission("agents:write")),
    db: Session = Depends(get_db),
):
    user, org, _ = ctx
    agent = db.query(Agent).filter(Agent.id == agent_id, Agent.organization_id == org.id).first()
    if not agent:
        raise HTTPException(status_code=404, detail="Agent not found")

    for field in [
        "name",
        "description",
        "objective",
        "agent_type",
        "model_provider",
        "model_name",
        "system_prompt",
        "temperature",
        "max_tokens",
        "max_execution_seconds",
        "capabilities",
        "context_permissions",
        "status",
    ]:
        val = getattr(payload, field)
        if val is not None:
            setattr(agent, field, val)

    if payload.tool_ids is not None:
        if payload.tool_ids:
            valid_count = (
                db.query(func.count(ToolRegistry.id))
                .filter(ToolRegistry.organization_id == org.id, ToolRegistry.id.in_(payload.tool_ids))
                .scalar()
                or 0
            )
            if valid_count != len(set(payload.tool_ids)):
                raise HTTPException(status_code=403, detail="One or more tools do not belong to this organization")
        db.query(AgentTool).filter(AgentTool.agent_id == agent.id).delete()
        for tid in payload.tool_ids:
            db.add(AgentTool(agent_id=agent.id, tool_id=tid, organization_id=org.id))

    new_ver = _bump_version(agent.version)
    agent.version = new_ver
    db.add(
        AgentVersion(
            agent_id=agent.id,
            organization_id=org.id,
            version=new_ver,
            changelog=payload.changelog or "Configuration updated",
            config_snapshot={
                "model_provider": agent.model_provider,
                "model_name": agent.model_name,
                "system_prompt": agent.system_prompt,
                "temperature": agent.temperature,
                "max_tokens": agent.max_tokens,
                "capabilities": agent.capabilities,
                "context_permissions": agent.context_permissions,
            },
            created_by=user.full_name,
        )
    )
    db.add(
        AuditLog(
            organization_id=org.id,
            event="Agent Updated",
            actor_user=user.full_name,
            agent_name=agent.name,
            resource=f"{agent.name} ({new_ver})",
            action="agents:update",
            result="success",
        )
    )
    db.commit()
    db.refresh(agent)
    return _serialize_agent(db, agent)


@router.delete("/{agent_id}")
def delete_agent(
    agent_id: str,
    ctx=Depends(require_permission("agents:write")),
    db: Session = Depends(get_db),
):
    user, org, _ = ctx
    agent = db.query(Agent).filter(Agent.id == agent_id, Agent.organization_id == org.id).first()
    if not agent:
        raise HTTPException(status_code=404, detail="Agent not found")
    agent.status = "archived"
    db.add(
        AuditLog(
            organization_id=org.id,
            event="Agent Archived",
            actor_user=user.full_name,
            agent_name=agent.name,
            resource=agent.name,
            action="agents:delete",
            result="warning",
        )
    )
    db.commit()
    return {"status": "archived", "id": agent_id}


@router.get("/{agent_id}/versions")
def list_versions(
    agent_id: str,
    ctx=Depends(require_permission("agents:read")),
    db: Session = Depends(get_db),
):
    _, org, _ = ctx
    versions = (
        db.query(AgentVersion)
        .filter(AgentVersion.agent_id == agent_id, AgentVersion.organization_id == org.id)
        .order_by(AgentVersion.created_at.desc())
        .all()
    )
    return [
        {
            "id": v.id,
            "version": v.version,
            "changelog": v.changelog,
            "config_snapshot": v.config_snapshot,
            "created_by": v.created_by,
            "created_at": v.created_at.isoformat() if v.created_at else None,
        }
        for v in versions
    ]


@router.post("/{agent_id}/versions/{version_id}/restore")
def restore_version(
    agent_id: str,
    version_id: str,
    ctx=Depends(require_permission("agents:write")),
    db: Session = Depends(get_db),
):
    user, org, _ = ctx
    agent = db.query(Agent).filter(Agent.id == agent_id, Agent.organization_id == org.id).first()
    ver = (
        db.query(AgentVersion)
        .filter(
            AgentVersion.id == version_id,
            AgentVersion.agent_id == agent_id,
            AgentVersion.organization_id == org.id,
        )
        .first()
    )
    if not agent or not ver:
        raise HTTPException(status_code=404, detail="Agent or version not found")

    snap = ver.config_snapshot or {}
    agent.model_provider = snap.get("model_provider", agent.model_provider)
    agent.model_name = snap.get("model_name", agent.model_name)
    agent.system_prompt = snap.get("system_prompt", agent.system_prompt)
    agent.temperature = snap.get("temperature", agent.temperature)
    agent.max_tokens = snap.get("max_tokens", agent.max_tokens)
    agent.capabilities = snap.get("capabilities", agent.capabilities)
    agent.context_permissions = snap.get("context_permissions", agent.context_permissions)
    new_ver = _bump_version(agent.version)
    agent.version = new_ver

    db.add(
        AgentVersion(
            agent_id=agent.id,
            organization_id=org.id,
            version=new_ver,
            changelog=f"Restored from {ver.version}",
            config_snapshot=snap,
            created_by=user.full_name,
        )
    )
    db.commit()
    return _serialize_agent(db, agent)


@router.post("/{agent_id}/execute")
async def execute_agent(
    agent_id: str,
    payload: AgentExecuteRequest,
    ctx=Depends(require_permission("agents:execute")),
    db: Session = Depends(get_db),
):
    user, org, _ = ctx
    agent = db.query(Agent).filter(Agent.id == agent_id, Agent.organization_id == org.id).first()
    if not agent:
        raise HTTPException(status_code=404, detail="Agent not found")

    execution = await execute_single_agent(
        db=db,
        organization_id=org.id,
        agent=agent,
        prompt=payload.prompt,
        actor_name=user.full_name,
        collection_ids=payload.collection_ids,
        use_tools=payload.use_tools,
        environment=payload.environment,
    )
    return {
        "execution_id": execution.id,
        "agent_id": agent.id,
        "agent_name": agent.name,
        "status": execution.status,
        "inference_mode": execution.inference_mode,
        "final_output": execution.final_output,
        "error_message": execution.error_message,
        "input_tokens": execution.input_tokens,
        "output_tokens": execution.output_tokens,
        "total_tokens": execution.total_tokens,
        "estimated_cost": execution.estimated_cost,
        "duration_ms": execution.duration_ms,
        "otel_trace_id": execution.otel_trace_id,
    }
