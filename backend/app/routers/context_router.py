import hashlib
from datetime import datetime, timezone
from typing import Dict, List, Optional
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.auth import require_permission
from app.database import get_db
from app.models import (
    AuditLog,
    BusinessEntity,
    BusinessGlossaryTerm,
    ContextCollection,
    Document,
    DocumentChunk,
    DocumentVersion,
    EntityRelationship,
)
from app.schemas import (
    CollectionCreate,
    CollectionUpdate,
    ContextSearchRequest,
    EntityCreate,
    GlossaryTermCreate,
    RelationshipCreate,
    TextKnowledgeCreate,
)
from app.services.document_service import chunk_pages, extract_pages_from_bytes
from app.services.vector_service import compute_embeddings_batch, retrieve_context, vector_manager

router = APIRouter(prefix="/api/context", tags=["Context Hub"])


class ReindexRequest(BaseModel):
    chunk_size: int = Field(520, ge=150, le=2000)
    chunk_overlap: int = Field(80, ge=0, le=400)


def _bump_doc_version(ver: str) -> str:
    try:
        major, minor = ver.split(".")
        return f"{major}.{int(minor) + 1}"
    except Exception:
        return "1.1"


def _index_document_pages(
    db: Session,
    org_id: str,
    title: str,
    file_name: str,
    file_type: str,
    file_size: int,
    pages: List[Dict],
    collection_id: Optional[str],
    actor_name: str,
    chunk_size: int = 520,
    chunk_overlap: int = 80,
    checksum: str = "",
) -> Document:
    if collection_id:
        col = (
            db.query(ContextCollection)
            .filter(ContextCollection.id == collection_id, ContextCollection.organization_id == org_id)
            .first()
        )
        if not col:
            raise HTTPException(status_code=404, detail="Target collection not found in organization")

    doc = Document(
        organization_id=org_id,
        collection_id=collection_id,
        title=title,
        file_name=file_name,
        file_type=file_type,
        file_size=file_size,
        version="1.0",
        status="indexed",
        freshness_status="fresh",
        last_indexed_at=datetime.now(timezone.utc),
    )
    db.add(doc)
    db.flush()

    parts = chunk_pages(pages, chunk_size=chunk_size, overlap=chunk_overlap)
    embeddings = compute_embeddings_batch([p["content"] for p in parts])
    chunk_models: List[DocumentChunk] = []
    for idx, (part, emb) in enumerate(zip(parts, embeddings)):
        chunk = DocumentChunk(
            organization_id=org_id,
            document_id=doc.id,
            collection_id=collection_id,
            chunk_index=idx,
            page_number=part.get("page_number", 1),
            section_title=part.get("section_title", ""),
            content=part["content"],
            embedding_json=emb,
            token_count=part.get("token_count", 1),
            metadata_json={"title": title, "file_type": file_type, "page_number": part.get("page_number", 1)},
        )
        db.add(chunk)
        chunk_models.append(chunk)

    doc.chunk_count = len(chunk_models)
    db.add(
        DocumentVersion(
            document_id=doc.id,
            organization_id=org_id,
            version=doc.version,
            file_name=file_name,
            file_size=file_size,
            chunk_count=len(chunk_models),
            checksum=checksum,
            created_by=actor_name,
        )
    )
    db.add(
        AuditLog(
            organization_id=org_id,
            event="Document Indexed",
            actor_user=actor_name,
            agent_name="Context Ingestion",
            resource=file_name,
            action="context:upload",
            result="success",
            details={"chunks": len(chunk_models), "file_type": file_type, "chunk_size": chunk_size},
        )
    )
    db.commit()
    db.refresh(doc)
    vector_manager.index_chunks(org_id, chunk_models, title, file_type)
    return doc


@router.get("/stats")
def context_stats(
    ctx=Depends(require_permission("context:read")),
    db: Session = Depends(get_db),
):
    _, org, _ = ctx
    return {
        "total_documents": db.query(func.count(Document.id)).filter(Document.organization_id == org.id).scalar() or 0,
        "total_collections": db.query(func.count(ContextCollection.id)).filter(ContextCollection.organization_id == org.id).scalar() or 0,
        "indexed_chunks": db.query(func.count(DocumentChunk.id)).filter(DocumentChunk.organization_id == org.id).scalar() or 0,
        "total_entities": db.query(func.count(BusinessEntity.id)).filter(BusinessEntity.organization_id == org.id).scalar() or 0,
    }


@router.get("/documents")
def list_documents(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=100, ge=1, le=200),
    ctx=Depends(require_permission("context:read")),
    db: Session = Depends(get_db),
):
    _, org, _ = ctx
    cols = {c.id: c.name for c in db.query(ContextCollection).filter(ContextCollection.organization_id == org.id).all()}
    docs = (
        db.query(Document)
        .filter(Document.organization_id == org.id)
        .order_by(Document.created_at.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
        .all()
    )
    return [
        {
            "id": d.id,
            "title": d.title,
            "file_name": d.file_name,
            "file_type": d.file_type,
            "file_size": d.file_size,
            "collection_id": d.collection_id,
            "collection_name": cols.get(d.collection_id, "General"),
            "version": d.version,
            "status": d.status,
            "chunk_count": d.chunk_count,
            "freshness_status": d.freshness_status,
            "last_indexed_at": d.last_indexed_at.isoformat() if d.last_indexed_at else None,
            "created_at": d.created_at.isoformat() if d.created_at else None,
        }
        for d in docs
    ]


@router.get("/documents/{doc_id}/versions")
def list_document_versions(
    doc_id: str,
    ctx=Depends(require_permission("context:read")),
    db: Session = Depends(get_db),
):
    _, org, _ = ctx
    doc = db.query(Document).filter(Document.id == doc_id, Document.organization_id == org.id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")
    versions = (
        db.query(DocumentVersion)
        .filter(DocumentVersion.document_id == doc.id, DocumentVersion.organization_id == org.id)
        .order_by(DocumentVersion.created_at.desc())
        .all()
    )
    return [
        {
            "id": v.id,
            "version": v.version,
            "file_name": v.file_name,
            "file_size": v.file_size,
            "chunk_count": v.chunk_count,
            "checksum": v.checksum,
            "created_by": v.created_by,
            "created_at": v.created_at.isoformat() if v.created_at else None,
        }
        for v in versions
    ]


@router.get("/documents/{doc_id}/chunks")
def list_document_chunks(
    doc_id: str,
    ctx=Depends(require_permission("context:read")),
    db: Session = Depends(get_db),
):
    _, org, _ = ctx
    doc = db.query(Document).filter(Document.id == doc_id, Document.organization_id == org.id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")
    chunks = (
        db.query(DocumentChunk)
        .filter(DocumentChunk.document_id == doc.id, DocumentChunk.organization_id == org.id)
        .order_by(DocumentChunk.chunk_index.asc())
        .all()
    )
    return [
        {
            "id": c.id,
            "chunk_index": c.chunk_index,
            "page_number": c.page_number or 1,
            "section_title": c.section_title or "",
            "token_count": c.token_count,
            "content": c.content,
        }
        for c in chunks
    ]


@router.post("/documents/{doc_id}/reindex")
def reindex_document(
    doc_id: str,
    payload: ReindexRequest,
    ctx=Depends(require_permission("context:write")),
    db: Session = Depends(get_db),
):
    user, org, _ = ctx
    doc = db.query(Document).filter(Document.id == doc_id, Document.organization_id == org.id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")
    existing_chunks = (
        db.query(DocumentChunk)
        .filter(DocumentChunk.document_id == doc.id, DocumentChunk.organization_id == org.id)
        .order_by(DocumentChunk.chunk_index.asc())
        .all()
    )
    if not existing_chunks:
        raise HTTPException(status_code=400, detail="Document has no chunks to re-index")

    # Group back by page_number so re-chunking preserves page citations
    pages_map: Dict[int, Dict] = {}
    for ch in existing_chunks:
        pnum = ch.page_number or 1
        if pnum not in pages_map:
            pages_map[pnum] = {"page_number": pnum, "section_title": ch.section_title or f"Page {pnum}", "text": ch.content}
        else:
            pages_map[pnum]["text"] += " " + ch.content

    pages = [pages_map[k] for k in sorted(pages_map.keys())]
    vector_manager.delete_document_chunks(org.id, doc.id)
    db.query(DocumentChunk).filter(DocumentChunk.document_id == doc.id).delete()

    parts = chunk_pages(pages, chunk_size=payload.chunk_size, overlap=payload.chunk_overlap)
    embeddings = compute_embeddings_batch([p["content"] for p in parts])
    new_chunks: List[DocumentChunk] = []
    for idx, (part, emb) in enumerate(zip(parts, embeddings)):
        chunk = DocumentChunk(
            organization_id=org.id,
            document_id=doc.id,
            collection_id=doc.collection_id,
            chunk_index=idx,
            page_number=part.get("page_number", 1),
            section_title=part.get("section_title", ""),
            content=part["content"],
            embedding_json=emb,
            token_count=part.get("token_count", 1),
            metadata_json={"title": doc.title, "file_type": doc.file_type, "page_number": part.get("page_number", 1)},
        )
        db.add(chunk)
        new_chunks.append(chunk)

    doc.version = _bump_doc_version(doc.version)
    doc.chunk_count = len(new_chunks)
    doc.last_indexed_at = datetime.now(timezone.utc)
    db.add(
        DocumentVersion(
            document_id=doc.id,
            organization_id=org.id,
            version=doc.version,
            file_name=doc.file_name,
            file_size=doc.file_size,
            chunk_count=len(new_chunks),
            checksum=f"reindex-{payload.chunk_size}-{payload.chunk_overlap}",
            created_by=user.full_name,
        )
    )
    db.add(
        AuditLog(
            organization_id=org.id,
            event="Document Re-indexed",
            actor_user=user.full_name,
            agent_name="Context Ingestion",
            resource=doc.file_name,
            action="context:reindex",
            result="success",
            details={"version": doc.version, "chunks": len(new_chunks)},
        )
    )
    db.commit()
    vector_manager.index_chunks(org.id, new_chunks, doc.title, doc.file_type)
    return {"id": doc.id, "version": doc.version, "chunk_count": doc.chunk_count}


@router.post("/upload", status_code=status.HTTP_201_CREATED)
async def upload_document(
    file: UploadFile = File(...),
    collection_id: Optional[str] = Form(default=None),
    title: Optional[str] = Form(default=None),
    chunk_size: int = Form(default=520),
    chunk_overlap: int = Form(default=80),
    ctx=Depends(require_permission("context:write")),
    db: Session = Depends(get_db),
):
    user, org, _ = ctx
    raw = await file.read()
    if not raw:
        raise HTTPException(status_code=400, detail="Uploaded file is empty")
    if len(raw) > 25 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="File exceeds 25 MB maximum upload limit")

    pages, file_type = extract_pages_from_bytes(file.filename or "document.txt", raw)
    if not pages:
        raise HTTPException(status_code=400, detail="Could not extract readable text from document")

    doc_title = (title or (file.filename or "Uploaded Document").rsplit(".", 1)[0]).strip()
    checksum = hashlib.sha256(raw).hexdigest()[:16]
    doc = _index_document_pages(
        db=db,
        org_id=org.id,
        title=doc_title,
        file_name=file.filename or "document.txt",
        file_type=file_type,
        file_size=len(raw),
        pages=pages,
        collection_id=collection_id or None,
        actor_name=user.full_name,
        chunk_size=max(150, min(2000, chunk_size)),
        chunk_overlap=max(0, min(400, chunk_overlap)),
        checksum=checksum,
    )
    return {
        "id": doc.id,
        "title": doc.title,
        "file_name": doc.file_name,
        "file_type": doc.file_type,
        "file_size": doc.file_size,
        "version": doc.version,
        "status": doc.status,
        "chunk_count": doc.chunk_count,
        "last_indexed_at": doc.last_indexed_at.isoformat() if doc.last_indexed_at else None,
    }


@router.post("/text", status_code=status.HTTP_201_CREATED)
def add_text_knowledge(
    payload: TextKnowledgeCreate,
    ctx=Depends(require_permission("context:write")),
    db: Session = Depends(get_db),
):
    user, org, _ = ctx
    safe_name = payload.title.strip().lower().replace(" ", "_") + ".md"
    raw = payload.content.encode("utf-8")
    pages, _ = extract_pages_from_bytes(safe_name, raw)
    doc = _index_document_pages(
        db=db,
        org_id=org.id,
        title=payload.title.strip(),
        file_name=safe_name,
        file_type="MD",
        file_size=len(raw),
        pages=pages or [{"page_number": 1, "section_title": payload.category, "text": payload.content}],
        collection_id=payload.collection_id,
        actor_name=user.full_name,
        checksum=hashlib.sha256(raw).hexdigest()[:16],
    )
    return {"id": doc.id, "title": doc.title, "chunk_count": doc.chunk_count, "status": doc.status}


@router.delete("/documents/{doc_id}")
def delete_document(
    doc_id: str,
    ctx=Depends(require_permission("context:write")),
    db: Session = Depends(get_db),
):
    user, org, _ = ctx
    doc = db.query(Document).filter(Document.id == doc_id, Document.organization_id == org.id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")
    vector_manager.delete_document_chunks(org.id, doc.id)
    db.add(
        AuditLog(
            organization_id=org.id,
            event="Document Deleted",
            actor_user=user.full_name,
            agent_name="-",
            resource=doc.file_name,
            action="context:delete",
            result="warning",
        )
    )
    db.delete(doc)
    db.commit()
    return {"status": "deleted", "id": doc_id}


@router.get("/collections")
def list_collections(
    ctx=Depends(require_permission("context:read")),
    db: Session = Depends(get_db),
):
    _, org, _ = ctx
    cols = db.query(ContextCollection).filter(ContextCollection.organization_id == org.id).all()
    counts = dict(
        db.query(Document.collection_id, func.count(Document.id))
        .filter(Document.organization_id == org.id)
        .group_by(Document.collection_id)
        .all()
    )
    return [
        {
            "id": c.id,
            "name": c.name,
            "description": c.description,
            "access_level": c.access_level,
            "allowed_agent_ids": c.allowed_agent_ids or [],
            "tags": c.tags or [],
            "document_count": counts.get(c.id, 0),
            "created_at": c.created_at.isoformat() if c.created_at else None,
        }
        for c in cols
    ]


@router.post("/collections", status_code=status.HTTP_201_CREATED)
def create_collection(
    payload: CollectionCreate,
    ctx=Depends(require_permission("context:write")),
    db: Session = Depends(get_db),
):
    _, org, _ = ctx
    col = ContextCollection(
        organization_id=org.id,
        name=payload.name.strip(),
        description=payload.description,
        access_level=payload.access_level,
        allowed_agent_ids=payload.allowed_agent_ids,
        tags=payload.tags,
    )
    db.add(col)
    db.commit()
    db.refresh(col)
    return {
        "id": col.id,
        "name": col.name,
        "description": col.description,
        "access_level": col.access_level,
        "allowed_agent_ids": col.allowed_agent_ids,
        "document_count": 0,
    }


@router.put("/collections/{col_id}")
def update_collection(
    col_id: str,
    payload: CollectionUpdate,
    ctx=Depends(require_permission("context:write")),
    db: Session = Depends(get_db),
):
    _, org, _ = ctx
    col = db.query(ContextCollection).filter(ContextCollection.id == col_id, ContextCollection.organization_id == org.id).first()
    if not col:
        raise HTTPException(status_code=404, detail="Collection not found")
    for f in ["name", "description", "access_level", "allowed_agent_ids"]:
        val = getattr(payload, f)
        if val is not None:
            setattr(col, f, val)
    db.commit()
    return {"id": col.id, "name": col.name, "access_level": col.access_level, "allowed_agent_ids": col.allowed_agent_ids}


@router.post("/search")
def search_context(
    payload: ContextSearchRequest,
    ctx=Depends(require_permission("context:read")),
    db: Session = Depends(get_db),
):
    user, org, _ = ctx
    return retrieve_context(
        db=db,
        organization_id=org.id,
        query=payload.query,
        mode=payload.mode,
        agent_id=payload.agent_id,
        collection_id=payload.collection_id,
        file_type=payload.file_type,
        top_k=payload.top_k,
        score_threshold=payload.score_threshold,
        rerank=payload.rerank,
        actor_name=user.full_name,
    )


@router.get("/glossary")
def list_glossary(
    ctx=Depends(require_permission("context:read")),
    db: Session = Depends(get_db),
):
    _, org, _ = ctx
    terms = db.query(BusinessGlossaryTerm).filter(BusinessGlossaryTerm.organization_id == org.id).order_by(BusinessGlossaryTerm.term.asc()).all()
    return [
        {
            "id": t.id,
            "term": t.term,
            "definition": t.definition,
            "category": t.category,
            "related_entities": t.related_entities or [],
            "owner": t.owner,
        }
        for t in terms
    ]


@router.post("/glossary", status_code=status.HTTP_201_CREATED)
def create_glossary_term(
    payload: GlossaryTermCreate,
    ctx=Depends(require_permission("context:write")),
    db: Session = Depends(get_db),
):
    _, org, _ = ctx
    term = BusinessGlossaryTerm(
        organization_id=org.id,
        term=payload.term,
        definition=payload.definition,
        category=payload.category,
        related_entities=payload.related_entities,
        owner=payload.owner,
    )
    db.add(term)
    db.commit()
    db.refresh(term)
    return {
        "id": term.id,
        "term": term.term,
        "definition": term.definition,
        "category": term.category,
        "related_entities": term.related_entities,
        "owner": term.owner,
    }


@router.get("/entities")
def list_knowledge_graph(
    ctx=Depends(require_permission("context:read")),
    db: Session = Depends(get_db),
):
    _, org, _ = ctx
    entities = db.query(BusinessEntity).filter(BusinessEntity.organization_id == org.id).all()
    rels = db.query(EntityRelationship).filter(EntityRelationship.organization_id == org.id).all()
    return {
        "entities": [
            {
                "id": e.id,
                "name": e.name,
                "category": e.category,
                "description": e.description,
                "properties": e.properties or {},
            }
            for e in entities
        ],
        "relationships": [
            {
                "id": r.id,
                "source_entity_id": r.source_entity_id,
                "target_entity_id": r.target_entity_id,
                "relationship_type": r.relationship_type,
                "weight": r.weight,
            }
            for r in rels
        ],
    }


@router.post("/entities", status_code=status.HTTP_201_CREATED)
def create_entity(
    payload: EntityCreate,
    ctx=Depends(require_permission("context:write")),
    db: Session = Depends(get_db),
):
    _, org, _ = ctx
    ent = BusinessEntity(
        organization_id=org.id,
        name=payload.name,
        category=payload.category,
        description=payload.description,
        properties=payload.properties,
    )
    db.add(ent)
    db.commit()
    db.refresh(ent)
    return {"id": ent.id, "name": ent.name, "category": ent.category, "description": ent.description}


@router.post("/relationships", status_code=status.HTTP_201_CREATED)
def create_relationship(
    payload: RelationshipCreate,
    ctx=Depends(require_permission("context:write")),
    db: Session = Depends(get_db),
):
    _, org, _ = ctx
    src = db.query(BusinessEntity).filter(BusinessEntity.id == payload.source_entity_id, BusinessEntity.organization_id == org.id).first()
    tgt = db.query(BusinessEntity).filter(BusinessEntity.id == payload.target_entity_id, BusinessEntity.organization_id == org.id).first()
    if not src or not tgt:
        raise HTTPException(status_code=404, detail="Source or target entity not found in organization")
    rel = EntityRelationship(
        organization_id=org.id,
        source_entity_id=payload.source_entity_id,
        target_entity_id=payload.target_entity_id,
        relationship_type=payload.relationship_type,
    )
    db.add(rel)
    db.commit()
    db.refresh(rel)
    return {"id": rel.id, "relationship_type": rel.relationship_type}
