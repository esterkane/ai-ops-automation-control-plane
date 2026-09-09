# RAG Support Agent

Answers support questions from the internal knowledge base with citations,
**escalates in-scope knowledge gaps**, and refuses unrelated questions without
creating operational noise.

## Trigger
- **Webhook: Support Chat** (`POST /webhook/support`) — JSON body with `query`
  (or `text`). Uses `responseMode: responseNode`, so a Respond node returns the reply.

## Data flow
```
Webhook: Support Chat
      │
      ▼
Call /answer (RAG)  ── HTTP POST tools:8000/answer  {query, top_k:5}
      │   returns { answer, citations, outcome, low_confidence, confidence }
      ▼
Off topic?  (If — checks $json.outcome)
   ├─ true  ─▶ Respond: Off Topic  (no Slack alert or ticket)
   └─ false ─▶ Low confidence?
                  ├─ true  ─▶ Slack + high-priority ticket ─▶ Respond: Escalated
                  └─ false ─▶ Respond: Cited Answer
```

## Why this matters
The FastAPI `/answer` endpoint separates topic relevance from evidence confidence.
`outcome` is `answered`, `escalated`, or `off_topic`. Only an in-scope query below
`RAG_LOW_CONFIDENCE_THRESHOLD` is routed to a human.

## Nodes
| Node | Type | Notes |
|---|---|---|
| Webhook: Support Chat | `webhook` | `responseMode: responseNode`. |
| Call /answer (RAG) | `httpRequest` | POSTs JSON to the tools service. |
| Off topic? | `if` (v2) | Refuses `outcome: off_topic` without creating a case. |
| Low confidence? | `if` (v2) | Boolean check on `low_confidence`. |
| Escalate to Slack | `slack` | Posts an in-scope knowledge gap to `#ops`. |
| Create Escalation Ticket | `postgres` (insert) | High-priority knowledge-gap ticket. |
| Response nodes | `respondToWebhook` | Refused, escalated, or cited-answer response. |

## Credentials
- **SupportBrain Postgres** (`postgres`)
- **Slack account** (`slackApi`)
- (`/answer` itself calls the LLM provider configured in the tools service `.env` —
  no n8n LLM credential is needed for this workflow.)

## Test it
```bash
# In-domain question (seed the KB first: `make seed`)
curl -s -X POST http://localhost:5678/webhook/support \
  -H "Content-Type: application/json" \
  -d '{"query":"What is the refund window for monthly plans?"}'
# → cited answer returned directly

# In-scope knowledge gap
curl -s -X POST http://localhost:5678/webhook/support \
  -H "Content-Type: application/json" \
  -d '{"query":"Can SupportBrain connect to Salesforce?"}'
# → low confidence → posted to #ops + ticket created → "escalated" response

# Off-topic question
curl -s -X POST http://localhost:5678/webhook/support \
  -H "Content-Type: application/json" \
  -d '{"query":"What is the boiling point of mercury on Jupiter?"}'
# → refused; no Slack alert and no ticket
```
