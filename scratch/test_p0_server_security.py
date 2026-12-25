"""
AegisBot - Step 10A P0 Server Security & Localhost Hardening Test Suite

Verifies:
1. Host Header Validation (Anti-DNS Rebinding)
2. Origin Header Validation (Cross-Origin Protection against Malicious Web Origins)
3. Anti-CSRF / Client Capability Token Verification
4. Unredacted Raw Screenshot & Raw OCR Egress Rejection
5. Sanitized Image Dimension Bounds (Max 3840x2160)
6. Safe Error Response Sanitization (No tracebacks or secret reflection)
"""

import sys
import os
import json
import asyncio

# Add project root to sys.path
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))

os.environ["AEGIS_ENV"] = "test"
os.environ["AEGIS_CLIENT_TOKEN"] = "aegis_local_client_verified"

from server.main import app, ACTIVE_SESSION_TOKEN
from starlette.testclient import TestClient

client = TestClient(app)

total_tests = 0
passed_tests = 0

def assert_test(num, desc, condition, detail=""):
    global total_tests, passed_tests
    total_tests += 1
    if condition:
        print(f"  [PASS] Test {num}: {desc}")
        passed_tests += 1
    else:
        print(f"  [FAIL] Test {num}: {desc}")
        if detail:
            print(f"         Detail: {detail}")

print("======================================================================")
print("AEGISBOT STEP 10A — P0 SERVER SECURITY & LOCALHOST HARDENING")
print("======================================================================\n")

# -----------------------------------------------------------------------------
# AREA 1: Host Header Validation (Anti-DNS Rebinding)
# -----------------------------------------------------------------------------
print(">>> AREA 1: Host Header Validation (Anti-DNS Rebinding)")

# 1A: Loopback host is accepted
res_valid_host = client.get("/", headers={"host": "127.0.0.1:8000"})
assert_test(1, "Loopback Host header (127.0.0.1) accepted",
            res_valid_host.status_code == 200, f"Got status {res_valid_host.status_code}")

# 1B: Localhost host is accepted
res_localhost = client.get("/", headers={"host": "localhost:8000"})
assert_test(2, "Localhost Host header (localhost) accepted",
            res_localhost.status_code == 200, f"Got status {res_localhost.status_code}")

# 1C: Untrusted Host header is rejected fail-closed with 403 FORBIDDEN_HOST
res_bad_host = client.get("/", headers={"host": "attacker-dns-rebind.com"})
assert_test(3, "Untrusted Host header rejected with 403 FORBIDDEN_HOST",
            res_bad_host.status_code == 403 and res_bad_host.json().get("code") == "FORBIDDEN_HOST",
            f"Got status {res_bad_host.status_code}: {res_bad_host.text}")


# -----------------------------------------------------------------------------
# AREA 2: Origin Header & Anti-CSRF Validation
# -----------------------------------------------------------------------------
print("\n>>> AREA 2: Origin Header & Anti-CSRF Validation")

# 2A: Untrusted web origin rejected with 403 FORBIDDEN_ORIGIN
res_bad_origin = client.post(
    "/context",
    headers={"host": "127.0.0.1:8000", "origin": "http://malicious-website.com"},
    json={"task": "steal data"}
)
assert_test(4, "Untrusted web origin rejected with 403 FORBIDDEN_ORIGIN",
            res_bad_origin.status_code == 403 and res_bad_origin.json().get("code") == "FORBIDDEN_ORIGIN",
            f"Got status {res_bad_origin.status_code}: {res_bad_origin.text}")

# 2B: Allowed extension origin without client capability token rejected with 403
res_no_cap = client.post(
    "/context",
    headers={"host": "127.0.0.1:8000", "origin": "chrome-extension://abcdefghijklmnop"},
    json={"task": "run automation"}
)
assert_test(5, "Cross-origin request lacking capability header rejected with 403",
            res_no_cap.status_code == 403 and res_no_cap.json().get("code") in ("CAPABILITY_HEADER_REQUIRED", "UNAUTHORIZED_CAPABILITY"),
            f"Got status {res_no_cap.status_code}: {res_no_cap.text}")

# 2C: Allowed extension origin WITH client capability token is accepted
clean_context_payload = {
    "task": {"safeTaskRepresentation": "Search documentation"},
    "page": {"title": "Docs", "url": "http://127.0.0.1:8000/docs.html"},
    "domElements": [{"id": "search", "role": "TEXT_FIELD", "label": "Search docs", "safeRepresentation": "PUBLIC_TEXT_FIELD"}]
}
res_with_cap = client.post(
    "/context",
    headers={
        "host": "127.0.0.1:8000",
        "origin": "chrome-extension://abcdefghijklmnop",
        "x-aegis-token": ACTIVE_SESSION_TOKEN
    },
    json=clean_context_payload
)
assert_test(6, "Allowed extension origin with valid capability token accepted",
            res_with_cap.status_code == 200 and res_with_cap.json().get("status") == "received",
            f"Got status {res_with_cap.status_code}: {res_with_cap.text}")


# -----------------------------------------------------------------------------
# AREA 3: Unredacted Raw Screenshot & Image Bounds Enforcement
# -----------------------------------------------------------------------------
print("\n>>> AREA 3: Raw Screenshot & Image Dimension Enforcement")

# 3A: Payload with rawScreenshot rejected fail-closed
raw_shot_payload = {
    "task": {"safeTaskRepresentation": "Search docs"},
    "page": {"title": "Docs"},
    "rawScreenshot": "data:image/png;base64,UNREDACTED_IMAGE_BYTES_THAT_MUST_NEVER_LEAK"
}
res_raw_shot = client.post(
    "/context",
    headers={"host": "127.0.0.1:8000", "x-aegis-token": ACTIVE_SESSION_TOKEN},
    json=raw_shot_payload
)
assert_test(7, "Payload with rawScreenshot rejected with 400",
            res_raw_shot.status_code == 400 and "raw screenshot" in res_raw_shot.text.lower(),
            f"Got status {res_raw_shot.status_code}: {res_raw_shot.text}")

# 3B: Oversized sanitizedImage dimensions rejected fail-closed
oversized_img_payload = {
    "task": {"safeTaskRepresentation": "Search docs"},
    "page": {"title": "Docs"},
    "sanitizedImage": {
        "format": "png",
        "width": 5000,
        "height": 3000,
        "base64": "iVBORw0KGgoAAAANSUhEUg=="
    }
}
res_oversized = client.post(
    "/plan",
    headers={"host": "127.0.0.1:8000", "x-aegis-token": ACTIVE_SESSION_TOKEN},
    json=oversized_img_payload
)
assert_test(8, "Sanitized image with dimensions > 3840x2160 rejected with 400",
            res_oversized.status_code == 400 and "dimensions" in res_oversized.text.lower(),
            f"Got status {res_oversized.status_code}: {res_oversized.text}")

# 3C: Unsupported image format rejected
bad_fmt_payload = {
    "task": {"safeTaskRepresentation": "Search docs"},
    "page": {"title": "Docs"},
    "sanitizedImage": {
        "format": "bmp",
        "width": 800,
        "height": 600,
        "base64": "Qk0="
    }
}
res_bad_fmt = client.post(
    "/plan",
    headers={"host": "127.0.0.1:8000", "x-aegis-token": ACTIVE_SESSION_TOKEN},
    json=bad_fmt_payload
)
assert_test(9, "Unsupported image format (bmp) rejected with 400",
            res_bad_fmt.status_code == 400 and "unsupported" in res_bad_fmt.text.lower(),
            f"Got status {res_bad_fmt.status_code}: {res_bad_fmt.text}")


# -----------------------------------------------------------------------------
# AREA 4: Safe Error Sanitization
# -----------------------------------------------------------------------------
print("\n>>> AREA 4: Safe Error Sanitization")

# 4A: Error responses do not leak internal stack traces or Python files
assert_test(10, "Error response does not contain Python traceback",
            "traceback" not in res_bad_host.text.lower() and "file \"" not in res_bad_host.text.lower(),
            f"Error body: {res_bad_host.text}")

print("\n======================================================================")
print(f"RESULTS: {passed_tests} / {total_tests} P0 Server Security Tests Passed ({round((passed_tests / total_tests) * 100)}%)")
print("======================================================================")

if passed_tests != total_tests:
    sys.exit(1)
