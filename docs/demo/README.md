# Demo Evidence

This folder contains public-safe evidence from a local smoke test of the AI Ops
Automation Control Plane.

## What Was Tested

- FastAPI `/answer` happy path for an in-domain refund-policy question.
- FastAPI `/answer` low-confidence escalation for an in-scope knowledge gap.
- FastAPI `/answer` refusal for an off-topic question.
- FastAPI `/extract` against the committed clean invoice fixture.
- Browser UI smoke test for Swagger API docs.
- Browser UI smoke test for the n8n first-run setup surface.
- n8n `RAG Support Agent` confident-answer webhook path.
- n8n low-confidence escalation response and Postgres ticket creation.
- Developer validation gate: Ruff, mypy, and pytest.

## Files

- [`api/answer-refund.json`](api/answer-refund.json): cited in-domain answer.
- [`api/answer-low-confidence.json`](api/answer-low-confidence.json): in-scope knowledge gap routed to review.
- [`api/answer-off-topic.json`](api/answer-off-topic.json): off-topic refusal with no case creation.
- [`api/extract-clean-invoice.json`](api/extract-clean-invoice.json): invoice extraction response.
- [`api/n8n-low-confidence-response.json`](api/n8n-low-confidence-response.json): n8n escalation webhook response.
- [`api/n8n-escalation-ticket.txt`](api/n8n-escalation-ticket.txt): persisted human-review ticket evidence.
- [`api/validation.txt`](api/validation.txt): `ruff check . && mypy app && pytest -q` output.
- [`images/swagger-api-docs.png`](images/swagger-api-docs.png): FastAPI Swagger surface.
- [`images/swagger-answer-refund.png`](images/swagger-answer-refund.png): Swagger `/answer` execution.
- [`images/three-case-demo-summary.png`](images/three-case-demo-summary.png): final routing summary.
- [`images/slack-ops-escalation.png`](images/slack-ops-escalation.png): privacy-cropped Slack delivery proof.
- [`videos/three-case-workflow-demo.webm`](videos/three-case-workflow-demo.webm): live three-outcome walkthrough.
- [`images/n8n-setup.png`](images/n8n-setup.png): n8n owner setup screen.
- [`videos/api-and-ui-smoke.webm`](videos/api-and-ui-smoke.webm): short browser recording of the API/UI smoke path.

## Reproducing

From the repository root:

```powershell
docker compose -f docker-compose.yml -f docker-compose.local.yml up --build -d
docker compose -f docker-compose.yml -f docker-compose.local.yml exec -T tools python -m app.seed
docker compose -f docker-compose.yml -f docker-compose.local.yml exec -T tools sh -c "ruff check . && mypy app && pytest -q" | Set-Content -Encoding UTF8 docs\demo\api\validation.txt
node docs\demo\capture-demo.js
```

The capture script expects the `playwright` package and browser binaries to be
available. Set `CHROME_PATH` when you want to use a locally installed Chrome
instead of Playwright's bundled browser.
