import csv
import io
import re
from typing import Dict, List, Tuple
from pypdf import PdfReader
from docx import Document as DocxDocument

_CONTROL_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
_MULTI_SPACE_RE = re.compile(r"[ \t]+")
_MULTI_NEWLINE_RE = re.compile(r"\n{3,}")


def clean_text(text: str) -> str:
    text = _CONTROL_RE.sub("", text or "")
    lines = [_MULTI_SPACE_RE.sub(" ", line).strip() for line in text.splitlines()]
    joined = "\n".join(lines)
    return _MULTI_NEWLINE_RE.sub("\n\n", joined).strip()


def extract_pages_from_bytes(filename: str, raw_bytes: bytes) -> Tuple[List[Dict], str]:
    lower = filename.lower()
    if lower.endswith(".pdf"):
        reader = PdfReader(io.BytesIO(raw_bytes))
        pages = []
        for idx, page in enumerate(reader.pages, start=1):
            txt = clean_text(page.extract_text() or "")
            if txt:
                pages.append({"page_number": idx, "section_title": f"Page {idx}", "text": txt})
        return pages, "PDF"

    if lower.endswith(".docx"):
        doc = DocxDocument(io.BytesIO(raw_bytes))
        sections: List[Dict] = []
        current_title = "Section 1"
        buffer: List[str] = []
        page_idx = 1
        for p in doc.paragraphs:
            txt = clean_text(p.text)
            if not txt:
                continue
            style_name = (p.style.name or "").lower() if p.style else ""
            if "heading" in style_name and buffer:
                sections.append(
                    {"page_number": page_idx, "section_title": current_title, "text": "\n".join(buffer)}
                )
                page_idx += 1
                current_title = txt[:160]
                buffer = []
            else:
                if "heading" in style_name:
                    current_title = txt[:160]
                buffer.append(txt)
        if buffer:
            sections.append(
                {"page_number": page_idx, "section_title": current_title, "text": "\n".join(buffer)}
            )
        return sections, "DOCX"

    if lower.endswith(".csv"):
        text = raw_bytes.decode("utf-8", errors="replace")
        reader = csv.reader(io.StringIO(text))
        rows = [" | ".join(cell.strip() for cell in row) for row in reader if any(cell.strip() for cell in row)]
        cleaned = clean_text("\n".join(rows))
        return ([{"page_number": 1, "section_title": "CSV Table", "text": cleaned}] if cleaned else []), "CSV"

    ftype = "MD" if lower.endswith(".md") else "TXT"
    raw_text = clean_text(raw_bytes.decode("utf-8", errors="replace"))
    if not raw_text:
        return [], ftype

    pages = []
    current_title = "Overview"
    buf: List[str] = []
    p_num = 1
    for line in raw_text.splitlines():
        if line.startswith("#"):
            if buf:
                pages.append({"page_number": p_num, "section_title": current_title, "text": "\n".join(buf)})
                p_num += 1
                buf = []
            current_title = line.lstrip("#").strip()[:160] or f"Section {p_num}"
        else:
            buf.append(line)
    if buf:
        pages.append({"page_number": p_num, "section_title": current_title, "text": "\n".join(buf)})
    return pages, ftype


def extract_text_from_bytes(filename: str, raw_bytes: bytes) -> Tuple[str, str]:
    pages, ftype = extract_pages_from_bytes(filename, raw_bytes)
    return "\n\n".join(p["text"] for p in pages).strip(), ftype


def chunk_text(text: str, chunk_size: int = 520, overlap: int = 80) -> List[str]:
    clean = " ".join((text or "").split())
    if not clean:
        return []
    if len(clean) <= chunk_size:
        return [clean]

    chunks: List[str] = []
    start = 0
    while start < len(clean):
        end = min(start + chunk_size, len(clean))
        if end < len(clean):
            last_period = clean.rfind(". ", start, end)
            last_space = clean.rfind(" ", start, end)
            split_at = last_period + 1 if last_period > start + chunk_size // 2 else last_space
            if split_at > start:
                end = split_at
        chunk = clean[start:end].strip()
        if chunk:
            chunks.append(chunk)
        if end >= len(clean):
            break
        start = max(end - overlap, start + 1)
    return chunks


def chunk_pages(
    pages: List[Dict],
    chunk_size: int = 520,
    overlap: int = 80,
) -> List[Dict]:
    results: List[Dict] = []
    for p in pages:
        parts = chunk_text(p["text"], chunk_size=chunk_size, overlap=overlap)
        for part in parts:
            results.append(
                {
                    "content": part,
                    "page_number": p.get("page_number", 1),
                    "section_title": p.get("section_title", ""),
                    "token_count": max(1, len(part.split()) * 4 // 3),
                }
            )
    return results
