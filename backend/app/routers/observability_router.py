from datetime import datetime, timedelta, timezone
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.auth import require_permission
from app.database import get_db
from app.models import (
    Agent,
    Document,
    EvaluationCase,
    EvaluationDataset,
    EvaluationResult,
    EvaluationRun,
    Execution,
    ExecutionStep,
    ModelUsage,
    Workflow,
)
from app.schemas import EvaluationDatasetCreate, EvaluationRunRequest
from app.services.eval_service import run_evaluation

router = APIRouter(prefix="/api", tags=["Observability & Analytics"])


# ---------- Execution Traces ----------

@router.get("/traces")
def list_traces(
    agent_id: Optional[str] = Query(default=None),
    workflow_id: Optional[str] = Query(default=None),
    status_filter: Optional[str] = Query(default=None, alias="status"),
    model: Optional[str] = Query(default=None),
    days: int = Query(default=30, ge=1, le=365),
    limit: int = Query(default=50, ge=1, le=200),
    ctx=Depends(require_permission("traces:read")),
    db: Session = Depends(get_db),
):
    _, org, _ = ctx
    since = datetime.now(timezone.utc) - timedelta(days=days)
    agents = {a.id: a.name for a in db.query(Agent).filter(Agent.organization_id == org.id).all()}
    workflows = {w.id: w.name for w in db.query(Workflow).filter(Workflow.organization_id == org.id).all()}

    q = db.query(Execution).filter(Execution.organization_id == org.id, Execution.created_at >= since)
    if agent_id:
        q = q.filter(Execution.agent_id == agent_id)
    if workflow_id:
        q = q.filter(Execution.workflow_id == workflow_id)
    if status_filter:
        q = q.filter(Execution.status == status_filter)
    if model:
        q = q.filter(Execution.model_name == model)

    rows = q.order_by(Execution.created_at.desc()).limit(limit).all()

    total_traces = db.query(func.count(Execution.id)).filter(Execution.organization_id == org.id).scalar() or 0
    filtered_total = q.count()
    success_traces = (
        db.query(func.count(Execution.id))
        .filter(Execution.organization_id == org.id, Execution.status == "completed")
        .scalar()
        or 0
    )
    failed_traces = (
        db.query(func.count(Execution.id))
        .filter(Execution.organization_id == org.id, Execution.status == "failed")
        .scalar()
        or 0
    )
    avg_latency = (
        db.query(func.avg(Execution.duration_ms))
        .filter(Execution.organization_id == org.id)
        .scalar()
        or 0
    )

    return {
        "metrics": {
            "total_traces": total_traces,
            "filtered_total": filtered_total,
            "successful_executions": success_traces,
            "failed_executions": failed_traces,
            "avg_latency_ms": int(avg_latency),
        },
        "traces": [
            {
                "id": e.id,
                "agent_id": e.agent_id,
                "agent_name": agents.get(e.agent_id, "Multi-Agent Orchestrator"),
                "workflow_id": e.workflow_id,
                "workflow_name": workflows.get(e.workflow_id, "Direct Agent Run"),
                "model_name": e.model_name,
                "inference_mode": e.inference_mode,
                "status": e.status,
                "duration_ms": e.duration_ms,
                "input_tokens": e.input_tokens,
                "output_tokens": e.output_tokens,
                "total_tokens": e.total_tokens,
                "estimated_cost": e.estimated_cost,
                "input_prompt": e.input_prompt,
                "otel_trace_id": e.otel_trace_id,
                "created_at": e.created_at.isoformat() if e.created_at else None,
            }
            for e in rows
        ],
    }


@router.get("/traces/{trace_id}")
def get_trace_detail(
    trace_id: str,
    ctx=Depends(require_permission("traces:read")),
    db: Session = Depends(get_db),
):
    _, org, _ = ctx
    e = db.query(Execution).filter(Execution.id == trace_id, Execution.organization_id == org.id).first()
    if not e:
        raise HTTPException(status_code=404, detail="Execution trace not found")
    agent = db.query(Agent).filter(Agent.id == e.agent_id).first() if e.agent_id else None
    wf = db.query(Workflow).filter(Workflow.id == e.workflow_id).first() if e.workflow_id else None
    steps = (
        db.query(ExecutionStep)
        .filter(ExecutionStep.execution_id == e.id)
        .order_by(ExecutionStep.step_order.asc())
        .all()
    )
    return {
        "id": e.id,
        "agent_id": e.agent_id,
        "agent_name": agent.name if agent else "Multi-Agent Orchestrator",
        "workflow_id": e.workflow_id,
        "workflow_name": wf.name if wf else "Direct Agent Run",
        "triggered_by": e.triggered_by,
        "environment": e.environment,
        "input_prompt": e.input_prompt,
        "final_output": e.final_output,
        "status": e.status,
        "model_name": e.model_name,
        "inference_mode": e.inference_mode,
        "input_tokens": e.input_tokens,
        "output_tokens": e.output_tokens,
        "total_tokens": e.total_tokens,
        "estimated_cost": e.estimated_cost,
        "duration_ms": e.duration_ms,
        "error_message": e.error_message,
        "otel_trace_id": e.otel_trace_id,
        "created_at": e.created_at.isoformat() if e.created_at else None,
        "completed_at": e.completed_at.isoformat() if e.completed_at else None,
        "steps": [
            {
                "id": s.id,
                "step_order": s.step_order,
                "step_type": s.step_type,
                "title": s.title,
                "agent_name": s.agent_name,
                "status": s.status,
                "input_payload": s.input_payload,
                "output_payload": s.output_payload,
                "tokens_used": s.tokens_used,
                "latency_ms": s.latency_ms,
                "otel_span_id": s.otel_span_id,
                "error_detail": s.error_detail,
                "created_at": s.created_at.isoformat() if s.created_at else None,
            }
            for s in steps
        ],
    }


# ---------- Evaluations ----------

@router.get("/evaluations/datasets")
def list_eval_datasets(
    ctx=Depends(require_permission("evaluations:read")),
    db: Session = Depends(get_db),
):
    _, org, _ = ctx
    datasets = db.query(EvaluationDataset).filter(EvaluationDataset.organization_id == org.id).all()
    out = []
    for ds in datasets:
        cases = db.query(EvaluationCase).filter(EvaluationCase.dataset_id == ds.id).all()
        out.append(
            {
                "id": ds.id,
                "name": ds.name,
                "description": ds.description,
                "category": ds.category,
                "case_count": len(cases),
                "cases": [
                    {
                        "id": c.id,
                        "prompt": c.prompt,
                        "expected_answer": c.expected_answer,
                        "expected_tool": c.expected_tool,
                        "expected_context_doc": c.expected_context_doc,
                    }
                    for c in cases
                ],
            }
        )
    return out


@router.post("/evaluations/datasets", status_code=status.HTTP_201_CREATED)
def create_eval_dataset(
    payload: EvaluationDatasetCreate,
    ctx=Depends(require_permission("evaluations:write")),
    db: Session = Depends(get_db),
):
    _, org, _ = ctx
    ds = EvaluationDataset(
        organization_id=org.id,
        name=payload.name,
        description=payload.description,
        category=payload.category,
    )
    db.add(ds)
    db.flush()
    for c in payload.cases:
        db.add(
            EvaluationCase(
                dataset_id=ds.id,
                organization_id=org.id,
                prompt=c.prompt,
                expected_answer=c.expected_answer,
                expected_tool=c.expected_tool,
                expected_context_doc=c.expected_context_doc,
            )
        )
    db.commit()
    db.refresh(ds)
    return {"id": ds.id, "name": ds.name, "case_count": len(payload.cases)}


@router.get("/evaluations")
def list_evaluations(
    ctx=Depends(require_permission("evaluations:read")),
    db: Session = Depends(get_db),
):
    _, org, _ = ctx
    agents = {a.id: a.name for a in db.query(Agent).filter(Agent.organization_id == org.id).all()}
    datasets = {d.id: d.name for d in db.query(EvaluationDataset).filter(EvaluationDataset.organization_id == org.id).all()}
    runs = (
        db.query(EvaluationRun)
        .filter(EvaluationRun.organization_id == org.id)
        .order_by(EvaluationRun.created_at.desc())
        .all()
    )
    total_evals = len(runs)
    avg_quality = round(sum(r.overall_score for r in runs) / total_evals, 1) if total_evals else 0.0
    avg_pass = round(sum(r.pass_rate for r in runs) / total_evals, 1) if total_evals else 0.0
    failed_cases = sum((r.total_cases - r.passed_cases) for r in runs)

    return {
        "kpis": {
            "total_evaluations": total_evals,
            "avg_quality_score": avg_quality,
            "pass_rate": avg_pass,
            "failed_test_cases": failed_cases,
        },
        "runs": [
            {
                "id": r.id,
                "dataset_id": r.dataset_id,
                "dataset_name": datasets.get(r.dataset_id, "Dataset"),
                "agent_id": r.agent_id,
                "agent_name": agents.get(r.agent_id, "Agent"),
                "agent_version": r.agent_version,
                "evaluation_method": r.evaluation_method,
                "overall_score": r.overall_score,
                "accuracy_score": r.accuracy_score,
                "faithfulness_score": r.faithfulness_score,
                "context_relevance_score": r.context_relevance_score,
                "retrieval_precision_score": r.retrieval_precision_score,
                "task_completion_score": r.task_completion_score,
                "tool_accuracy_score": r.tool_accuracy_score,
                "pass_rate": r.pass_rate,
                "passed_cases": r.passed_cases,
                "total_cases": r.total_cases,
                "avg_latency_ms": r.avg_latency_ms,
                "status": r.status,
                "created_at": r.created_at.isoformat() if r.created_at else None,
            }
            for r in runs
        ],
    }


@router.post("/evaluations/run")
async def trigger_evaluation_run(
    payload: EvaluationRunRequest,
    ctx=Depends(require_permission("evaluations:write")),
    db: Session = Depends(get_db),
):
    _, org, _ = ctx
    ds = (
        db.query(EvaluationDataset)
        .filter(EvaluationDataset.id == payload.dataset_id, EvaluationDataset.organization_id == org.id)
        .first()
    )
    agent = (
        db.query(Agent)
        .filter(Agent.id == payload.agent_id, Agent.organization_id == org.id)
        .first()
    )
    if not ds or not agent:
        raise HTTPException(status_code=404, detail="Dataset or Agent not found")
    run = await run_evaluation(db, org.id, ds, agent, payload.evaluation_method)
    return {"id": run.id, "overall_score": run.overall_score, "pass_rate": run.pass_rate}


@router.get("/evaluations/{run_id}")
def get_evaluation_detail(
    run_id: str,
    ctx=Depends(require_permission("evaluations:read")),
    db: Session = Depends(get_db),
):
    _, org, _ = ctx
    run = db.query(EvaluationRun).filter(EvaluationRun.id == run_id, EvaluationRun.organization_id == org.id).first()
    if not run:
        raise HTTPException(status_code=404, detail="Evaluation run not found")
    agent = db.query(Agent).filter(Agent.id == run.agent_id).first()
    ds = db.query(EvaluationDataset).filter(EvaluationDataset.id == run.dataset_id).first()
    results = db.query(EvaluationResult).filter(EvaluationResult.run_id == run.id).all()
    cases = {c.id: c for c in db.query(EvaluationCase).filter(EvaluationCase.dataset_id == run.dataset_id).all()}

    return {
        "id": run.id,
        "dataset_name": ds.name if ds else "Dataset",
        "agent_id": run.agent_id,
        "agent_name": agent.name if agent else "Agent",
        "agent_version": run.agent_version,
        "evaluation_method": run.evaluation_method,
        "overall_score": run.overall_score,
        "accuracy_score": run.accuracy_score,
        "faithfulness_score": run.faithfulness_score,
        "context_relevance_score": run.context_relevance_score,
        "retrieval_precision_score": run.retrieval_precision_score,
        "task_completion_score": run.task_completion_score,
        "tool_accuracy_score": run.tool_accuracy_score,
        "pass_rate": run.pass_rate,
        "passed_cases": run.passed_cases,
        "total_cases": run.total_cases,
        "avg_latency_ms": run.avg_latency_ms,
        "created_at": run.created_at.isoformat() if run.created_at else None,
        "results": [
            {
                "id": res.id,
                "prompt": cases[res.case_id].prompt if res.case_id in cases else "",
                "expected_answer": cases[res.case_id].expected_answer if res.case_id in cases else "",
                "actual_output": res.actual_output,
                "accuracy": res.accuracy,
                "faithfulness": res.faithfulness,
                "context_relevance": res.context_relevance,
                "retrieval_precision": res.retrieval_precision,
                "task_completion": res.task_completion,
                "tool_accuracy": res.tool_accuracy,
                "latency_ms": res.latency_ms,
                "passed": res.passed,
                "judge_explanation": res.judge_explanation,
                "evidence": res.evidence_json,
            }
            for res in results
        ],
    }


# ---------- Dashboard & Cost/Performance Analytics ----------

@router.get("/analytics/overview")
def analytics_overview(
    days: int = Query(default=30, ge=1, le=365),
    environment: Optional[str] = Query(default=None),
    ctx=Depends(require_permission("analytics:read")),
    db: Session = Depends(get_db),
):
    _, org, _ = ctx
    since = datetime.now(timezone.utc) - timedelta(days=days)
    agents = db.query(Agent).filter(Agent.organization_id == org.id, Agent.status != "archived").all()
    agent_map = {a.id: a for a in agents}
    workflows = {w.id: w.name for w in db.query(Workflow).filter(Workflow.organization_id == org.id).all()}

    exec_q = db.query(Execution).filter(Execution.organization_id == org.id, Execution.created_at >= since)
    if environment and environment != "all":
        exec_q = exec_q.filter(Execution.environment == environment)
    execs = exec_q.order_by(Execution.created_at.asc()).all()

    total_agents = len(agents)
    active_agents = sum(1 for a in agents if a.status == "active")
    total_executions = len(execs)
    successful = sum(1 for e in execs if e.status == "completed")
    failed = sum(1 for e in execs if e.status == "failed")
    success_rate = round((successful / total_executions) * 100, 1) if total_executions else 100.0
    avg_latency = int(sum(e.duration_ms for e in execs) / total_executions) if total_executions else 0
    total_spend = round(sum(e.estimated_cost for e in execs), 4)
    total_tokens = sum(e.total_tokens for e in execs)
    document_count = db.query(func.count(Document.id)).filter(Document.organization_id == org.id).scalar() or 0
    workflow_execs = [e for e in execs if e.workflow_id]
    workflow_completed = sum(1 for e in workflow_execs if e.status == "completed")
    workflow_stats = {
        "total_workflows": len(workflows),
        "workflow_executions": len(workflow_execs),
        "workflow_success_rate": round((workflow_completed / len(workflow_execs)) * 100, 1) if workflow_execs else 100.0,
    }

    # Daily timeseries from stored execution records
    daily: dict = {}
    for e in execs:
        day_key = e.created_at.strftime("%b %d") if e.created_at else "Today"
        bucket = daily.setdefault(
            day_key,
            {
                "date": day_key,
                "successful": 0,
                "failed": 0,
                "input_tokens": 0,
                "output_tokens": 0,
                "cost": 0.0,
            },
        )
        if e.status == "completed":
            bucket["successful"] += 1
        elif e.status == "failed":
            bucket["failed"] += 1
        bucket["input_tokens"] += e.input_tokens
        bucket["output_tokens"] += e.output_tokens
        bucket["cost"] = round(bucket["cost"] + e.estimated_cost, 4)

    # Agent performance comparison
    agent_perf = []
    for a in agents:
        a_execs = [e for e in execs if e.agent_id == a.id]
        cnt = len(a_execs)
        succ = sum(1 for e in a_execs if e.status == "completed")
        rate = round((succ / cnt) * 100, 1) if cnt else 100.0
        cost = round(sum(e.estimated_cost for e in a_execs), 4)
        agent_perf.append(
            {
                "agent_id": a.id,
                "name": a.name,
                "executions": cnt,
                "success_rate": rate,
                "cost": cost,
                "status": a.status,
                "model_name": a.model_name,
                "last_execution_at": a.last_execution_at.isoformat() if a.last_execution_at else None,
            }
        )

    # Cost by model
    model_costs: dict = {}
    for e in execs:
        m = e.model_name or "meta/llama-3.1-70b-instruct"
        model_costs[m] = round(model_costs.get(m, 0.0) + e.estimated_cost, 4)

    recent_execs = sorted(execs, key=lambda x: x.created_at or datetime.now(timezone.utc), reverse=True)[:8]

    return {
        "kpis": {
            "total_agents": total_agents,
            "active_agents": active_agents,
            "total_executions": total_executions,
            "successful_executions": successful,
            "failed_executions": failed,
            "success_rate": success_rate,
            "avg_latency_ms": avg_latency,
            "ai_spending": total_spend,
            "total_tokens": total_tokens,
            "document_count": document_count,
        },
        "workflow_stats": workflow_stats,
        "activity_series": list(daily.values()),
        "agent_performance": agent_perf,
        "model_distribution": [{"model": k, "cost": v} for k, v in model_costs.items()],
        "recent_executions": [
            {
                "id": e.id,
                "agent_name": agent_map[e.agent_id].name if e.agent_id in agent_map else "Orchestrator",
                "workflow_name": workflows.get(e.workflow_id, "Direct Run"),
                "status": e.status,
                "duration_ms": e.duration_ms,
                "created_at": e.created_at.isoformat() if e.created_at else None,
            }
            for e in recent_execs
        ],
    }


@router.get("/analytics/costs")
def analytics_costs(
    days: int = Query(default=30, ge=1, le=365),
    model: Optional[str] = Query(default=None),
    ctx=Depends(require_permission("analytics:read")),
    db: Session = Depends(get_db),
):
    _, org, _ = ctx
    since = datetime.now(timezone.utc) - timedelta(days=days)
    agents = {a.id: a.name for a in db.query(Agent).filter(Agent.organization_id == org.id).all()}
    workflows = {w.id: w.name for w in db.query(Workflow).filter(Workflow.organization_id == org.id).all()}

    q = db.query(ModelUsage).filter(ModelUsage.organization_id == org.id, ModelUsage.created_at >= since)
    if model and model != "all":
        q = q.filter(ModelUsage.model_name == model)
    usages = q.order_by(ModelUsage.created_at.asc()).all()

    total_spend = round(sum(u.estimated_cost for u in usages), 4)
    total_tokens = sum(u.total_tokens for u in usages)
    avg_cost = round(total_spend / len(usages), 5) if usages else 0.0
    avg_latency = int(sum(u.duration_ms for u in usages) / len(usages)) if usages else 0

    daily: dict = {}
    by_model: dict = {}
    by_agent: dict = {}
    by_workflow: dict = {}

    for u in usages:
        day = u.created_at.strftime("%b %d") if u.created_at else "Today"
        d = daily.setdefault(
            day,
            {"date": day, "cost": 0.0, "input_tokens": 0, "output_tokens": 0, "executions": 0},
        )
        d["cost"] = round(d["cost"] + u.estimated_cost, 4)
        d["input_tokens"] += u.input_tokens
        d["output_tokens"] += u.output_tokens
        d["executions"] += 1

        m = by_model.setdefault(
            u.model_name,
            {"model": u.model_name, "provider": u.provider, "cost": 0.0, "tokens": 0, "calls": 0},
        )
        m["cost"] = round(m["cost"] + u.estimated_cost, 4)
        m["tokens"] += u.total_tokens
        m["calls"] += 1

        aname = agents.get(u.agent_id, "Orchestrator")
        a = by_agent.setdefault(aname, {"agent": aname, "cost": 0.0, "tokens": 0, "calls": 0})
        a["cost"] = round(a["cost"] + u.estimated_cost, 4)
        a["tokens"] += u.total_tokens
        a["calls"] += 1

        if u.workflow_id:
            wname = workflows.get(u.workflow_id, "Workflow")
            w = by_workflow.setdefault(wname, {"workflow": wname, "cost": 0.0, "tokens": 0, "calls": 0})
            w["cost"] = round(w["cost"] + u.estimated_cost, 4)
            w["tokens"] += u.total_tokens
            w["calls"] += 1

    return {
        "disclaimer": "Costs shown are estimated from stored token usage and configurable Model Pricing rates, distinct from actual provider billing invoices.",
        "kpis": {
            "total_spend": total_spend,
            "total_tokens": total_tokens,
            "avg_cost_per_execution": avg_cost,
            "avg_latency_ms": avg_latency,
        },
        "daily_trends": list(daily.values()),
        "by_model": sorted(by_model.values(), key=lambda x: x["cost"], reverse=True),
        "by_agent": sorted(by_agent.values(), key=lambda x: x["cost"], reverse=True),
        "by_workflow": sorted(by_workflow.values(), key=lambda x: x["cost"], reverse=True),
    }


@router.get("/analytics/performance")
def analytics_performance(
    ctx=Depends(require_permission("analytics:read")),
    db: Session = Depends(get_db),
):
    return analytics_overview(days=30, environment=None, ctx=ctx, db=db)
