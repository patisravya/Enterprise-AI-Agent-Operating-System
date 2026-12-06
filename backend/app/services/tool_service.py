import ast
import ipaddress
import operator
import time
from datetime import datetime, timezone
from typing import Any, Dict, Optional
from urllib.parse import urlparse
from sqlalchemy.orm import Session

from app.models import (
    Agent,
    AgentTool,
    ApprovalRequest,
    AuditLog,
    Notification,
    SecurityEvent,
    ToolExecution,
    ToolRegistry,
)
from app.services.vector_service import retrieve_context

_SAFE_OPS = {
    ast.Add: operator.add,
    ast.Sub: operator.sub,
    ast.Mult: operator.mul,
    ast.Div: operator.truediv,
    ast.Pow: operator.pow,
    ast.USub: operator.neg,
}


def _safe_eval_expr(node: ast.AST) -> float:
    if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)):
        return float(node.value)
    if isinstance(node, ast.BinOp) and type(node.op) in _SAFE_OPS:
        return _SAFE_OPS[type(node.op)](_safe_eval_expr(node.left), _safe_eval_expr(node.right))
    if isinstance(node, ast.UnaryOp) and type(node.op) in _SAFE_OPS:
        return _SAFE_OPS[type(node.op)](_safe_eval_expr(node.operand))
    raise ValueError("Unsupported arithmetic expression")


def validate_tool_endpoint(protocol: str, endpoint_url: str) -> Optional[str]:
    """Prevent SSRF and unsafe URI schemes on REST / MCP tool connectors."""
    if not endpoint_url:
        return None
    parsed = urlparse(endpoint_url)
    allowed_schemes = {"internal", "postgres", "mcp", "https", "http"}
    if parsed.scheme and parsed.scheme.lower() not in allowed_schemes:
        return f"Blocked unsafe endpoint scheme: '{parsed.scheme}'"
    host = (parsed.hostname or "").lower()
    if host in {"169.254.169.254", "metadata.google.internal"}:
        return f"Blocked cloud metadata SSRF target: '{host}'"
    try:
        ip = ipaddress.ip_address(host)
        if ip.is_link_local or ip.is_multicast:
            return f"Blocked restricted network IP target: '{host}'"
    except ValueError:
        pass
    return None


def validate_tool_input(schema: Dict[str, Any], payload: Dict[str, Any]) -> Optional[str]:
    required = schema.get("required", [])
    for key in required:
        if key not in payload or payload[key] in (None, ""):
            return f"Missing required input field: '{key}'"
    return None


def execute_registered_tool(
    db: Session,
    organization_id: str,
    tool: ToolRegistry,
    input_data: Dict[str, Any],
    agent: Optional[Agent] = None,
    execution_id: Optional[str] = None,
    actor_name: str = "Sravya",
) -> Dict[str, Any]:
    started = time.perf_counter()

    # 1. Endpoint SSRF & Safety Check
    ssrf_err = validate_tool_endpoint(tool.protocol, tool.endpoint_url)
    if ssrf_err:
        db.add(
            SecurityEvent(
                organization_id=organization_id,
                severity="critical",
                event_type="Unsafe Tool Endpoint Blocked",
                agent_name=agent.name if agent else "Operator",
                resource=tool.name,
                description=ssrf_err,
                status="blocked",
            )
        )
        db.commit()
        return {"status": "blocked", "tool_name": tool.name, "error": ssrf_err, "duration_ms": 5}

    # 2. Agent-Tool Authorization Check
    if agent is not None:
        assigned = (
            db.query(AgentTool)
            .filter(
                AgentTool.organization_id == organization_id,
                AgentTool.agent_id == agent.id,
                AgentTool.tool_id == tool.id,
            )
            .first()
        )
        if not assigned:
            duration_ms = int((time.perf_counter() - started) * 1000)
            db.add(
                ToolExecution(
                    organization_id=organization_id,
                    tool_id=tool.id,
                    agent_id=agent.id,
                    execution_id=execution_id,
                    input_data=input_data,
                    output_data={"error": "Agent not authorized to invoke this tool"},
                    status="blocked",
                    duration_ms=duration_ms,
                )
            )
            db.add(
                SecurityEvent(
                    organization_id=organization_id,
                    severity="high",
                    event_type="Unauthorized Tool Execution Blocked",
                    agent_name=agent.name,
                    resource=f"Tool: {tool.name}",
                    description=f"Agent '{agent.name}' attempted to execute '{tool.name}' without tool assignment.",
                    status="blocked",
                )
            )
            db.add(
                AuditLog(
                    organization_id=organization_id,
                    event="Tool Execution Blocked",
                    actor_user=actor_name,
                    agent_name=agent.name,
                    resource=tool.name,
                    action="tool:execute",
                    result="blocked",
                    details={"input": input_data},
                )
            )
            db.commit()
            return {
                "status": "blocked",
                "tool_name": tool.name,
                "error": f"Agent '{agent.name}' is not authorized to invoke '{tool.name}'.",
                "duration_ms": duration_ms,
            }

    # 3. Input Schema Validation
    err = validate_tool_input(tool.input_schema or {}, input_data)
    if err:
        duration_ms = int((time.perf_counter() - started) * 1000)
        return {"status": "failed", "tool_name": tool.name, "error": err, "duration_ms": duration_ms}

    # 4. Human-in-the-Loop Approval Gate for Sensitive Tools
    if tool.requires_approval and not input_data.get("_approved_override"):
        approval = ApprovalRequest(
            organization_id=organization_id,
            execution_id=execution_id,
            agent_id=agent.id if agent else None,
            agent_name=agent.name if agent else "Operator",
            requested_action=f"Execute sensitive tool '{tool.name}'",
            tool_name=tool.name,
            payload_preview=input_data,
            risk_level="high",
            requested_by=actor_name,
            status="pending",
        )
        db.add(approval)
        db.add(
            Notification(
                organization_id=organization_id,
                title=f"Approval Required: {tool.name}",
                message=f"{approval.agent_name} requested execution of {tool.name}.",
                severity="warning",
                link_path="/governance",
            )
        )
        db.add(
            AuditLog(
                organization_id=organization_id,
                event="Approval Gate Triggered",
                actor_user=actor_name,
                agent_name=approval.agent_name,
                resource=tool.name,
                action="tool:approval_required",
                result="warning",
                details={"payload": input_data},
            )
        )
        db.commit()
        db.refresh(approval)
        duration_ms = int((time.perf_counter() - started) * 1000)
        return {
            "status": "pending_approval",
            "tool_name": tool.name,
            "approval_id": approval.id,
            "message": f"Execution paused: '{tool.name}' requires human approval in Governance Center.",
            "duration_ms": duration_ms,
        }

    # 5. Execute Tool Logic
    slug = tool.slug.lower()
    output: Dict[str, Any] = {}
    if "calculator" in slug:
        expr = str(input_data.get("expression", "0"))
        try:
            tree = ast.parse(expr, mode="eval")
            val = _safe_eval_expr(tree.body)
            output = {"expression": expr, "result": round(val, 6)}
        except Exception as exc:
            output = {"expression": expr, "error": f"Invalid expression: {exc}"}
    elif "document" in slug or "search" in slug:
        q = str(input_data.get("query", "company policy"))
        res = retrieve_context(
            db,
            organization_id,
            query=q,
            mode="hybrid",
            agent_id=agent.id if agent else None,
            top_k=int(input_data.get("top_k", 3)),
            actor_name=actor_name,
        )
        output = {
            "query": q,
            "matches": [
                {
                    "document": r["document_title"],
                    "page": r.get("page_number", 1),
                    "score": r["score"],
                    "excerpt": r["content"][:220],
                }
                for r in res["results"]
            ],
            "access_denied": res["access_denied"],
        }
    elif "crm" in slug:
        account = str(input_data.get("account_name", "GlobalFin Corp"))
        output = {
            "account": account,
            "tier": "Enterprise Plus",
            "arr_usd": 480000,
            "renewal_date": "2027-02-15",
            "health_score": 92,
            "owner": "Elena Vance (VP Sales)",
        }
    elif "database" in slug:
        sql_hint = str(input_data.get("query", "SELECT department, headcount FROM org_summary"))
        output = {
            "simulated_query": sql_hint,
            "rows": [
                {"department": "Engineering", "headcount": 142, "q4_budget_utilization": "88.4%"},
                {"department": "Sales & GTM", "headcount": 64, "q4_budget_utilization": "94.1%"},
                {"department": "People & HR", "headcount": 18, "q4_budget_utilization": "81.0%"},
            ],
            "row_count": 3,
        }
    elif "mcp" in slug or tool.protocol == "mcp":
        output = {
            "mcp_server": tool.endpoint_url or "mcp://internal.acmetech.local/context-bridge",
            "jsonrpc": "2.0",
            "tool_invoked": tool.name,
            "capabilities": ["context.read", "policy.verify", "ticket.lookup"],
            "result": {"verified": True, "payload_echo": input_data},
        }
    elif "financial" in slug or "disbursement" in slug:
        output = {
            "mode": "SAFE_SIMULATION",
            "notice": "Simulated financial control check completed after human approval.",
            "amount_usd": input_data.get("amount_usd", 0),
            "cost_center": input_data.get("cost_center", "FIN-OPS"),
            "status": "approved_simulation_logged",
        }
    else:
        output = {
            "connector": tool.protocol.upper(),
            "endpoint": tool.endpoint_url or "internal://connector",
            "status_code": 200,
            "echo": input_data,
        }

    duration_ms = max(int((time.perf_counter() - started) * 1000), 14)
    tool.last_executed_at = datetime.now(timezone.utc)
    db.add(
        ToolExecution(
            organization_id=organization_id,
            tool_id=tool.id,
            agent_id=agent.id if agent else None,
            execution_id=execution_id,
            input_data=input_data,
            output_data=output,
            status="success",
            duration_ms=duration_ms,
        )
    )
    db.add(
        AuditLog(
            organization_id=organization_id,
            event="Tool Executed",
            actor_user=actor_name,
            agent_name=agent.name if agent else "Operator",
            resource=tool.name,
            action="tool:execute",
            result="success",
            details={"duration_ms": duration_ms},
        )
    )
    db.commit()

    return {
        "status": "success",
        "tool_name": tool.name,
        "output": output,
        "duration_ms": duration_ms,
    }
