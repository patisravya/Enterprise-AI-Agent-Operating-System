import hashlib
import secrets
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.auth import ROLE_PERMISSIONS, require_permission
from app.config import get_settings
from app.database import get_db
from app.models import (
    ApiKey,
    ApprovalRequest,
    AuditLog,
    Execution,
    ModelPricing,
    Notification,
    OrganizationMember,
    SecurityEvent,
    SecurityPolicy,
    User,
    Workflow,
)
from app.schemas import ApiKeyCreate, ApprovalDecisionRequest, ModelPricingUpdate, SecurityPolicyCreate
from app.services.orchestrator import execute_langgraph_workflow

router = APIRouter(prefix="/api", tags=["Governance & Settings"])
settings = get_settings()


@router.get("/governance/summary")
def governance_summary(
    ctx=Depends(require_permission("governance:read")),
    db: Session = Depends(get_db),
):
    _, org, _ = ctx
    active_policies = (
        db.query(func.count(SecurityPolicy.id))
        .filter(SecurityPolicy.organization_id == org.id, SecurityPolicy.is_enabled == True)
        .scalar()
        or 0
    )
    pending_approvals = (
        db.query(func.count(ApprovalRequest.id))
        .filter(ApprovalRequest.organization_id == org.id, ApprovalRequest.status == "pending")
        .scalar()
        or 0
    )
    blocked_actions = (
        db.query(func.count(AuditLog.id))
        .filter(AuditLog.organization_id == org.id, AuditLog.result == "blocked")
        .scalar()
        or 0
    )
    security_events = (
        db.query(func.count(SecurityEvent.id))
        .filter(SecurityEvent.organization_id == org.id)
        .scalar()
        or 0
    )
    return {
        "active_policies": active_policies,
        "pending_approvals": pending_approvals,
        "blocked_actions": blocked_actions,
        "security_events": security_events,
    }


@router.get("/governance/policies")
def list_policies(
    ctx=Depends(require_permission("governance:read")),
    db: Session = Depends(get_db),
):
    _, org, _ = ctx
    policies = db.query(SecurityPolicy).filter(SecurityPolicy.organization_id == org.id).all()
    return [
        {
            "id": p.id,
            "name": p.name,
            "description": p.description,
            "policy_type": p.policy_type,
            "enforcement": p.enforcement,
            "rules_json": p.rules_json,
            "is_enabled": p.is_enabled,
            "created_at": p.created_at.isoformat() if p.created_at else None,
        }
        for p in policies
    ]


@router.post("/governance/policies", status_code=status.HTTP_201_CREATED)
def create_policy(
    payload: SecurityPolicyCreate,
    ctx=Depends(require_permission("governance:write")),
    db: Session = Depends(get_db),
):
    user, org, _ = ctx
    pol = SecurityPolicy(
        organization_id=org.id,
        name=payload.name,
        description=payload.description,
        policy_type=payload.policy_type,
        enforcement=payload.enforcement,
        rules_json=payload.rules_json,
        is_enabled=True,
    )
    db.add(pol)
    db.add(
        AuditLog(
            organization_id=org.id,
            event="Policy Created",
            actor_user=user.full_name,
            agent_name="-",
            resource=pol.name,
            action="governance:policy_create",
            result="success",
        )
    )
    db.commit()
    db.refresh(pol)
    return {"id": pol.id, "name": pol.name, "is_enabled": pol.is_enabled}


@router.post("/governance/policies/{policy_id}/toggle")
def toggle_policy(
    policy_id: str,
    ctx=Depends(require_permission("governance:write")),
    db: Session = Depends(get_db),
):
    user, org, _ = ctx
    pol = db.query(SecurityPolicy).filter(SecurityPolicy.id == policy_id, SecurityPolicy.organization_id == org.id).first()
    if not pol:
        raise HTTPException(status_code=404, detail="Policy not found")
    pol.is_enabled = not pol.is_enabled
    db.add(
        AuditLog(
            organization_id=org.id,
            event="Policy Toggled",
            actor_user=user.full_name,
            agent_name="-",
            resource=pol.name,
            action="governance:policy_toggle",
            result="success" if pol.is_enabled else "warning",
            details={"enabled": pol.is_enabled},
        )
    )
    db.commit()
    return {"id": pol.id, "is_enabled": pol.is_enabled}


@router.get("/governance/approvals")
def list_approvals(
    ctx=Depends(require_permission("governance:read")),
    db: Session = Depends(get_db),
):
    _, org, _ = ctx
    rows = (
        db.query(ApprovalRequest)
        .filter(ApprovalRequest.organization_id == org.id)
        .order_by(ApprovalRequest.created_at.desc())
        .all()
    )
    return [
        {
            "id": r.id,
            "execution_id": r.execution_id,
            "agent_id": r.agent_id,
            "agent_name": r.agent_name,
            "requested_action": r.requested_action,
            "tool_name": r.tool_name,
            "payload_preview": r.payload_preview,
            "risk_level": r.risk_level,
            "requested_by": r.requested_by,
            "status": r.status,
            "reviewer_name": r.reviewer_name,
            "reviewer_note": r.reviewer_note,
            "created_at": r.created_at.isoformat() if r.created_at else None,
            "resolved_at": r.resolved_at.isoformat() if r.resolved_at else None,
        }
        for r in rows
    ]


@router.post("/governance/approvals/{approval_id}/approve")
async def approve_request(
    approval_id: str,
    payload: ApprovalDecisionRequest,
    ctx=Depends(require_permission("governance:approve")),
    db: Session = Depends(get_db),
):
    user, org, _ = ctx
    req = (
        db.query(ApprovalRequest)
        .filter(ApprovalRequest.id == approval_id, ApprovalRequest.organization_id == org.id)
        .first()
    )
    if not req:
        raise HTTPException(status_code=404, detail="Approval request not found")
    if req.status != "pending":
        raise HTTPException(status_code=400, detail=f"Request is already {req.status}")

    req.status = "approved"
    req.reviewer_name = user.full_name
    req.reviewer_note = payload.note or "Approved via Governance Center"
    req.resolved_at = datetime.now(timezone.utc)

    db.add(
        AuditLog(
            organization_id=org.id,
            event="Approval Granted",
            actor_user=user.full_name,
            agent_name=req.agent_name,
            resource=req.tool_name or req.requested_action,
            action="governance:approve",
            result="success",
            details={"approval_id": req.id, "note": req.reviewer_note},
        )
    )
    db.commit()

    resumed_execution = None
    if req.execution_id:
        exe = db.query(Execution).filter(Execution.id == req.execution_id).first()
        if exe and exe.status == "awaiting_approval" and exe.workflow_id:
            wf = db.query(Workflow).filter(Workflow.id == exe.workflow_id).first()
            if wf:
                resumed = await execute_langgraph_workflow(
                    db=db,
                    organization_id=org.id,
                    workflow=wf,
                    prompt=exe.input_prompt,
                    actor_name=user.full_name,
                    environment=exe.environment,
                    approved_override=True,
                    existing_execution=exe,
                )
                resumed_execution = {"id": resumed.id, "status": resumed.status}

    return {"id": req.id, "status": req.status, "resumed_execution": resumed_execution}


@router.post("/governance/approvals/{approval_id}/reject")
def reject_request(
    approval_id: str,
    payload: ApprovalDecisionRequest,
    ctx=Depends(require_permission("governance:approve")),
    db: Session = Depends(get_db),
):
    user, org, _ = ctx
    req = (
        db.query(ApprovalRequest)
        .filter(ApprovalRequest.id == approval_id, ApprovalRequest.organization_id == org.id)
        .first()
    )
    if not req:
        raise HTTPException(status_code=404, detail="Approval request not found")
    if req.status != "pending":
        raise HTTPException(status_code=400, detail=f"Request is already {req.status}")

    req.status = "rejected"
    req.reviewer_name = user.full_name
    req.reviewer_note = payload.note or "Rejected by Governance reviewer"
    req.resolved_at = datetime.now(timezone.utc)

    if req.execution_id:
        exe = db.query(Execution).filter(Execution.id == req.execution_id).first()
        if exe and exe.status == "awaiting_approval":
            exe.status = "cancelled"
            exe.error_message = f"Rejected by {user.full_name}: {req.reviewer_note}"

    db.add(
        AuditLog(
            organization_id=org.id,
            event="Approval Rejected",
            actor_user=user.full_name,
            agent_name=req.agent_name,
            resource=req.tool_name or req.requested_action,
            action="governance:reject",
            result="blocked",
            details={"approval_id": req.id, "note": req.reviewer_note},
        )
    )
    db.commit()
    return {"id": req.id, "status": req.status}


@router.get("/governance/audit-logs")
def list_audit_logs(
    ctx=Depends(require_permission("governance:read")),
    db: Session = Depends(get_db),
):
    _, org, _ = ctx
    logs = (
        db.query(AuditLog)
        .filter(AuditLog.organization_id == org.id)
        .order_by(AuditLog.created_at.desc())
        .limit(100)
        .all()
    )
    return [
        {
            "id": l.id,
            "event": l.event,
            "actor_user": l.actor_user,
            "agent_name": l.agent_name,
            "resource": l.resource,
            "action": l.action,
            "result": l.result,
            "details": l.details,
            "created_at": l.created_at.isoformat() if l.created_at else None,
        }
        for l in logs
    ]


@router.get("/governance/security-events")
def list_security_events(
    ctx=Depends(require_permission("governance:read")),
    db: Session = Depends(get_db),
):
    _, org, _ = ctx
    events = (
        db.query(SecurityEvent)
        .filter(SecurityEvent.organization_id == org.id)
        .order_by(SecurityEvent.created_at.desc())
        .limit(50)
        .all()
    )
    return [
        {
            "id": e.id,
            "severity": e.severity,
            "event_type": e.event_type,
            "agent_name": e.agent_name,
            "resource": e.resource,
            "description": e.description,
            "status": e.status,
            "created_at": e.created_at.isoformat() if e.created_at else None,
        }
        for e in events
    ]


# ---------- Settings, Team, API Keys, Pricing, Notifications ----------

@router.get("/settings/summary")
def settings_summary(
    ctx=Depends(require_permission("analytics:read")),
    db: Session = Depends(get_db),
):
    _, org, _ = ctx
    members = (
        db.query(OrganizationMember, User)
        .join(User, OrganizationMember.user_id == User.id)
        .filter(OrganizationMember.organization_id == org.id)
        .all()
    )
    keys = db.query(ApiKey).filter(ApiKey.organization_id == org.id).order_by(ApiKey.created_at.desc()).all()
    pricing = db.query(ModelPricing).filter(ModelPricing.organization_id == org.id).all()

    return {
        "organization": {
            "id": org.id,
            "name": org.name,
            "slug": org.slug,
            "plan": org.plan,
            "environment": org.environment,
        },
        "team_members": [
            {
                "id": m.id,
                "user_id": u.id,
                "full_name": u.full_name,
                "email": u.email,
                "avatar_initials": u.avatar_initials,
                "role_name": m.role_name,
                "status": m.status,
                "joined_at": m.joined_at.isoformat() if m.joined_at else None,
            }
            for m, u in members
        ],
        "roles": [
            {"name": role, "permissions": sorted(list(perms))}
            for role, perms in ROLE_PERMISSIONS.items()
        ],
        "api_keys": [
            {
                "id": k.id,
                "name": k.name,
                "masked_key": f"{k.key_prefix}••••••••••••••••",
                "scope": k.scope,
                "created_by": k.created_by,
                "created_at": k.created_at.isoformat() if k.created_at else None,
            }
            for k in keys
        ],
        "providers": [
            {
                "name": "NVIDIA AI Endpoints (NIM)",
                "base_url": settings.nvidia_base_url,
                "default_model": settings.nvidia_default_model,
                "configured": settings.nvidia_configured,
                "mode": "Live API" if settings.nvidia_configured else "Demo Mode (NVIDIA_API_KEY unset)",
            }
        ],
        "model_pricing": [
            {
                "id": p.id,
                "provider": p.provider,
                "model_name": p.model_name,
                "input_cost_per_1k": p.input_cost_per_1k,
                "output_cost_per_1k": p.output_cost_per_1k,
                "currency": p.currency,
            }
            for p in pricing
        ],
    }


@router.post("/settings/api-keys", status_code=status.HTTP_201_CREATED)
def create_api_key(
    payload: ApiKeyCreate,
    ctx=Depends(require_permission("settings:write")),
    db: Session = Depends(get_db),
):
    user, org, _ = ctx
    raw_secret = f"ctx_live_{secrets.token_urlsafe(24)}"
    prefix = raw_secret[:14]
    key_hash = hashlib.sha256(raw_secret.encode("utf-8")).hexdigest()

    record = ApiKey(
        organization_id=org.id,
        name=payload.name,
        key_prefix=prefix,
        key_hash=key_hash,
        scope=payload.scope,
        created_by=user.full_name,
    )
    db.add(record)
    db.add(
        AuditLog(
            organization_id=org.id,
            event="API Key Created",
            actor_user=user.full_name,
            agent_name="-",
            resource=payload.name,
            action="settings:api_key_create",
            result="success",
        )
    )
    db.commit()
    db.refresh(record)
    return {
        "id": record.id,
        "name": record.name,
        "secret_once": raw_secret,
        "masked_key": f"{prefix}••••••••••••••••",
        "scope": record.scope,
    }


@router.delete("/settings/api-keys/{key_id}")
def revoke_api_key(
    key_id: str,
    ctx=Depends(require_permission("settings:write")),
    db: Session = Depends(get_db),
):
    user, org, _ = ctx
    record = db.query(ApiKey).filter(ApiKey.id == key_id, ApiKey.organization_id == org.id).first()
    if not record:
        raise HTTPException(status_code=404, detail="API Key not found")
    db.delete(record)
    db.add(
        AuditLog(
            organization_id=org.id,
            event="API Key Revoked",
            actor_user=user.full_name,
            agent_name="-",
            resource=record.name,
            action="settings:api_key_revoke",
            result="warning",
        )
    )
    db.commit()
    return {"status": "revoked", "id": key_id}


@router.put("/settings/pricing")
def upsert_model_pricing(
    payload: ModelPricingUpdate,
    ctx=Depends(require_permission("settings:write")),
    db: Session = Depends(get_db),
):
    _, org, _ = ctx
    row = (
        db.query(ModelPricing)
        .filter(
            ModelPricing.organization_id == org.id,
            ModelPricing.model_name == payload.model_name,
        )
        .first()
    )
    if row:
        row.input_cost_per_1k = payload.input_cost_per_1k
        row.output_cost_per_1k = payload.output_cost_per_1k
    else:
        row = ModelPricing(
            organization_id=org.id,
            provider=payload.provider,
            model_name=payload.model_name,
            input_cost_per_1k=payload.input_cost_per_1k,
            output_cost_per_1k=payload.output_cost_per_1k,
        )
        db.add(row)
    db.commit()
    return {"status": "updated", "model_name": payload.model_name}


@router.get("/notifications")
def list_notifications(
    ctx=Depends(require_permission("analytics:read")),
    db: Session = Depends(get_db),
):
    _, org, _ = ctx
    notes = (
        db.query(Notification)
        .filter(Notification.organization_id == org.id)
        .order_by(Notification.created_at.desc())
        .limit(15)
        .all()
    )
    return [
        {
            "id": n.id,
            "title": n.title,
            "message": n.message,
            "severity": n.severity,
            "is_read": n.is_read,
            "link_path": n.link_path,
            "created_at": n.created_at.isoformat() if n.created_at else None,
        }
        for n in notes
    ]


@router.post("/notifications/read-all")
def mark_notifications_read(
    ctx=Depends(require_permission("analytics:read")),
    db: Session = Depends(get_db),
):
    _, org, _ = ctx
    db.query(Notification).filter(Notification.organization_id == org.id).update({"is_read": True})
    db.commit()
    return {"status": "ok"}
