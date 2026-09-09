"""Workflow JSON contract tests.

These tests protect the n8n handoff points that are easy to break while editing
workflow exports by hand.
"""

from __future__ import annotations

import json
import pathlib
from typing import Any

ROOT = pathlib.Path(__file__).resolve().parents[2]
WORKFLOWS = pathlib.Path("/workflows") if pathlib.Path("/workflows").exists() else ROOT / "workflows"


def _workflow(name: str) -> dict[str, Any]:
    path = WORKFLOWS / name
    return json.loads(path.read_text(encoding="utf-8"))


def test_rag_support_routes_all_three_answer_outcomes() -> None:
    workflow = _workflow("rag-support-agent.json")
    off_topic_outputs = workflow["connections"]["Off topic?"]["main"]
    refused_nodes = {connection["node"] for connection in off_topic_outputs[0]}
    in_scope_nodes = {connection["node"] for connection in off_topic_outputs[1]}
    low_conf_outputs = workflow["connections"]["Low confidence?"]["main"][0]
    low_conf_nodes = {connection["node"] for connection in low_conf_outputs}

    assert refused_nodes == {"Respond: Off Topic"}
    assert in_scope_nodes == {"Low confidence?"}
    assert "Respond: Escalated" in low_conf_nodes
    assert "Escalate to Slack" in low_conf_nodes
    assert "Create Escalation Ticket" in low_conf_nodes
    assert "Escalate to Slack" not in workflow["connections"]
    assert "Create Escalation Ticket" not in workflow["connections"]
