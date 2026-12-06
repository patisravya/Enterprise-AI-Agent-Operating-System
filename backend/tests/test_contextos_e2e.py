import os
import sys
import uuid
import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from app.main import app


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


def _login_acme(client: TestClient):
    resp = client.post(
        "/api/auth/login",
        json={"email": "sravya@acmetech.io", "password": "contextos-demo"},
    )
    assert resp.status_code == 200
    data = resp.json()
    org_id = data["user"]["organizations"][0]["id"]
    return {
        "Authorization": f"Bearer {data['access_token']}",
        "X-Organization-Id": org_id,
    }, data["refresh_token"], org_id


def test_health_and_no_public_demo_session(client: TestClient):
    resp = client.get("/api/health")
    assert resp.status_code == 200
    assert resp.json()["status"] == "ok"

    # Public unauthenticated demo-session must not exist
    demo = client.post("/api/auth/demo-session")
    assert demo.status_code in (404, 405)

    # Protected endpoints reject unauthenticated requests
    unauth = client.get("/api/agents")
    assert unauth.status_code == 401


def test_register_refresh_rotation_reuse_detection_and_logout(client: TestClient):
    unique_email = f"architect-{uuid.uuid4().hex[:8]}@enterprise.test"
    long_pw = "secure-password-" + ("x" * 80)
    reg = client.post(
        "/api/auth/register",
        json={
            "email": f"  {unique_email}  ",
            "password": long_pw,
            "full_name": "Test Architect",
            "organization_name": "TestCorp AI",
        },
    )
    assert reg.status_code == 201
    rt1 = reg.json()["refresh_token"]
    at1 = reg.json()["access_token"]
    assert rt1 and at1

    # Duplicate email returns 400
    dup = client.post(
        "/api/auth/register",
        json={"email": unique_email, "password": "password123", "full_name": "Dup"},
    )
    assert dup.status_code == 400

    # Refresh token rotation issues new token pair
    ref = client.post("/api/auth/refresh", json={"refresh_token": rt1})
    assert ref.status_code == 200
    rt2 = ref.json()["refresh_token"]
    at2 = ref.json()["access_token"]
    assert rt2 != rt1

    # Reusing already-rotated rt1 triggers reuse detection and revokes rt2 family
    reuse = client.post("/api/auth/refresh", json={"refresh_token": rt1})
    assert reuse.status_code == 401
    revoked_rt2 = client.post("/api/auth/refresh", json={"refresh_token": rt2})
    assert revoked_rt2.status_code == 401

    # Re-login and logout cleanly
    login = client.post("/api/auth/login", json={"email": unique_email, "password": long_pw})
    assert login.status_code == 200
    logout = client.post(
        "/api/auth/logout",
        headers={"Authorization": f"Bearer {login.json()['access_token']}"},
        json={"refresh_token": login.json()["refresh_token"]},
    )
    assert logout.status_code == 200


def test_tenant_isolation_across_organizations(client: TestClient):
    acme_headers, _, acme_org_id = _login_acme(client)
    acme_agents = client.get("/api/agents", headers=acme_headers).json()
    target_agent_id = acme_agents[0]["id"]

    # Register isolated tenant B
    email_b = f"tenantb-{uuid.uuid4().hex[:8]}@isolated.test"
    reg_b = client.post(
        "/api/auth/register",
        json={"email": email_b, "password": "password123", "full_name": "Tenant B", "organization_name": "Tenant B Org"},
    )
    assert reg_b.status_code == 201
    token_b = reg_b.json()["access_token"]
    org_b_id = reg_b.json()["user"]["organizations"][0]["id"]

    # Tenant B cannot impersonate Acme org header
    cross_org = client.get(
        "/api/agents",
        headers={"Authorization": f"Bearer {token_b}", "X-Organization-Id": acme_org_id},
    )
    assert cross_org.status_code == 403

    # Tenant B cannot read Acme's agent from Tenant B context
    cross_agent = client.get(
        f"/api/agents/{target_agent_id}",
        headers={"Authorization": f"Bearer {token_b}", "X-Organization-Id": org_b_id},
    )
    assert cross_agent.status_code == 404


def test_rag_pipeline_citations_and_assistant_streaming(client: TestClient):
    headers, _, _ = _login_acme(client)

    # Upload text knowledge and verify chunking, version history, and re-index
    doc_resp = client.post(
        "/api/context/text",
        headers=headers,
        json={
            "title": "Zero Trust Architecture Policy",
            "content": "# Access Controls\nAll production Kubernetes clusters require hardware mTLS and short-lived OIDC tokens.",
            "category": "Security",
        },
    )
    assert doc_resp.status_code == 201
    doc_id = doc_resp.json()["id"]

    vers = client.get(f"/api/context/documents/{doc_id}/versions", headers=headers)
    assert vers.status_code == 200
    assert len(vers.json()) >= 1

    reindex = client.post(
        f"/api/context/documents/{doc_id}/reindex",
        headers=headers,
        json={"chunk_size": 300, "chunk_overlap": 40},
    )
    assert reindex.status_code == 200
    assert reindex.json()["version"] == "1.1"

    # Hybrid semantic + keyword retrieval returns page citations
    search = client.post(
        "/api/context/search",
        headers=headers,
        json={"query": "Kubernetes hardware mTLS OIDC tokens", "mode": "hybrid", "score_threshold": 0.1},
    )
    assert search.status_code == 200
    results = search.json()["results"]
    assert len(results) >= 1
    assert "page_number" in results[0]

    # Out-of-domain strict threshold returns empty results rather than bogus hits
    empty_search = client.post(
        "/api/context/search",
        headers=headers,
        json={"query": "quantum banana photosynthesis recipe xyzzy", "mode": "keyword", "score_threshold": 0.5},
    )
    assert empty_search.status_code == 200
    assert empty_search.json()["results"] == []

    # AI Assistant multi-turn SSE streaming
    conv = client.post("/api/assistant/conversations", headers=headers, json={"title": "Security QA"}).json()
    conv_id = conv["id"]
    with client.stream(
        "POST",
        f"/api/assistant/conversations/{conv_id}/messages/stream",
        headers=headers,
        json={"content": "What does our Zero Trust policy say about Kubernetes mTLS?"},
    ) as stream_resp:
        assert stream_resp.status_code == 200
        body = "".join(stream_resp.iter_text())
        assert '"type": "citations"' in body
        assert '"type": "done"' in body

    conv_detail = client.get(f"/api/assistant/conversations/{conv_id}", headers=headers).json()
    assert len(conv_detail["messages"]) == 2
    assert len(conv_detail["messages"][1]["citations"]) >= 1

    # Delete test doc & conversation
    client.delete(f"/api/context/documents/{doc_id}", headers=headers)
    client.delete(f"/api/assistant/conversations/{conv_id}", headers=headers)


def test_langgraph_agents_workflows_tools_and_evaluations(client: TestClient):
    headers, _, _ = _login_acme(client)

    # Overview includes document_count & workflow_stats from stored records
    overview = client.get("/api/analytics/overview", headers=headers)
    assert overview.status_code == 200
    assert overview.json()["kpis"]["document_count"] >= 5
    assert overview.json()["workflow_stats"]["total_workflows"] >= 2

    # Register agent with objective & run via LangGraph
    new_ag = client.post(
        "/api/agents",
        headers=headers,
        json={
            "name": "Policy Audit Bot",
            "description": "Audits HR policies",
            "objective": "Identify carryover discrepancies with citations",
            "agent_type": "Compliance",
            "model_name": "meta/llama-3.1-70b-instruct",
            "system_prompt": "Cite policy chunks.",
        },
    )
    assert new_ag.status_code == 201
    agent_id = new_ag.json()["id"]
    assert new_ag.json()["objective"] == "Identify carryover discrepancies with citations"

    exec_res = client.post(
        f"/api/agents/{agent_id}/execute",
        headers=headers,
        json={"prompt": "What is the PTO carryover cap?", "use_tools": False},
    )
    assert exec_res.status_code == 200
    assert exec_res.json()["status"] == "completed"

    # SSRF validation blocks cloud metadata endpoint registration
    ssrf_tool = client.post(
        "/api/tools",
        headers=headers,
        json={
            "name": "Bad Metadata Connector",
            "protocol": "rest",
            "endpoint_url": "http://169.254.169.254/latest/meta-data/",
            "description": "Unsafe",
        },
    )
    assert ssrf_tool.status_code == 400

    # Create conditional + LLM workflow and duplicate/execute/delete it
    wf_create = client.post(
        "/api/workflows",
        headers=headers,
        json={
            "name": "Conditional LLM Pipeline",
            "nodes": [
                {"node_key": "n_start", "node_type": "start", "label": "Input", "position_x": 0, "position_y": 0},
                {"node_key": "n_ctx", "node_type": "context", "label": "RAG", "position_x": 150, "position_y": 0},
                {"node_key": "n_llm", "node_type": "llm", "label": "Direct LLM", "position_x": 300, "position_y": 0},
                {"node_key": "n_cond", "node_type": "condition", "label": "Check", "position_x": 450, "position_y": 0},
                {"node_key": "n_end", "node_type": "end", "label": "Output", "position_x": 600, "position_y": 0},
            ],
            "edges": [
                {"source_node_key": "n_start", "target_node_key": "n_ctx"},
                {"source_node_key": "n_ctx", "target_node_key": "n_llm"},
                {"source_node_key": "n_llm", "target_node_key": "n_cond"},
                {"source_node_key": "n_cond", "target_node_key": "n_end", "condition_label": "pass"},
            ],
        },
    )
    assert wf_create.status_code == 201
    wf_id = wf_create.json()["id"]

    wf_exec = client.post(
        f"/api/workflows/{wf_id}/execute",
        headers=headers,
        json={"prompt": "Summarize employee leave policy carryover"},
    )
    assert wf_exec.status_code == 200
    assert wf_exec.json()["status"] == "completed"
    assert len(wf_exec.json()["steps"]) >= 5

    wf_dup = client.post(f"/api/workflows/{wf_id}/duplicate", headers=headers)
    assert wf_dup.status_code == 201
    client.delete(f"/api/workflows/{wf_dup.json()['id']}", headers=headers)
    client.delete(f"/api/workflows/{wf_id}", headers=headers)
    client.delete(f"/api/agents/{agent_id}", headers=headers)
