import re
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.auth import require_permission
from app.database import get_db
from app.models import Agent, AgentTool, AuditLog, ToolExecution, ToolRegistry
from app.schemas import ToolCreate, ToolExecuteRequest
from app.services.tool_service import execute_registered_tool, validate_tool_endpoint

router = APIRouter(prefix="/api/tools", tags=["Tool Registry"])


def _slugify(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-") or "tool"


@router.get("")
def list_tools(
    ctx=Depends(require_permission("tools:read")),
    db: Session = Depends(get_db),
):
    _, org, _ = ctx
    tools = db.query(ToolRegistry).filter(ToolRegistry.organization_id == org.id).order_by(ToolRegistry.created_at.asc()).all()
    counts = dict(
        db.query(AgentTool.tool_id, func.count(AgentTool.id))
        .filter(AgentTool.organization_id == org.id)
        .group_by(AgentTool.tool_id)
        .all()
    )
    return [
        {
            "id": t.id,
            "name": t.name,
            "slug": t.slug,
            "category": t.category,
            "description": t.description,
            "protocol": t.protocol,
            "endpoint_url": t.endpoint_url,
            "input_schema": t.input_schema or {},
            "output_schema": t.output_schema or {},
            "auth_config": t.auth_config or {},
            "required_permission": t.required_permission,
            "requires_approval": t.requires_approval,
            "timeout_seconds": t.timeout_seconds,
            "status": t.status,
            "assigned_agents_count": counts.get(t.id, 0),
            "last_executed_at": t.last_executed_at.isoformat() if t.last_executed_at else None,
        }
        for t in tools
    ]


@router.post("", status_code=status.HTTP_201_CREATED)
def create_tool(
    payload: ToolCreate,
    ctx=Depends(require_permission("tools:write")),
    db: Session = Depends(get_db),
):
    user, org, _ = ctx
    err = validate_tool_endpoint(payload.protocol, payload.endpoint_url)
    if err:
        raise HTTPException(status_code=400, detail=err)
    tool = ToolRegistry(
        organization_id=org.id,
        name=payload.name.strip(),
        slug=_slugify(payload.name),
        category=payload.category,
        description=payload.description,
        protocol=payload.protocol,
        endpoint_url=payload.endpoint_url,
        input_schema=payload.input_schema,
        output_schema=payload.output_schema,
        auth_config={"type": payload.auth_config.get("type", "bearer"), "configured": True},
        required_permission=payload.required_permission,
        requires_approval=payload.requires_approval,
        timeout_seconds=payload.timeout_seconds,
        status="connected",
    )
    db.add(tool)
    db.add(
        AuditLog(
            organization_id=org.id,
            event="Tool Registered",
            actor_user=user.full_name,
            agent_name="-",
            resource=tool.name,
            action="tools:create",
            result="success",
        )
    )
    db.commit()
    db.refresh(tool)
    return {
        "id": tool.id,
        "name": tool.name,
        "slug": tool.slug,
        "category": tool.category,
        "protocol": tool.protocol,
        "status": tool.status,
    }


@router.put("/{tool_id}")
def update_tool(
    tool_id: str,
    payload: ToolCreate,
    ctx=Depends(require_permission("tools:write")),
    db: Session = Depends(get_db),
):
    user, org, _ = ctx
    tool = db.query(ToolRegistry).filter(ToolRegistry.id == tool_id, ToolRegistry.organization_id == org.id).first()
    if not tool:
        raise HTTPException(status_code=404, detail="Tool not found")
    err = validate_tool_endpoint(payload.protocol, payload.endpoint_url)
    if err:
        raise HTTPException(status_code=400, detail=err)
    tool.name = payload.name.strip()
    tool.category = payload.category
    tool.description = payload.description
    tool.protocol = payload.protocol
    tool.endpoint_url = payload.endpoint_url
    tool.input_schema = payload.input_schema
    tool.output_schema = payload.output_schema
    tool.required_permission = payload.required_permission
    tool.requires_approval = payload.requires_approval
    tool.timeout_seconds = payload.timeout_seconds
    db.add(
        AuditLog(
            organization_id=org.id,
            event="Tool Updated",
            actor_user=user.full_name,
            agent_name="-",
            resource=tool.name,
            action="tools:update",
            result="success",
        )
    )
    db.commit()
    return {"id": tool.id, "name": tool.name, "status": tool.status}


@router.post("/{tool_id}/discover-mcp")
def discover_mcp_capabilities(
    tool_id: str,
    ctx=Depends(require_permission("tools:read")),
    db: Session = Depends(get_db),
):
    _, org, _ = ctx
    tool = db.query(ToolRegistry).filter(ToolRegistry.id == tool_id, ToolRegistry.organization_id == org.id).first()
    if not tool:
        raise HTTPException(status_code=404, detail="Tool not found")
    return {
        "tool_id": tool.id,
        "endpoint": tool.endpoint_url,
        "protocol": tool.protocol,
        "jsonrpc": "2.0",
        "discovered_capabilities": [
            {"name": "context.read", "description": "Read authorized enterprise context chunks"},
            {"name": "policy.verify", "description": "Verify policy compliance against guidelines"},
            {"name": "ticket.lookup", "description": "Fetch support/governance ticket state"},
        ],
    }


@router.post("/{tool_id}/execute")
def execute_tool(
    tool_id: str,
    payload: ToolExecuteRequest,
    ctx=Depends(require_permission("tools:execute")),
    db: Session = Depends(get_db),
):
    user, org, _ = ctx
    tool = db.query(ToolRegistry).filter(ToolRegistry.id == tool_id, ToolRegistry.organization_id == org.id).first()
    if not tool:
        raise HTTPException(status_code=404, detail="Tool not found")

    agent = None
    if payload.agent_id:
        agent = db.query(Agent).filter(Agent.id == payload.agent_id, Agent.organization_id == org.id).first()
        if not agent:
            raise HTTPException(status_code=403, detail="Agent does not belong to this organization")

    return execute_registered_tool(
        db=db,
        organization_id=org.id,
        tool=tool,
        input_data=payload.input_data,
        agent=agent,
        actor_name=user.full_name,
    )


@router.get("/{tool_id}/logs")
def tool_logs(
    tool_id: str,
    ctx=Depends(require_permission("tools:read")),
    db: Session = Depends(get_db),
):
    _, org, _ = ctx
    tool = db.query(ToolRegistry).filter(ToolRegistry.id == tool_id, ToolRegistry.organization_id == org.id).first()
    if not tool:
        raise HTTPException(status_code=404, detail="Tool not found")
    logs = (
        db.query(ToolExecution)
        .filter(ToolExecution.tool_id == tool_id, ToolExecution.organization_id == org.id)
        .order_by(ToolExecution.created_at.desc())
        .limit(30)
        .all()
    )
    agents = {a.id: a.name for a in db.query(Agent).filter(Agent.organization_id == org.id).all()}
    return [
        {
            "id": l.id,
            "agent_id": l.agent_id,
            "agent_name": agents.get(l.agent_id, "Direct Operator"),
            "status": l.status,
            "duration_ms": l.duration_ms,
            "input_data": l.input_data,
            "output_data": l.output_data,
            "created_at": l.created_at.isoformat() if l.created_at else None,
        }
        for l in logs
    ]
