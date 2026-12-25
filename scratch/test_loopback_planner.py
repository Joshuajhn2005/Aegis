"""Exercise the upstream failure contract without requiring a running model."""
import json
import os
import secrets
import socket
import sys
from contextlib import closing
from pathlib import Path
from unittest.mock import patch

from starlette.datastructures import Headers
from starlette.middleware.cors import CORSMiddleware
from starlette.requests import Request
from starlette.responses import Response

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
os.environ.setdefault("AEGIS_CLIENT_TOKEN", secrets.token_hex(32))
os.environ["AEGIS_ALLOWED_EXTENSION_ID"] = "abcdefghijklmnopabcdefghijklmnop"

from server import main
from server import ollama_client


def check_browser_boundary():
    cors = next(item for item in main.app.user_middleware if item.cls is CORSMiddleware)
    extension_origin = f"chrome-extension://{main.AEGIS_ALLOWED_EXTENSION_ID}"
    browser_headers = {
        "origin": extension_origin,
        "access-control-request-method": "POST",
        "access-control-request-headers": "content-type,x-aegis-token",
    }
    policy = CORSMiddleware(main.app, **cors.kwargs)
    assert policy.preflight_response(Headers(browser_headers)).status_code == 200
    browser_headers["origin"] = "https://untrusted.example"
    assert policy.preflight_response(Headers(browser_headers)).status_code == 400

    async def accepted(_):
        return Response(status_code=204)

    def run_gate(origin, token=None):
        headers = [(b"host", f"127.0.0.1:{main.SERVER_PORT}".encode()), (b"origin", origin.encode())]
        if token:
            headers.append((b"x-aegis-token", token.encode()))
        request = Request({"type": "http", "method": "POST", "path": "/plan", "headers": headers})
        return immediate(main.security_boundary_middleware(request, accepted))

    assert run_gate(extension_origin, main.ACTIVE_SESSION_TOKEN).status_code == 204
    assert run_gate(extension_origin).status_code == 403
    assert run_gate("chrome-extension://wrong", main.ACTIVE_SESSION_TOKEN).status_code == 403
    print("PASS: configured extension preflight and token accepted; untrusted origins and missing token rejected.")


def immediate(coroutine):
    with closing(coroutine) as pending:
        try:
            pending.send(None)
        except StopIteration as result:
            return result.value
    raise AssertionError("The in-process check unexpectedly yielded.")


def check_socket_failure(host):
    result = main.query_ollama("test", main.AEGIS_LLM_MODEL, host)
    assert result == {"success": False, "code": "OLLAMA_UNAVAILABLE"}, result
    print("PASS: real unavailable loopback connection maps to OLLAMA_UNAVAILABLE.")


def check_plan_generation_options():
    with patch.object(ollama_client, "HTTPConnection") as http:
        connection = http.return_value
        upstream = connection.getresponse.return_value.__enter__.return_value
        upstream.status = 200
        upstream.read.return_value = json.dumps({
            "thinking": '{"actions": []}', "response": ""
        }).encode()
        model = ollama_client.query_ollama(
            "Search for train schedules", main.AEGIS_LLM_MODEL,
            "http://127.0.0.1:11434", plan_only=True, response_schema=main.BROWSER_PLAN_SCHEMA
        )
        request = json.loads(connection.request.call_args.args[2])
        assert request["think"] is False and request["options"]["num_predict"] == 768
        assert "num_gpu" not in request["options"]
        assert request["format"] == main.BROWSER_PLAN_SCHEMA
        assert model["code"] == "OLLAMA_INVALID_RESPONSE"

        plan = {"actions": [{"type": "FOCUS", "target": {"id": "control_1"}}]}
        upstream.read.return_value = json.dumps({"response": json.dumps(plan), "done_reason": "length"}).encode()
        assert ollama_client.query_ollama("Plan", main.AEGIS_LLM_MODEL, "http://127.0.0.1:11434",
                                         plan_only=True)["code"] == "OLLAMA_INVALID_RESPONSE"
        upstream.read.return_value = json.dumps({"response": json.dumps(plan), "done_reason": "stop"}).encode()
        assert ollama_client.query_ollama("Plan", main.AEGIS_LLM_MODEL, "http://127.0.0.1:11434",
                                         plan_only=True, cpu_only=True) == {"success": True, "output": plan}
        assert json.loads(connection.request.call_args.args[2])["options"]["num_gpu"] == 0
        print("PASS: schema requested and browser plans with exhausted token limits or reasoning-only output rejected.")


def check_route_failure(host):
    payload = {
        "task": {"safeTaskRepresentation": "Search for train schedules"},
        "page": {"title": "Local search demo", "url": "http://127.0.0.1:8000/"},
        "domElements": [
            {"id": "control_1", "role": "TEXT_FIELD", "label": "Search", "privacyDecision": "ALLOW"}
        ],
    }

    async def receive():
        return {"type": "http.request", "body": json.dumps(payload).encode(), "more_body": False}

    async def call_inline(function, *args, **kwargs):
        return function(*args, **kwargs)

    request = Request({"type": "http", "method": "POST", "path": "/plan", "headers": [], "query_string": b""}, receive)
    # Invoke only the route in-process. Replace the scheduler, not the Ollama request.
    with patch.object(main, "run_in_threadpool", call_inline), patch.object(main, "AEGIS_OLLAMA_HOST", host):
        failure = immediate(main.generate_action_plan(request))
    body = json.loads(failure.body)
    assert failure.status_code == 503, body
    assert body["code"] == "OLLAMA_UNAVAILABLE" and "actions" not in body, body
    print("PASS: in-process /plan returns HTTP 503 with no actions.")


def check_local_search_plan():
    field = {"id": "control_1", "role": "TEXT_FIELD", "label": "Search", "privacyDecision": "ALLOW"}
    button = {"id": "control_2", "role": "BUTTON", "label": "Search", "privacyDecision": "ALLOW"}
    payload = {
        "task": {"safeTaskRepresentation": "Search for train schedules"},
        "page": {"title": "AegisBot Agent Test", "url": "http://127.0.0.1:8000/"},
        "domElements": [field, button],
    }

    async def receive():
        return {"type": "http.request", "body": json.dumps(payload).encode(), "more_body": False}

    headers = [
        (b"host", f"127.0.0.1:{main.SERVER_PORT}".encode()),
        (b"origin", f"chrome-extension://{main.AEGIS_ALLOWED_EXTENSION_ID}".encode()),
        (b"x-aegis-token", main.ACTIVE_SESSION_TOKEN.encode()),
    ]
    scope = {"type": "http", "method": "POST", "path": "/plan", "headers": headers, "query_string": b"desktop_demo=1"}
    request = Request(scope, receive)
    with patch.object(main, "query_ollama", side_effect=AssertionError("Search must not call Ollama")):
        result = immediate(main.security_boundary_middleware(request, main.generate_action_plan))
    assert result["status"] == "ok" and result["planner"] == "Local search planner"
    assert result["planValidation"]["stepsValidated"] == 3
    assert result["actions"] == [
        {"type": "FOCUS", "target": {"id": "control_1"}},
        {"type": "TYPE", "target": {"id": "control_1"}, "text": "train schedules"},
        {"type": "CLICK", "target": {"id": "control_2"}},
    ]
    payload["task"]["safeTaskRepresentation"] = "Search for 9876543210"
    unsafe_request = Request(scope, receive)
    blocked = immediate(main.security_boundary_middleware(unsafe_request, main.generate_action_plan))
    assert blocked.status_code == 400
    assert json.loads(blocked.body)["code"] == "INVALID_PRIVACY_PAYLOAD"
    assert b"9876543210" not in blocked.body
    payload["task"]["safeTaskRepresentation"] = "Search for train schedules"
    payload["domElements"] = [field]
    with patch.object(main, "query_ollama", side_effect=AssertionError("Desktop search must not fall back to Ollama")):
        rejected = immediate(main.security_boundary_middleware(Request(scope, receive), main.generate_action_plan))
    assert rejected.status_code == 409
    assert json.loads(rejected.body)["code"] == "DEMO_SEARCH_UNAVAILABLE"
    assert main.simple_search_actions("Search for trains then click the first result", [field, button]) is None
    assert main.simple_search_actions("Search for trains", [field, button, {**button, "id": "control_3"}]) is None
    assert main.simple_search_actions("Search for trains", [field, {**button, "privacyDecision": "BLOCK"}]) is None
    print("PASS: authenticated demo request returns a validated search plan without Ollama.")


def check_desktop_bridge():
    desktop_origin = None
    extension = f"chrome-extension://{main.AEGIS_ALLOWED_EXTENSION_ID}"

    def exchange(body, origin=desktop_origin, authenticated=True):
        async def receive():
            return {"type": "http.request", "body": json.dumps(body).encode(), "more_body": False}

        headers = [(b"host", f"127.0.0.1:{main.SERVER_PORT}".encode())]
        if origin:
            headers.append((b"origin", origin.encode()))
        if authenticated:
            headers.append((b"x-aegis-token", main.ACTIVE_SESSION_TOKEN.encode()))
        request = Request({"type": "http", "method": "POST", "path": "/bridge", "headers": headers}, receive)
        result = immediate(main.security_boundary_middleware(request, main.exchange_desktop_search))
        return result.status_code, json.loads(result.body)

    search = {"op": "submit", "query": "train schedules"}
    assert exchange(search, authenticated=False)[0] == 403
    assert exchange(search, extension)[0] == 403
    assert exchange({**search, "query": "person@example.test"})[0] == 400
    status, body = exchange(search)
    assert status == 200
    job_id = body["id"]
    assert exchange({"op": "claim"})[0] == 403
    assert exchange({"op": "claim"}, extension)[1]["job"] == {"id": job_id, "query": "train schedules"}
    assert exchange({"op": "claim"}, extension)[1]["job"] is None
    completion = {"op": "complete", "id": job_id, "outcome": "completed"}
    assert exchange(completion, extension)[0] == 400
    assert exchange({**completion, "verified": False}, extension)[0] == 409
    assert exchange({**completion, "verified": True}, extension) == (200, {"state": "completed"})
    assert exchange({"op": "status", "id": job_id}) == (200, {"state": "completed", "verified": True})
    print("PASS: authenticated one-shot demo search handoff and completion status.")


if __name__ == "__main__":
    check_browser_boundary()
    check_plan_generation_options()
    check_local_search_plan()
    check_desktop_bridge()
    with socket.socket() as unused:
        unused.bind(("127.0.0.1", 0))
        unavailable_host = f"http://127.0.0.1:{unused.getsockname()[1]}"
        check_socket_failure(unavailable_host)
        check_route_failure(unavailable_host)
