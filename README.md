# AI Ops Automation Control Plane

[![CI](https://github.com/esterkane/ai-ops-automation-control-plane/actions/workflows/ci.yml/badge.svg)](https://github.com/esterkane/ai-ops-automation-control-plane/actions/workflows/ci.yml)

A self-hosted AI operations control plane that runs **n8n** workflows against a
**FastAPI + pgvector** knowledge service. It produces grounded answers with
citations, escalates in-scope knowledge gaps to Slack and Postgres, refuses
off-topic requests without creating operational noise, and extracts structured
data from business documents.

The stack runs locally with deterministic fallbacks, so the API, workflow routing,
and tests work without external AI credentials. OpenAI and Anthropic are optional
providers for production-style embeddings and responses.

## Demo

[![Three-case RAG support workflow demo](docs/demo/images/three-case-demo-summary.png)](docs/demo/videos/three-case-workflow-demo.webm)

**[Watch the 35-second end-to-end workflow demo](docs/demo/videos/three-case-workflow-demo.webm)**

The recording exercises all three routing outcomes through the application: a
grounded answer, an in-scope escalation that creates a review ticket and Slack
notification, and an off-topic refusal with no side effects. See the
[reproduction steps and captured evidence](docs/demo/README.md).

---

## Architecture

```mermaid
flowchart LR
    subgraph sources["Inbound"]
        IN["Email / Web form<br/>Chat / Schedule"]
    end

    subgraph host["Self-hosted host — Docker Compose"]
        direction LR
        N8N["n8n :5678<br/>AI Agents · Switch · If<br/>HTTP · Postgres nodes"]
        TOOLS["FastAPI tools :8000<br/>/ingest · /search<br/>/answer · /extract"]
        PG[("Postgres 16 + pgvector<br/>app schema · n8n schema")]
        N8N -->|HTTP| TOOLS
        TOOLS -->|SQL · vectors| PG
        N8N -->|SQL| PG
    end

    subgraph llm["LLM provider"]
        LLM["OpenAI / Anthropic<br/>(LiteLLM-compatible)"]
    end

    subgraph out["Notifications & humans"]
        SLACK["Slack<br/>#ops · #hr"]
        GMAIL["Gmail"]
    end

    IN --> N8N
    TOOLS -.embeddings / answers.-> LLM
    N8N -.AI Agent nodes.-> LLM
    N8N -->|notify · escalate · report| SLACK
    N8N -->|daily report| GMAIL
    SLACK -->|low-confidence review| HUMAN(["Human reviewer"])
```

### Services

| Service    | Image / build              | Port  | Role |
|------------|----------------------------|-------|------|
| `n8n`      | `n8nio/n8n:latest`         | 5678  | Workflow orchestration, AI agent nodes, integrations. State stored in Postgres (`n8n` schema). |
| `postgres` | `pgvector/pgvector:pg16`   | 5432  | Metadata + RAG vector store (`app` schema). |
| `tools`    | local `./tools` FastAPI    | 8000  | Custom AI logic n8n calls over HTTP. |

---

## Quick start

```bash
cp .env.example .env       # then edit secrets
make up                    # build + start the stack
make logs                  # tail logs
make seed                  # load the demo knowledge base
make down                  # stop
```

### Local URLs

| What            | URL                              | Notes |
|-----------------|----------------------------------|-------|
| n8n editor      | http://localhost:5678            | Create the owner account on first launch; the login persists in the n8n data volume. |
| Tools API       | http://localhost:8088            | Host port 8088 → container 8000. |
| Tools API docs  | http://localhost:8088/docs       | Swagger UI. |
| Tools health    | http://localhost:8088/health     | Liveness + provider check. |
| Postgres        | `localhost:55432`                | Host 55432 → container 5432. `POSTGRES_USER` / `POSTGRES_DB` in `.env`. |

> Host ports are remapped (8088, 55432) to avoid colliding with services already
> bound to 8000/5432 on the dev machine. Inside the compose network the services
> still talk to each other on their native ports (`tools:8000`, `postgres:5432`).

---

## RAG knowledge base API

The `tools` service exposes an evidence-first retrieval pipeline. Load the demo
knowledge base first (`make seed`), then:

| Endpoint | Method | Purpose |
|---|---|---|
| `/ingest` | POST | Chunk + embed text documents, upsert into pgvector (idempotent per `source`). |
| `/ingest/file` | POST | Same, for a single uploaded `.pdf`/`.txt`/`.md` file (`multipart/form-data`). |
| `/search` | POST | **Hybrid** retrieval: pgvector cosine + Postgres full-text, fused with reciprocal rank fusion. |
| `/answer` | POST | Returns `answered`, `escalated`, or `off_topic`; only in-scope knowledge gaps reach human review. |

```bash
# Ask a question (cited answer + confidence)
curl -s -X POST http://localhost:8088/answer \
  -H "Content-Type: application/json" \
  -d '{"query":"What is the refund window for monthly plans?"}'
```

```jsonc
{
  "answer": "... refund within 14 days of purchase ... (sources: [1], [2])",
  "citations": [{"source": "product_faq.md", "chunk_id": 12, "title": "...", "score": 0.0164}],
  "outcome": "answered",
  "low_confidence": false,
  "confidence": 0.75
}
```

**Confidence** is the best of vector cosine similarity and lexical term coverage.
Below `RAG_LOW_CONFIDENCE_THRESHOLD` (default `0.35`), an in-scope question is
`escalated`; an unrelated question is `off_topic` and refused without a ticket.

## Document extraction API

| Endpoint | Method | Purpose |
|---|---|---|
| `/extract` | POST | Accept an invoice/form PDF, pull structured fields (vendor, invoice number, dates, currency, total, line items), validate, flag missing fields, and persist valid invoices to `app.invoices`. |

```bash
curl -s -X POST http://localhost:8088/extract \
  -F "file=@tools/tests/fixtures/clean_invoice.pdf;type=application/pdf"
```

```jsonc
{
  "extraction": {
    "vendor": "ACME Industrial Supplies Ltd", "invoice_number": "INV-2024-0042",
    "invoice_date": "2024-05-17", "currency": "USD", "total": 268.80,
    "line_items": [{"description": "Steel brackets", "quantity": 10, "unit_price": 12.5, "amount": 125.0}]
  },
  "low_confidence": false, "missing_fields": [], "persisted": true, "invoice_id": 3
}
```

A document that isn't an invoice (no invoice number + total) is flagged
`low_confidence: true` and **not** persisted — no garbage rows. Sample PDFs live in
`tools/tests/fixtures/` (regenerate with `python -m scripts.make_sample_invoices`).

### Offline by default, real LLMs when keyed
With placeholder API keys the service uses a **deterministic local embedding** and an
**extractive answerer** so the suite is demoable with zero setup. Set a real
`OPENAI_API_KEY` (or `ANTHROPIC_API_KEY` + `LLM_PROVIDER=anthropic`) and it switches to
`text-embedding-3-small` and the chat model automatically — no code changes.

---

## Repository layout

```
ai-ops-automation-control-plane/
├── docker-compose.yml        # n8n + postgres(pgvector) + tools
├── Makefile                  # up / down / logs / seed / test / fmt
├── .env.example              # every required variable (copy to .env)
├── postgres/init/01-init.sql # schemas + documents/leads/tickets/invoices tables
├── tools/                    # FastAPI microservice
│   ├── app/                  # main, config, db, models, embeddings, llm, rag, extraction, service, seed
│   ├── scripts/              # make_sample_invoices.py (generates fixture PDFs)
│   └── tests/                # test_health, test_rag, test_extract (+ fixtures/, conftest)
├── workflows/                # importable n8n workflow JSON exports
├── docs/                     # diagrams, case study, security, screenshots
└── .claude/skills/           # the 5 build skills for this project
```

---

## What this demonstrates

| Skill demonstrated | Where it lives |
|---|---|
| **AI agents** | n8n AI Agent nodes in the [triage](workflows/inbound-triage-agent.json) and [daily report](workflows/ops-daily-report.json) workflows. |
| **LLM orchestration** | Provider-agnostic [`llm.py`](tools/app/llm.py) / [`embeddings.py`](tools/app/embeddings.py) (OpenAI/Anthropic + offline fallback). |
| **RAG with citations** | Hybrid retrieval ([`/search`](tools/app/db.py)) + grounded, cited [`/answer`](tools/app/service.py). |
| **Document automation** | [`/extract`](tools/app/extraction.py): invoice PDF → validated structured JSON → `app.invoices`. |
| **n8n automation** | Three [importable workflows](workflows/README.md) as code. |
| **API integration** | n8n HTTP Request nodes → FastAPI; Slack + Gmail nodes. |
| **Reporting automation** | Scheduled [ops daily report](workflows/ops-daily-report.md) → Slack + email. |
| **Notifications** | Slack `#ops` / `#hr` posts across workflows. |
| **Human-in-the-loop** | Three-way routing answers grounded questions, escalates in-scope gaps, and refuses off-topic requests ([rag-support-agent](workflows/rag-support-agent.md)). |
| **Self-hosting / security** | On-prem Docker Compose, gitignored secrets, localhost-bound DB — see [SECURITY.md](SECURITY.md). |

For the full story — problem, before/after, and outcomes — see the [case study](CASE-STUDY.md).

## Project skills

The repo includes reusable Claude Code skills under `.claude/skills/` for
scaffolding the infrastructure, building the RAG service, adding document
extraction and n8n workflows, and producing portfolio documentation.
