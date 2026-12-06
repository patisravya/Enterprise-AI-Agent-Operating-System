from sqlalchemy import inspect, text
from sqlalchemy.engine import Engine
from app.database import Base
from app.logging_config import logger


def run_migrations(engine: Engine) -> None:
    """Create new tables and safely apply non-destructive additive column migrations."""
    Base.metadata.create_all(bind=engine)
    inspector = inspect(engine)

    additive_columns = [
        ("agents", "objective", "TEXT DEFAULT ''"),
        ("document_chunks", "page_number", "INTEGER"),
        ("document_chunks", "section_title", "VARCHAR(200) DEFAULT ''"),
        ("executions", "retry_count", "INTEGER DEFAULT 0"),
    ]

    with engine.begin() as conn:
        existing_tables = set(inspector.get_table_names())
        for table_name, col_name, col_def in additive_columns:
            if table_name not in existing_tables:
                continue
            cols = {c["name"] for c in inspector.get_columns(table_name)}
            if col_name not in cols:
                conn.execute(text(f"ALTER TABLE {table_name} ADD COLUMN {col_name} {col_def}"))
                logger.info(f"Applied migration: added {table_name}.{col_name}")

        # Migrate deprecated Llama 3.1 model IDs to active NVIDIA NIM models
        replacements = [
            ("meta/llama-3.1-70b-instruct", "nvidia/nemotron-3.5-lightning-30b-a3b"),
            ("meta/llama-3.3-70b-instruct", "nvidia/nemotron-3.5-lightning-30b-a3b"),
            ("meta/llama-3.1-8b-instruct", "nvidia/nemotron-3.5-bolt-e4b"),
            ("nvidia/llama-3.1-nemotron-70b-instruct", "nvidia/nemotron-3.5-lightning-30b-a3b"),
            ("mistralai/mixtral-8x22b-instruct-v0.1", "mistralai/mistral-large-4-1t-a52b"),
        ]
        for old_m, new_m in replacements:
            for tbl in ("agents", "conversations", "model_pricing"):
                if tbl in existing_tables:
                    conn.execute(
                        text(f"UPDATE {tbl} SET model_name = :new_m WHERE model_name = :old_m"),
                        {"new_m": new_m, "old_m": old_m},
                    )

    # Upgrade legacy 128-dim chunk embeddings once to 384-dim FastEmbed vectors so RAG retrieval is <15ms
    try:
        from app.database import SessionLocal
        from app.models import Document, DocumentChunk
        from app.services.vector_service import EMBEDDING_DIM, compute_embeddings_batch, vector_manager

        db = SessionLocal()
        try:
            all_chunks = db.query(DocumentChunk).all()
            stale = [c for c in all_chunks if not c.embedding_json or len(c.embedding_json) != EMBEDDING_DIM]
            if stale:
                embs = compute_embeddings_batch([c.content for c in stale])
                for ch, emb in zip(stale, embs):
                    ch.embedding_json = emb
                db.commit()
                docs = {d.id: d for d in db.query(Document).all()}
                by_doc: dict = {}
                for ch in stale:
                    by_doc.setdefault(ch.document_id, []).append(ch)
                for did, chs in by_doc.items():
                    d = docs.get(did)
                    if d:
                        vector_manager.index_chunks(d.organization_id, chs, d.title, d.file_type)
                logger.info(f"Upgraded {len(stale)} legacy chunk embeddings to {EMBEDDING_DIM}-dim semantic vectors")
        finally:
            db.close()
    except Exception as exc:
        logger.warning(f"Embedding migration skipped: {exc}")
