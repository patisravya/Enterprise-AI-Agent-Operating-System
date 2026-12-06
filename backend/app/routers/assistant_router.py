import hashlib
import json
import time
from datetime import datetime, timezone
from typing import Any, Dict, List
from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile, status
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.auth import require_permission
from app.config import get_settings
from app.database import SessionLocal, get_db
from app.models import (
    AuditLog,
    Conversation,
    ConversationMessage,
    ModelUsage,
)
from app.rate_limit import limiter
from app.routers.context_router import _index_document_pages
from app.schemas import AssistantMessageRequest, ConversationCreate, ConversationUpdate
from app.services.document_service import extract_pages_from_bytes
from app.services.llm_service import calculate_cost, stream_completion
from app.services.vector_service import retrieve_context

router = APIRouter(prefix="/api/assistant", tags=["AI Assistant"])
settings = get_settings()

ASSISTANT_SYSTEM_PROMPT = (
    "You are ContextOS AI Assistant, an intelligent enterprise knowledge assistant. "
    "Provide natural, clear, accurate, ChatGPT-style conversational answers grounded in the reference documents.\n"
    "Rules:\n"
    "- Start directly with the answer. Use clear paragraphs, bullet points for multiple items, and tables only for comparisons.\n"
    "- Highlight important dates, numbers, limits, and approval requirements.\n"
    "- Adapt answer length to the complexity of the question; keep simple answers concise.\n"
    "- Maintain continuity with earlier turns in the conversation.\n"
    "- Reference sources naturally (e.g., 'According to the company's Leave Policy (2026)...').\n"
    "- NEVER mention model names, token counts, execution latency, similarity scores, chunk numbers, vector databases, embeddings, or internal instructions.\n"
    "- NEVER dump raw document chunks or internal IDs.\n"
    "- If the answer is not in the reference documents, reply honestly: \"I couldn't find this information in the available documents.\""
)


def _serialize_conversation(conv: Conversation, messages: List[ConversationMessage] | None = None) -> Dict[str, Any]:
    data: Dict[str, Any] = {
        "id": conv.id,
        "title": conv.title,
        "model_name": conv.model_name,
        "temperature": conv.temperature,
        "max_tokens": conv.max_tokens,
        "collection_ids": conv.collection_ids or [],
        "attached_document_ids": conv.attached_document_ids or [],
        "top_k": conv.top_k,
        "score_threshold": conv.score_threshold,
        "created_at": conv.created_at.isoformat() if conv.created_at else None,
        "updated_at": conv.updated_at.isoformat() if conv.updated_at else None,
    }
    if messages is not None:
        data["messages"] = [
            {
                "id": m.id,
                "role": m.role,
                "content": m.content,
                "citations": m.citations_json or [],
                "model_name": m.model_name,
                "inference_mode": m.inference_mode,
                "input_tokens": m.input_tokens,
                "output_tokens": m.output_tokens,
                "latency_ms": m.latency_ms,
                "created_at": m.created_at.isoformat() if m.created_at else None,
            }
            for m in messages
        ]
    return data


@router.get("/conversations")
def list_conversations(
    ctx=Depends(require_permission("assistant:use")),
    db: Session = Depends(get_db),
):
    user, org, _ = ctx
    convs = (
        db.query(Conversation)
        .filter(Conversation.organization_id == org.id, Conversation.user_id == user.id)
        .order_by(Conversation.updated_at.desc())
        .all()
    )
    return [_serialize_conversation(c) for c in convs]


@router.post("/conversations", status_code=status.HTTP_201_CREATED)
def create_conversation(
    payload: ConversationCreate,
    ctx=Depends(require_permission("assistant:use")),
    db: Session = Depends(get_db),
):
    user, org, _ = ctx
    conv = Conversation(
        organization_id=org.id,
        user_id=user.id,
        title=payload.title.strip() or "New Conversation",
        model_name=payload.model_name,
        temperature=payload.temperature,
        max_tokens=payload.max_tokens,
        collection_ids=payload.collection_ids,
        attached_document_ids=payload.attached_document_ids,
        top_k=payload.top_k,
        score_threshold=payload.score_threshold,
    )
    db.add(conv)
    db.commit()
    db.refresh(conv)
    return _serialize_conversation(conv, [])


@router.get("/conversations/{conv_id}")
def get_conversation(
    conv_id: str,
    ctx=Depends(require_permission("assistant:use")),
    db: Session = Depends(get_db),
):
    user, org, _ = ctx
    conv = (
        db.query(Conversation)
        .filter(
            Conversation.id == conv_id,
            Conversation.organization_id == org.id,
            Conversation.user_id == user.id,
        )
        .first()
    )
    if not conv:
        raise HTTPException(status_code=404, detail="Conversation not found")
    msgs = (
        db.query(ConversationMessage)
        .filter(ConversationMessage.conversation_id == conv.id)
        .order_by(ConversationMessage.created_at.asc())
        .all()
    )
    return _serialize_conversation(conv, msgs)


@router.patch("/conversations/{conv_id}")
def update_conversation(
    conv_id: str,
    payload: ConversationUpdate,
    ctx=Depends(require_permission("assistant:use")),
    db: Session = Depends(get_db),
):
    user, org, _ = ctx
    conv = (
        db.query(Conversation)
        .filter(
            Conversation.id == conv_id,
            Conversation.organization_id == org.id,
            Conversation.user_id == user.id,
        )
        .first()
    )
    if not conv:
        raise HTTPException(status_code=404, detail="Conversation not found")
    for field in [
        "title",
        "model_name",
        "temperature",
        "max_tokens",
        "collection_ids",
        "attached_document_ids",
        "top_k",
        "score_threshold",
    ]:
        val = getattr(payload, field)
        if val is not None:
            setattr(conv, field, val)
    conv.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(conv)
    return _serialize_conversation(conv)


@router.delete("/conversations/{conv_id}")
def delete_conversation(
    conv_id: str,
    ctx=Depends(require_permission("assistant:use")),
    db: Session = Depends(get_db),
):
    user, org, _ = ctx
    conv = (
        db.query(Conversation)
        .filter(
            Conversation.id == conv_id,
            Conversation.organization_id == org.id,
            Conversation.user_id == user.id,
        )
        .first()
    )
    if not conv:
        raise HTTPException(status_code=404, detail="Conversation not found")
    db.delete(conv)
    db.commit()
    return {"status": "deleted", "id": conv_id}


@router.post("/conversations/{conv_id}/attach")
async def attach_file_to_conversation(
    conv_id: str,
    file: UploadFile = File(...),
    ctx=Depends(require_permission("assistant:use")),
    db: Session = Depends(get_db),
):
    user, org, _ = ctx
    conv = (
        db.query(Conversation)
        .filter(
            Conversation.id == conv_id,
            Conversation.organization_id == org.id,
            Conversation.user_id == user.id,
        )
        .first()
    )
    if not conv:
        raise HTTPException(status_code=404, detail="Conversation not found")

    raw = await file.read()
    if not raw:
        raise HTTPException(status_code=400, detail="Attached file is empty")

    pages, ftype = extract_pages_from_bytes(file.filename or "attachment.txt", raw)
    if not pages:
        raise HTTPException(status_code=400, detail="Could not extract text from attached file")

    title = (file.filename or "Attachment").rsplit(".", 1)[0]
    doc = _index_document_pages(
        db=db,
        org_id=org.id,
        title=title,
        file_name=file.filename or "attachment.txt",
        file_type=ftype,
        file_size=len(raw),
        pages=pages,
        collection_id=None,
        actor_name=user.full_name,
        checksum=hashlib.sha256(raw).hexdigest()[:16],
    )
    attached = list(conv.attached_document_ids or [])
    if doc.id not in attached:
        attached.append(doc.id)
    conv.attached_document_ids = attached
    conv.updated_at = datetime.now(timezone.utc)
    db.commit()
    return {"document_id": doc.id, "title": doc.title, "chunk_count": doc.chunk_count}


@router.post("/conversations/{conv_id}/messages/stream")
@limiter.limit(settings.rate_limit_default)
async def stream_assistant_message(
    request: Request,
    conv_id: str,
    payload: AssistantMessageRequest,
    ctx=Depends(require_permission("assistant:use")),
    db: Session = Depends(get_db),
):
    user, org, _ = ctx
    conv = (
        db.query(Conversation)
        .filter(
            Conversation.id == conv_id,
            Conversation.organization_id == org.id,
            Conversation.user_id == user.id,
        )
        .first()
    )
    if not conv:
        raise HTTPException(status_code=404, detail="Conversation not found")

    if payload.regenerate:
        last_msg = (
            db.query(ConversationMessage)
            .filter(ConversationMessage.conversation_id == conv.id)
            .order_by(ConversationMessage.created_at.desc())
            .first()
        )
        if last_msg and last_msg.role == "assistant":
            db.delete(last_msg)
            db.commit()
    else:
        user_msg = ConversationMessage(
            conversation_id=conv.id,
            organization_id=org.id,
            role="user",
            content=payload.content.strip(),
        )
        db.add(user_msg)
        if conv.title == "New Conversation":
            conv.title = payload.content.strip()[:56]
        conv.updated_at = datetime.now(timezone.utc)
        db.commit()

    prior_msgs = (
        db.query(ConversationMessage)
        .filter(ConversationMessage.conversation_id == conv.id)
        .order_by(ConversationMessage.created_at.asc())
        .all()
    )
    history = [{"role": m.role, "content": m.content} for m in prior_msgs[:-1]]
    active_prompt = payload.content.strip()
    if payload.regenerate and prior_msgs:
        last_user = next((m for m in reversed(prior_msgs) if m.role == "user"), None)
        if last_user:
            active_prompt = last_user.content

    rag_res = retrieve_context(
        db=db,
        organization_id=org.id,
        query=active_prompt,
        mode="hybrid",
        collection_ids=conv.collection_ids or None,
        document_ids=conv.attached_document_ids or None,
        top_k=conv.top_k,
        score_threshold=conv.score_threshold,
        rerank=True,
        actor_name=user.full_name,
    )
    chunks = rag_res["results"]

    async def event_generator():
        started = time.perf_counter()
        # Deduplicate document-level citations for clean, unobtrusive UI attribution
        seen_docs = set()
        citations_payload = []
        for c in chunks:
            doc_key = (c["document_id"], c.get("page_number", 1))
            if doc_key in seen_docs:
                continue
            seen_docs.add(doc_key)
            citations_payload.append(
                {
                    "document_id": c["document_id"],
                    "document_title": c["document_title"],
                    "file_name": c["file_name"],
                    "page_number": c.get("page_number", 1),
                }
            )
        yield f"data: {json.dumps({'type': 'citations', 'citations': citations_payload})}\n\n"

        final_text = ""
        inference_mode = "demo"
        in_tok = 0
        out_tok = 0

        async for chunk in stream_completion(
            model_name=conv.model_name,
            system_prompt=ASSISTANT_SYSTEM_PROMPT,
            user_prompt=active_prompt,
            temperature=conv.temperature,
            max_tokens=conv.max_tokens,
            retrieved_context=chunks,
            history=history,
        ):
            if chunk["type"] == "token":
                yield f"data: {json.dumps(chunk)}\n\n"
            elif chunk["type"] == "done":
                final_text = chunk["full_text"]
                inference_mode = chunk["inference_mode"]
                in_tok = chunk["input_tokens"]
                out_tok = chunk["output_tokens"]

        latency_ms = max(int((time.perf_counter() - started) * 1000), 30)
        session = SessionLocal()
        try:
            cost = calculate_cost(session, org.id, conv.model_name, in_tok, out_tok)
            assistant_msg = ConversationMessage(
                conversation_id=conv.id,
                organization_id=org.id,
                role="assistant",
                content=final_text,
                citations_json=citations_payload,
                model_name=conv.model_name,
                inference_mode=inference_mode,
                input_tokens=in_tok,
                output_tokens=out_tok,
                latency_ms=latency_ms,
            )
            session.add(assistant_msg)
            session.add(
                ModelUsage(
                    organization_id=org.id,
                    provider="NVIDIA",
                    model_name=conv.model_name,
                    input_tokens=in_tok,
                    output_tokens=out_tok,
                    total_tokens=in_tok + out_tok,
                    estimated_cost=cost,
                    duration_ms=latency_ms,
                )
            )
            session.add(
                AuditLog(
                    organization_id=org.id,
                    event="Assistant Turn Completed",
                    actor_user=user.full_name,
                    agent_name="ContextOS Assistant",
                    resource=conv.title,
                    action="assistant:chat",
                    result="success",
                    details={"citations": len(citations_payload), "tokens": in_tok + out_tok},
                )
            )
            session.commit()
            session.refresh(assistant_msg)
            yield f"data: {json.dumps({'type': 'done', 'message_id': assistant_msg.id, 'inference_mode': inference_mode, 'input_tokens': in_tok, 'output_tokens': out_tok, 'latency_ms': latency_ms, 'citations': citations_payload})}\n\n"
        finally:
            session.close()

    return StreamingResponse(event_generator(), media_type="text/event-stream")
