import hashlib
import math
import os
import re
import tempfile
from pathlib import Path
from typing import Any, Dict, List, Optional
import chromadb
from sqlalchemy.orm import Session

from app.config import get_settings
from app.logging_config import logger
from app.models import (
    Agent,
    AuditLog,
    ContextCollection,
    Document,
    DocumentChunk,
    SecurityEvent,
)

settings = get_settings()

_TOKEN_RE = re.compile(r"[a-z0-9_]+")
EMBEDDING_DIM = 384

_embedder_instance = None
_embedder_checked = False


def _get_fastembed_model():
    global _embedder_instance, _embedder_checked
    if _embedder_checked:
        return _embedder_instance
    _embedder_checked = True
    try:
        from fastembed import TextEmbedding

        cache_dir = Path(tempfile.gettempdir()) / "fastembed_cache"
        has_cache = cache_dir.exists() and any(cache_dir.iterdir())
        try:
            _embedder_instance = TextEmbedding(
                model_name=settings.local_embedding_model,
                cache_dir=str(cache_dir),
                local_files_only=has_cache,
            )
        except Exception:
            _embedder_instance = TextEmbedding(
                model_name=settings.local_embedding_model,
                cache_dir=str(cache_dir),
            )
        logger.info(f"Initialized FastEmbed semantic model: {settings.local_embedding_model}")
    except Exception as exc:
        logger.warning(f"FastEmbed unavailable, using deterministic fallback vector: {exc}")
        _embedder_instance = None
    return _embedder_instance


def _fallback_embedding(text: str) -> List[float]:
    vec = [0.0] * EMBEDDING_DIM
    tokens = _TOKEN_RE.findall(text.lower())
    if not tokens:
        return vec
    features = list(tokens)
    for tok in tokens:
        if len(tok) >= 4:
            for i in range(len(tok) - 2):
                features.append(tok[i : i + 3])
    for feat in features:
        digest = hashlib.sha256(feat.encode("utf-8")).digest()
        idx = int.from_bytes(digest[:2], "little") % EMBEDDING_DIM
        sign = 1.0 if (digest[2] & 1) == 0 else -1.0
        weight = 1.5 if len(feat) > 3 else 0.6
        vec[idx] += sign * weight
    norm = math.sqrt(sum(v * v for v in vec)) or 1.0
    return [round(v / norm, 6) for v in vec]


def compute_embeddings_batch(texts: List[str]) -> List[List[float]]:
    if not texts:
        return []
    model = _get_fastembed_model()
    if model is not None:
        try:
            return [[round(float(x), 6) for x in vec] for vec in model.embed(texts)]
        except Exception as exc:
            logger.warning(f"FastEmbed batch inference failed, falling back: {exc}")
    return [_fallback_embedding(t) for t in texts]


def compute_embedding(text: str) -> List[float]:
    return compute_embeddings_batch([text])[0]


def cosine_similarity(a: List[float], b: List[float]) -> float:
    if not a or not b or len(a) != len(b):
        return 0.0
    dot = sum(x * y for x, y in zip(a, b))
    na = math.sqrt(sum(x * x for x in a)) or 1.0
    nb = math.sqrt(sum(y * y for y in b)) or 1.0
    return max(0.0, min(1.0, dot / (na * nb)))


def keyword_score(query: str, text: str) -> float:
    q_tokens = [t for t in _TOKEN_RE.findall(query.lower()) if len(t) > 1]
    if not q_tokens:
        return 0.0
    q_set = set(q_tokens)
    t_tokens = _TOKEN_RE.findall(text.lower())
    t_set = set(t_tokens)
    overlap = len(q_set & t_set)
    # Term-frequency saturation bonus (BM25-inspired)
    tf_bonus = sum(min(3, t_tokens.count(tok)) * 0.05 for tok in (q_set & t_set))
    phrase_bonus = 0.25 if query.lower() in text.lower() else 0.0
    return min(1.0, (overlap / len(q_set)) * 0.65 + tf_bonus + phrase_bonus)


def rerank_results(query: str, candidates: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Lightweight cross-signal reranker combining semantic similarity, exact phrase coverage, and header overlap."""
    q_terms = set(_TOKEN_RE.findall(query.lower()))
    for item in candidates:
        header = f"{item.get('document_title', '')} {item.get('section_title', '')}".lower()
        header_terms = set(_TOKEN_RE.findall(header))
        header_boost = 0.08 * (len(q_terms & header_terms) / max(len(q_terms), 1))
        exact_boost = 0.12 if query.lower() in item.get("content", "").lower() else 0.0
        reranked = min(1.0, item["score"] + header_boost + exact_boost)
        item["rerank_score"] = round(reranked, 4)
        item["score"] = item["rerank_score"]
    candidates.sort(key=lambda x: x["score"], reverse=True)
    return candidates


class VectorStoreManager:
    def __init__(self) -> None:
        self._client = None
        try:
            os.makedirs(settings.contextos_vector_dir, exist_ok=True)
            self._client = chromadb.PersistentClient(path=settings.contextos_vector_dir)
        except Exception as exc:
            logger.warning(f"ChromaDB PersistentClient init failed: {exc}")
            self._client = None

    def _get_collection(self, org_id: str):
        if not self._client:
            return None
        safe_name = f"ctx_{re.sub(r'[^a-zA-Z0-9_-]', '_', org_id)[:48]}"
        return self._client.get_or_create_collection(
            name=safe_name,
            metadata={"hnsw:space": "cosine"},
        )

    def index_chunks(self, org_id: str, chunks: List[DocumentChunk], doc_title: str, file_type: str) -> None:
        col = self._get_collection(org_id)
        if not col or not chunks:
            return
        ids = [c.id for c in chunks]
        embeddings = [c.embedding_json or compute_embedding(c.content) for c in chunks]
        documents = [c.content for c in chunks]
        metadatas = [
            {
                "document_id": c.document_id,
                "collection_id": c.collection_id or "",
                "document_title": doc_title,
                "file_type": file_type,
                "chunk_index": c.chunk_index,
                "page_number": int(c.page_number or 1),
                "section_title": str(c.section_title or ""),
            }
            for c in chunks
        ]
        try:
            col.upsert(ids=ids, embeddings=embeddings, documents=documents, metadatas=metadatas)
        except Exception as exc:
            logger.warning(f"ChromaDB upsert error: {exc}")

    def query_vector(
        self,
        org_id: str,
        query_embedding: List[float],
        top_k: int = 20,
        where: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, float]:
        col = self._get_collection(org_id)
        if not col:
            return {}
        try:
            count = col.count()
            if count == 0:
                return {}
            kwargs: Dict[str, Any] = {
                "query_embeddings": [query_embedding],
                "n_results": min(top_k, count),
            }
            if where:
                kwargs["where"] = where
            res = col.query(**kwargs)
            ids = (res.get("ids") or [[]])[0]
            distances = (res.get("distances") or [[]])[0]
            scores: Dict[str, float] = {}
            for cid, dist in zip(ids, distances):
                # Convert cosine distance (0..2) to similarity (0..1)
                scores[cid] = round(max(0.0, min(1.0, 1.0 - float(dist))), 4)
            return scores
        except Exception:
            return {}

    def delete_document_chunks(self, org_id: str, document_id: str) -> None:
        col = self._get_collection(org_id)
        if not col:
            return
        try:
            col.delete(where={"document_id": document_id})
        except Exception:
            pass


vector_manager = VectorStoreManager()


def check_agent_collection_access(
    db: Session,
    organization_id: str,
    agent: Optional[Agent],
    collection: Optional[ContextCollection],
) -> bool:
    if agent is None or collection is None:
        return True
    if collection.access_level == "public":
        return True
    agent_perms = set(agent.context_permissions or [])
    if "*" in agent_perms or collection.id in agent_perms:
        return True
    allowed_agents = set(collection.allowed_agent_ids or [])
    if agent.id in allowed_agents:
        return True
    return False


def retrieve_context(
    db: Session,
    organization_id: str,
    query: str,
    mode: str = "hybrid",
    agent_id: Optional[str] = None,
    collection_id: Optional[str] = None,
    collection_ids: Optional[List[str]] = None,
    document_ids: Optional[List[str]] = None,
    file_type: Optional[str] = None,
    top_k: int = 5,
    score_threshold: float = 0.05,
    rerank: bool = True,
    actor_name: str = "System",
) -> Dict[str, Any]:
    agent: Optional[Agent] = None
    if agent_id:
        agent = (
            db.query(Agent)
            .filter(Agent.id == agent_id, Agent.organization_id == organization_id)
            .first()
        )

    collections = (
        db.query(ContextCollection)
        .filter(ContextCollection.organization_id == organization_id)
        .all()
    )
    collection_map = {c.id: c for c in collections}

    # Explicit permission enforcement if caller requested a specific restricted collection
    blocked_collections: List[str] = []
    if agent and collection_id and collection_id in collection_map:
        target_col = collection_map[collection_id]
        if not check_agent_collection_access(db, organization_id, agent, target_col):
            db.add(
                SecurityEvent(
                    organization_id=organization_id,
                    severity="high",
                    event_type="Unauthorized Context Access Attempt",
                    agent_name=agent.name,
                    resource=f"Collection: {target_col.name}",
                    description=f"Agent '{agent.name}' attempted to retrieve context from restricted collection '{target_col.name}'.",
                    status="blocked",
                )
            )
            db.add(
                AuditLog(
                    organization_id=organization_id,
                    event="Context Access Blocked",
                    actor_user=actor_name,
                    agent_name=agent.name,
                    resource=target_col.name,
                    action="context:retrieve",
                    result="blocked",
                    details={"query": query, "collection_id": collection_id},
                )
            )
            db.commit()
            return {
                "results": [],
                "access_denied": True,
                "denied_reason": f"Agent '{agent.name}' is not authorized to access collection '{target_col.name}'.",
                "blocked_collections": [target_col.name],
            }

    chunk_query = (
        db.query(DocumentChunk, Document)
        .join(Document, DocumentChunk.document_id == Document.id)
        .filter(DocumentChunk.organization_id == organization_id, Document.status == "indexed")
    )
    if collection_id:
        chunk_query = chunk_query.filter(Document.collection_id == collection_id)
    elif collection_ids:
        chunk_query = chunk_query.filter(Document.collection_id.in_(collection_ids))
    if document_ids:
        chunk_query = chunk_query.filter(Document.id.in_(document_ids))
    if file_type:
        chunk_query = chunk_query.filter(Document.file_type == file_type.upper())

    rows = chunk_query.all()
    q_vec = compute_embedding(query)

    # Query ChromaDB first for vector similarity across the org
    chroma_scores = vector_manager.query_vector(
        organization_id,
        q_vec,
        top_k=max(top_k * 4, 25),
        where={"collection_id": collection_id} if collection_id else None,
    )

    scored: List[Dict[str, Any]] = []
    for chunk, doc in rows:
        col = collection_map.get(doc.collection_id) if doc.collection_id else None
        if agent and col and not check_agent_collection_access(db, organization_id, agent, col):
            if col.name not in blocked_collections:
                blocked_collections.append(col.name)
            continue

        if chunk.id in chroma_scores:
            sem = chroma_scores[chunk.id]
        else:
            c_vec = chunk.embedding_json or []
            if len(c_vec) == len(q_vec):
                sem = cosine_similarity(q_vec, c_vec)
            else:
                sem = cosine_similarity(q_vec, compute_embedding(chunk.content))

        kw = keyword_score(query, f"{doc.title} {chunk.section_title or ''} {chunk.content}")
        if mode == "semantic":
            score = sem
        elif mode == "keyword":
            score = kw
        else:
            score = 0.65 * sem + 0.35 * kw

        if score < score_threshold:
            continue

        scored.append(
            {
                "chunk_id": chunk.id,
                "document_id": doc.id,
                "document_title": doc.title,
                "file_name": doc.file_name,
                "file_type": doc.file_type,
                "collection_id": doc.collection_id,
                "collection_name": col.name if col else "Unassigned",
                "chunk_index": chunk.chunk_index,
                "page_number": chunk.page_number or 1,
                "section_title": chunk.section_title or f"Chunk {chunk.chunk_index + 1}",
                "content": chunk.content,
                "score": round(score, 4),
                "semantic_score": round(sem, 4),
                "keyword_score": round(kw, 4),
                "freshness_status": doc.freshness_status,
                "last_indexed_at": doc.last_indexed_at.isoformat() if doc.last_indexed_at else None,
            }
        )

    if rerank and scored:
        scored = rerank_results(query, scored)
    else:
        scored.sort(key=lambda item: item["score"], reverse=True)

    return {
        "results": scored[:top_k],
        "access_denied": False,
        "denied_reason": None,
        "blocked_collections": blocked_collections,
        "embedding_model": settings.local_embedding_model if _get_fastembed_model() else "fallback-hash",
    }
