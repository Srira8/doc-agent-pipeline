import base64
import json
import os
import re

from anthropic import Anthropic
from dotenv import load_dotenv
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware

load_dotenv()

app = FastAPI(title="DocAgent Pipeline")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://localhost:3000", "http://127.0.0.1:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

client = Anthropic(api_key=os.getenv("ANTHROPIC_API_KEY"))
MODEL = "claude-sonnet-4-20250514"

IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp"}
IMAGE_MIME = {
    ".png":  "image/png",
    ".jpg":  "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
}
TEXT_EXTS = {".txt", ".csv", ".md"}


# ── File parsing helpers ──────────────────────────────────────────────────────

def file_ext(filename: str) -> str:
    return os.path.splitext(filename)[1].lower()


def pdf_to_base64_pngs(data: bytes) -> list[str]:
    import fitz  # PyMuPDF
    doc = fitz.open(stream=data, filetype="pdf")
    result = []
    for page in doc:
        pix = page.get_pixmap(dpi=150)
        result.append(base64.standard_b64encode(pix.tobytes("png")).decode())
    doc.close()
    return result


def docx_to_text(data: bytes) -> str:
    import docx
    from io import BytesIO
    doc = docx.Document(BytesIO(data))
    lines: list[str] = []
    for para in doc.paragraphs:
        if para.text.strip():
            lines.append(para.text)
    for table in doc.tables:
        for row in table.rows:
            lines.append("\t".join(cell.text for cell in row.cells))
    return "\n".join(lines)


def xlsx_to_text(data: bytes) -> str:
    import openpyxl
    from io import BytesIO
    wb = openpyxl.load_workbook(BytesIO(data), read_only=True, data_only=True)
    lines: list[str] = []
    for sheet in wb.worksheets:
        lines.append(f"=== Sheet: {sheet.title} ===")
        for row in sheet.iter_rows(values_only=True):
            row_str = "\t".join("" if v is None else str(v) for v in row)
            if row_str.strip():
                lines.append(row_str)
    wb.close()
    return "\n".join(lines)


# ── JSON parsing ──────────────────────────────────────────────────────────────

def parse_json_response(text: str) -> dict:
    text = text.strip()
    match = re.search(r"```(?:json)?\s*([\s\S]*?)```", text)
    if match:
        text = match.group(1).strip()
    return json.loads(text)


# ── Vision content builder ────────────────────────────────────────────────────

def vision_content(b64_images: list[str], prompt: str, media_type: str = "image/png") -> list:
    blocks: list = [
        {
            "type": "image",
            "source": {"type": "base64", "media_type": media_type, "data": b64},
        }
        for b64 in b64_images
    ]
    blocks.append({"type": "text", "text": prompt})
    return blocks


# ── Agents ────────────────────────────────────────────────────────────────────

def run_extractor(
    text: str | None,
    images: list[str] | None,
    media_type: str = "image/png",
) -> dict:
    system = (
        "You are a document extraction agent. "
        "Extract ALL structured information from this document. "
        "Return ONLY a valid JSON object with these fields: "
        "document_type, vendor, date, amount, parties, "
        "key_terms, line_items, payment_terms, and any other "
        "relevant fields you find. Be thorough."
    )
    prompt = "Extract all structured information from this document and return as JSON."

    if images:
        content = vision_content(images, prompt, media_type)
    else:
        content = f"{prompt}\n\nDocument:\n{text}"

    response = client.messages.create(
        model=MODEL,
        max_tokens=2048,
        system=system,
        messages=[{"role": "user", "content": content}],
    )
    return parse_json_response(response.content[0].text)


def run_validator(extracted: dict) -> dict:
    response = client.messages.create(
        model=MODEL,
        max_tokens=1024,
        system=(
            "You are a document validation agent. "
            "Given extracted document data, check for: missing required "
            "fields, inconsistencies, suspicious values, formatting issues. "
            "Return ONLY a valid JSON with: is_valid (bool), "
            "missing_fields (list), warnings (list), "
            "confidence_score (0-100), summary (string)"
        ),
        messages=[
            {
                "role": "user",
                "content": (
                    "Validate the following extracted document data and return a JSON report:\n\n"
                    f"{json.dumps(extracted, indent=2)}"
                ),
            }
        ],
    )
    return parse_json_response(response.content[0].text)


def run_decision(extracted: dict, validation: dict) -> dict:
    response = client.messages.create(
        model=MODEL,
        max_tokens=1024,
        system=(
            "You are a document decision agent. "
            "Based on extracted data and validation report, issue a final "
            "verdict. Return ONLY valid JSON with: verdict (APPROVED, "
            "FLAGGED, or REJECTED), confidence (0-100), reasoning (string), "
            "action_items (list of strings)"
        ),
        messages=[
            {
                "role": "user",
                "content": (
                    "Based on the extracted data and validation report below, issue a verdict:\n\n"
                    f"Extracted data:\n{json.dumps(extracted, indent=2)}\n\n"
                    f"Validation report:\n{json.dumps(validation, indent=2)}"
                ),
            }
        ],
    )
    return parse_json_response(response.content[0].text)


# ── Endpoint ──────────────────────────────────────────────────────────────────

@app.post("/process")
async def process_document(file: UploadFile = File(...)):
    filename  = file.filename or "document"
    extension = file_ext(filename)
    contents  = await file.read()

    text: str | None        = None
    images: list[str] | None = None
    media_type               = "image/png"

    try:
        if extension == ".pdf":
            images = pdf_to_base64_pngs(contents)

        elif extension in IMAGE_EXTS:
            images     = [base64.standard_b64encode(contents).decode()]
            media_type = IMAGE_MIME.get(extension, "image/png")

        elif extension in TEXT_EXTS:
            text = contents.decode("utf-8", errors="replace")

        elif extension == ".docx":
            text = docx_to_text(contents)

        elif extension == ".xlsx":
            text = xlsx_to_text(contents)

        else:
            # Graceful fallback — try plain UTF-8
            try:
                text = contents.decode("utf-8", errors="replace")
            except Exception:
                raise HTTPException(
                    status_code=400,
                    detail=f"Unsupported or unreadable file type: '{extension}'",
                )
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"File processing error: {exc}") from exc

    try:
        extracted  = run_extractor(text, images, media_type)
        validation = run_validator(extracted)
        decision   = run_decision(extracted, validation)

        return {
            "extractor": extracted,
            "validator": validation,
            "decision":  decision,
            "verdict":   decision.get("verdict", "FLAGGED"),
            "filename":  filename,
            "file_type": extension.lstrip("."),
        }
    except json.JSONDecodeError as exc:
        raise HTTPException(status_code=500, detail=f"Agent returned malformed JSON: {exc}") from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc
