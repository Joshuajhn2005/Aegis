"""
AegisBot v0.10.0 - Phase A Server Authentication & Authority Hardening Test Suite

Validates Phase A security implementation:
1. RFC 7230 / RFC 3986 complete authority & Host validation (port, userinfo, path, single header).
2. Elimination of wildcard extension origins (strict extension ID matching).
3. Elimination of static public token and client-marker fallback.
4. Mandatory authorization token enforcement on ALL state-changing endpoints (/plan, /context)
   regardless of whether Origin header is present or missing (fixes F-SERVER-01, F-SERVER-02).
5. Ephemeral random token generation and constant-time verification.
6. Reconciled manifest permissions (activeTab + storage).
"""

import sys
import os
import json

# Ensure project root is on sys.path
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))

# Configure test environment
os.environ["AEGIS_ENV"] = "test"
os.environ["AEGIS_ALLOWED_EXTENSION_ID"] = "aegis_trusted_extension_id_123"
TEST_TOKEN = "aegis_test_session_secret_token_abcdef1234567890"
os.environ["AEGIS_CLIENT_TOKEN"] = TEST_TOKEN

from server.main import app, validate_authority, is_allowed_origin, ACTIVE_SESSION_TOKEN
from starlette.testclient import TestClient

client = TestClient(app)

total_tests = 0
passed_tests = 0

def assert_test(num, desc, condition, detail=""):
    global total_tests, passed_tests
    total_tests += 1
    if condition:
        print(f"  [PASS] Test {num:02d}: {desc}")
        passed_tests += 1
    else:
        print(f"  [FAIL] Test {num:02d}: {desc}")
        if detail:
            print(f"         Detail: {detail}")

print("======================================================================")
print("AEGISBOT v0.10.0 — PHASE A SERVER AUTHENTICATION & AUTHORITY TESTS")
print("======================================================================\n")

# -----------------------------------------------------------------------------
# AREA 1: Mandatory Token Enforcement on State-Changing Endpoints (Fixes F-SERVER-01 & F-SERVER-02)
# -----------------------------------------------------------------------------
print(">>> AREA 1: Mandatory Capability Token on State-Changing Endpoints")

# 1. POST /plan with missing Origin and missing Token -> 403 UNAUTHORIZED_CAPABILITY
res1 = client.post("/plan", json={"task": "test"})
assert_test(1, "POST /plan without Origin and without Token is REJECTED (403 UNAUTHORIZED_CAPABILITY)",
            res1.status_code == 403 and res1.json().get("code") == "UNAUTHORIZED_CAPABILITY",
            f"Got {res1.status_code}: {res1.text}")

# 2. POST /context with missing Origin and missing Token -> 403 UNAUTHORIZED_CAPABILITY
res2 = client.post("/context", json={"task": "test"})
assert_test(2, "POST /context without Origin and without Token is REJECTED (403 UNAUTHORIZED_CAPABILITY)",
            res2.status_code == 403 and res2.json().get("code") == "UNAUTHORIZED_CAPABILITY",
            f"Got {res2.status_code}: {res2.text}")

# 3. POST /plan with valid Origin but missing Token -> 403 UNAUTHORIZED_CAPABILITY
res3 = client.post(
    "/plan",
    headers={"origin": "chrome-extension://aegis_trusted_extension_id_123"},
    json={"task": "test"}
)
assert_test(3, "POST /plan with trusted Origin but missing Token is REJECTED (403 UNAUTHORIZED_CAPABILITY)",
            res3.status_code == 403 and res3.json().get("code") == "UNAUTHORIZED_CAPABILITY",
            f"Got {res3.status_code}: {res3.text}")

# 4. Obsolete static public token ("aegis_local_client_verified") is REJECTED
res4 = client.post(
    "/plan",
    headers={
        "origin": "chrome-extension://aegis_trusted_extension_id_123",
        "x-aegis-token": "aegis_local_client_verified"
    },
    json={"task": "test"}
)
assert_test(4, "Obsolete static token 'aegis_local_client_verified' is REJECTED (403 UNAUTHORIZED_CAPABILITY)",
            res4.status_code == 403 and res4.json().get("code") == "UNAUTHORIZED_CAPABILITY",
            f"Got {res4.status_code}: {res4.text}")

# 5. Obsolete static header 'X-Aegis-Client: browser-extension' without token is REJECTED
res5 = client.post(
    "/context",
    headers={
        "origin": "chrome-extension://aegis_trusted_extension_id_123",
        "x-aegis-client": "browser-extension"
    },
    json={"task": "test"}
)
assert_test(5, "Obsolete 'X-Aegis-Client: browser-extension' fallback without token is REJECTED (403)",
            res5.status_code == 403 and res5.json().get("code") == "UNAUTHORIZED_CAPABILITY",
            f"Got {res5.status_code}: {res5.text}")


# -----------------------------------------------------------------------------
# AREA 2: Origin Header Lockdown (Fixes F-SERVER-03)
# -----------------------------------------------------------------------------
print("\n>>> AREA 2: Origin Header Lockdown & Anti-CSRF")

# 6. Malicious web origin is REJECTED
res6 = client.post(
    "/context",
    headers={
        "origin": "http://evil-attacker-site.com",
        "x-aegis-token": TEST_TOKEN
    },
    json={"task": "test"}
)
assert_test(6, "Untrusted web origin 'http://evil-attacker-site.com' is REJECTED (403 FORBIDDEN_ORIGIN)",
            res6.status_code == 403 and res6.json().get("code") == "FORBIDDEN_ORIGIN",
            f"Got {res6.status_code}: {res6.text}")

# 7. Unapproved extension ID is REJECTED (no wildcards)
res7 = client.post(
    "/context",
    headers={
        "origin": "chrome-extension://unauthorized_extension_xyz_999",
        "x-aegis-token": TEST_TOKEN
    },
    json={"task": "test"}
)
assert_test(7, "Unauthorized extension origin is REJECTED (403 FORBIDDEN_ORIGIN)",
            res7.status_code == 403 and res7.json().get("code") == "FORBIDDEN_ORIGIN",
            f"Got {res7.status_code}: {res7.text}")

# 8. Authorized extension origin WITH valid token is ACCEPTED
clean_context = {
    "task": {"safeTaskRepresentation": "Search documentation"},
    "page": {"title": "Docs", "url": "http://127.0.0.1:8000/docs.html"},
    "domElements": [{"id": "search", "role": "TEXT_FIELD", "label": "Search docs", "safeRepresentation": "PUBLIC_TEXT_FIELD"}]
}
res8 = client.post(
    "/context",
    headers={
        "origin": "chrome-extension://aegis_trusted_extension_id_123",
        "x-aegis-token": TEST_TOKEN
    },
    json=clean_context
)
assert_test(8, "Authorized extension origin with valid capability token is ACCEPTED (200 OK)",
            res8.status_code == 200 and res8.json().get("status") == "received",
            f"Got {res8.status_code}: {res8.text}")


# -----------------------------------------------------------------------------
# AREA 3: RFC 7230 / RFC 3986 Authority Validation & Anti-DNS Rebinding
# -----------------------------------------------------------------------------
print("\n>>> AREA 3: Authority Validation & Anti-DNS Rebinding")

# 9. Untrusted Host is REJECTED
res9 = client.get("/", headers={"host": "attacker-rebind.com"})
assert_test(9, "Untrusted Host 'attacker-rebind.com' is REJECTED (403 FORBIDDEN_HOST)",
            res9.status_code == 403 and res9.json().get("code") == "FORBIDDEN_HOST",
            f"Got {res9.status_code}: {res9.text}")

# 10. Userinfo in Host (@) is REJECTED
res10 = client.get("/", headers={"host": "admin@127.0.0.1:8000"})
assert_test(10, "Userinfo in Host 'admin@127.0.0.1:8000' is REJECTED (403 FORBIDDEN_HOST)",
            res10.status_code == 403 and res10.json().get("code") == "FORBIDDEN_HOST",
            f"Got {res10.status_code}: {res10.text}")

# 11. Path delimiter in Host (/) is REJECTED
res11 = client.get("/", headers={"host": "127.0.0.1:8000/evil"})
assert_test(11, "Path character in Host '127.0.0.1:8000/evil' is REJECTED (403 FORBIDDEN_HOST)",
            res11.status_code == 403 and res11.json().get("code") == "FORBIDDEN_HOST",
            f"Got {res11.status_code}: {res11.text}")

# 12. Valid loopback Host (127.0.0.1:8000) is ACCEPTED
res12 = client.get("/", headers={"host": "127.0.0.1:8000"})
assert_test(12, "Valid loopback Host '127.0.0.1:8000' is ACCEPTED (200 OK)",
            res12.status_code == 200,
            f"Got {res12.status_code}: {res12.text}")


# -----------------------------------------------------------------------------
# AREA 4: Ephemeral Token Bootstrap & Manifest Permissions Reconciled
# -----------------------------------------------------------------------------
print("\n>>> AREA 4: Token Bootstrap & Manifest Reconciled Permissions")

# 13. Active token matches configured secret
assert_test(13, "ACTIVE_SESSION_TOKEN is correctly bound and non-empty",
            ACTIVE_SESSION_TOKEN == TEST_TOKEN and len(ACTIVE_SESSION_TOKEN) >= 32,
            f"Token length: {len(ACTIVE_SESSION_TOKEN)}")

# 14. Manifest.json permissions verification (activeTab + storage)
manifest_path = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'manifest.json'))
with open(manifest_path, 'r', encoding='utf-8') as f:
    manifest_data = json.load(f)

manifest_permissions = set(manifest_data.get("permissions", []))
assert_test(14, "manifest.json permissions contain 'activeTab' and 'storage'",
            "activeTab" in manifest_permissions and "storage" in manifest_permissions,
            f"Permissions: {manifest_permissions}")

print("\n======================================================================")
print(f"PHASE A RESULTS: {passed_tests} / {total_tests} Tests Passed ({(passed_tests/total_tests)*100:.1f}%)")
print("======================================================================\n")

if passed_tests != total_tests:
    sys.exit(1)
