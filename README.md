# DocAgent Pipeline

A 3-agent autonomous document processing pipeline built with FastAPI and React + Vite.

## Architecture

```
POST /process
    │
    ├── Agent 1 — Extractor   →  extracts vendor, date, amount, parties, key_terms
    ├── Agent 2 — Validator   →  checks completeness & consistency, returns confidence score
    └── Agent 3 — Decision    →  issues APPROVED / FLAGGED / REJECTED with reasoning
```

All three agents use **claude-sonnet-4-20250514** via the Anthropic Python SDK and run sequentially.

---

## Prerequisites

- Python 3.9+
- Node.js 18+
- An [Anthropic API key](https://console.anthropic.com/)

---

## Setup & Run

### 1 — Backend

```bash
cd backend

# Create and activate a virtual environment (recommended)
python -m venv .venv
source .venv/bin/activate   # Windows: .venv\Scripts\activate

# Install dependencies
pip install -r requirements.txt

# Add your API key
cp .env.example .env
# Edit .env and set ANTHROPIC_API_KEY=your_key_here

# Start the server (runs on http://localhost:8000)
uvicorn main:app --reload
```

### 2 — Frontend

Open a **separate terminal**:

```bash
cd frontend
npm install
npm run dev
# Runs on http://localhost:5173
```

### 3 — Open the app

Visit **http://localhost:5173** in your browser.

---

## API

### `POST /process`

**Request body:**
```json
{ "document": "Invoice text or any document…" }
```

**Response:**
```json
{
  "extractor": { "vendor": "…", "date": "…", "amount": "…", "parties": [], "key_terms": [] },
  "validator": { "is_valid": true, "missing_fields": [], "warnings": [], "confidence_score": 95, "summary": "…" },
  "decision":  { "verdict": "APPROVED", "confidence": 92, "reasoning": "…", "action_items": [] },
  "verdict":   "APPROVED"
}
```

---

## Project Structure

```
doc-agent-pipeline/
├── backend/
│   ├── main.py            # FastAPI app — 3 sequential agents
│   ├── requirements.txt
│   ├── .env               # create from .env.example
│   └── .env.example
└── frontend/
    ├── src/
    │   ├── App.jsx        # Pipeline UI
    │   └── App.css        # Dark industrial theme
    └── index.html         # Google Fonts (Syne, JetBrains Mono)
```
