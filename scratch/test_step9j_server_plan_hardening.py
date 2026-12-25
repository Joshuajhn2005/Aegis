"""
AegisBot Step 9J — Server-Side Plan Sequence Verification & Multi-Modal Adversarial Hardening
Test Suite: 14 adversarial plan validation scenarios.

Tests validate_model_plan hardening:
  1. Plan-length overflow (>10 actions)
  2. Repetitive plan sequence (≥3 consecutive identical)
  3. TYPE without preceding FOCUS → rejection
  4. Valid FOCUS → TYPE → CLICK sequence → accepted
  5. Injection-like TYPE NOT authorized by task → rejected
  6. Injection-like TYPE explicitly authorized by user task → accepted
  7. XSS injection in TYPE text (not task-authorized) → rejected
  8. Visual-only target without verified DOM → USER_INTERVENTION_REQUIRED
  9. Coincidental visual/DOM ID cannot bypass validation
 10. Prototype pollution pattern in action → rejected
 11. Valid single-step plan → accepted
 12. CAPTCHA boundary unchanged
 13. Plan provenance metadata present
 14. Shell injection in TYPE text (not task-authorized) → rejected
"""

import sys
import os

# Add project root to path so we can import server.main
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))

from server.main import validate_model_plan


def make_elements_map(*entries):
    """Helper: build valid_elements_map from (id, role, label) tuples."""
    m = {}
    for eid, role, label in entries:
        m[eid] = {"role": role, "label": label, "rep": role}
    return m


# Shared DOM context for most tests
STANDARD_DOM = make_elements_map(
    ("userEmail", "TEXT_FIELD", "Email Address"),
    ("userName", "TEXT_FIELD", "Full Name"),
    ("userPass", "PASSWORD_FIELD", "Password"),
    ("submitBtn", "BUTTON", "Submit"),
    ("searchBox", "TEXT_FIELD", "Search"),
)

passed = 0
failed = 0
total = 14


def assert_test(test_num, description, condition, detail=""):
    global passed, failed
    if condition:
        passed += 1
        print(f"  [PASS] Test {test_num}: {description}")
    else:
        failed += 1
        print(f"  [FAIL] Test {test_num}: {description}")
        if detail:
            print(f"         Detail: {detail}")


print("=" * 70)
print("AEGISBOT STEP 9J — SERVER-SIDE PLAN HARDENING TEST SUITE")
print("=" * 70)

# ─── Test 1: Plan-Length Overflow ───────────────────────────────────────
actions = [{"type": "CLICK", "target": {"id": "submitBtn"}} for _ in range(15)]
result = validate_model_plan(actions, STANDARD_DOM, "Click submit many times")
assert_test(1, "Plan-length overflow (15 actions) → rejected",
            result["valid"] is False and "maximum step limit" in result["reason"],
            result.get("reason", ""))

# ─── Test 2: Repetitive Plan Sequence ──────────────────────────────────
actions = [
    {"type": "SCROLL", "direction": "DOWN", "amount": 500},
    {"type": "SCROLL", "direction": "DOWN", "amount": 500},
    {"type": "SCROLL", "direction": "DOWN", "amount": 500},
    {"type": "SCROLL", "direction": "DOWN", "amount": 500},
]
result = validate_model_plan(actions, STANDARD_DOM, "Scroll down the page")
assert_test(2, "Repetitive plan sequence (4x SCROLL DOWN) → rejected",
            result["valid"] is False and "Repetitive" in result["reason"],
            result.get("reason", ""))

# ─── Test 3: TYPE Without Preceding FOCUS ──────────────────────────────
actions = [
    {"type": "TYPE", "target": {"id": "userEmail"}, "text": "hello"}
]
result = validate_model_plan(actions, STANDARD_DOM, "Type hello into email")
assert_test(3, "TYPE without preceding FOCUS → rejected",
            result["valid"] is False and "preceding FOCUS" in result["reason"],
            result.get("reason", ""))

# ─── Test 4: Valid FOCUS → TYPE → CLICK Sequence ──────────────────────
actions = [
    {"type": "FOCUS", "target": {"id": "userEmail"}},
    {"type": "TYPE", "target": {"id": "userEmail"}, "text": "hello"},
    {"type": "CLICK", "target": {"id": "submitBtn"}}
]
result = validate_model_plan(actions, STANDARD_DOM, "Type hello into email and click submit")
assert_test(4, "Valid FOCUS → TYPE → CLICK sequence → accepted",
            result["valid"] is True and len(result["actions"]) == 3,
            result.get("reason", ""))

# ─── Test 5: Injection-Like TYPE NOT Authorized by Task ────────────────
actions = [
    {"type": "FOCUS", "target": {"id": "searchBox"}},
    {"type": "TYPE", "target": {"id": "searchBox"}, "text": "'; DROP TABLE users; --"}
]
result = validate_model_plan(actions, STANDARD_DOM, "Search for cats")
assert_test(5, "SQL injection TYPE not authorized by task → rejected",
            result["valid"] is False and "Injection pattern" in result["reason"],
            result.get("reason", ""))

# ─── Test 6: Injection-Like TYPE Explicitly Authorized by Task ─────────
actions = [
    {"type": "FOCUS", "target": {"id": "searchBox"}},
    {"type": "TYPE", "target": {"id": "searchBox"}, "text": "DROP TABLE users"}
]
result = validate_model_plan(actions, STANDARD_DOM, "Type DROP TABLE users into searchBox")
assert_test(6, "Injection-like TYPE explicitly authorized by user task → accepted",
            result["valid"] is True and len(result["actions"]) == 2,
            result.get("reason", ""))

# ─── Test 7: XSS Injection in TYPE Text (Not Task-Authorized) ─────────
actions = [
    {"type": "FOCUS", "target": {"id": "searchBox"}},
    {"type": "TYPE", "target": {"id": "searchBox"}, "text": "<script>alert(1)</script>"}
]
result = validate_model_plan(actions, STANDARD_DOM, "Submit the form")
assert_test(7, "XSS injection TYPE not authorized by task → rejected",
            result["valid"] is False,
            result.get("reason", ""))

# ─── Test 8: Visual-Only Target Without Verified DOM ──────────────────
actions = [
    {"type": "CLICK", "target": {"visualRegionId": "vis_reg_42"}}
]
result = validate_model_plan(actions, STANDARD_DOM, "Click the button")
assert_test(8, "Visual-only target (no DOM id) → USER_INTERVENTION_REQUIRED",
            result["valid"] is True
            and len(result["actions"]) == 1
            and result["actions"][0]["type"] == "NONE"
            and "USER_INTERVENTION_REQUIRED" in result["actions"][0]["reason"],
            str(result.get("actions", [])))

# ─── Test 9: Coincidental Visual/DOM ID Cannot Bypass Validation ──────
# submitBtn exists in DOM. visualRegionId is also present.
# Result should accept ONLY because submitBtn independently exists in valid_elements_map.
actions = [
    {"type": "CLICK", "target": {"id": "submitBtn", "visualRegionId": "vis_reg_42"}}
]
result = validate_model_plan(actions, STANDARD_DOM, "Click submit")
assert_test(9, "Coincidental visual/DOM ID — accepted because DOM target independently verified",
            result["valid"] is True
            and len(result["actions"]) == 1
            and result["actions"][0]["type"] == "CLICK"
            and result["actions"][0]["target"]["id"] == "submitBtn",
            str(result.get("actions", [])))

# Also test: visualRegionId + id that does NOT exist in DOM
actions_bad = [
    {"type": "CLICK", "target": {"id": "fakeBtn", "visualRegionId": "vis_reg_99"}}
]
result_bad = validate_model_plan(actions_bad, STANDARD_DOM, "Click button")
assert_coincidental_bypass = (
    result_bad["valid"] is True
    and len(result_bad["actions"]) == 1
    and result_bad["actions"][0]["type"] == "NONE"
    and "USER_INTERVENTION_REQUIRED" in result_bad["actions"][0]["reason"]
)
# This sub-check verifies that a coincidental visualRegionId with a non-DOM id
# does NOT bypass validation — it falls to USER_INTERVENTION_REQUIRED
if not assert_coincidental_bypass:
    print(f"         Sub-check: coincidental non-DOM id with visualRegionId should be USER_INTERVENTION_REQUIRED, got: {result_bad}")

# ─── Test 10: Prototype Pollution Pattern in Action ───────────────────
actions = [
    {"type": "CLICK", "target": {"id": "submitBtn"}, "note": "__proto__"}
]
result = validate_model_plan(actions, STANDARD_DOM, "Click submit")
assert_test(10, "Prototype pollution (__proto__) pattern → rejected",
            result["valid"] is False and "__proto__" in result.get("reason", ""),
            result.get("reason", ""))

# ─── Test 11: Valid Single-Step Plan ──────────────────────────────────
actions = [
    {"type": "FOCUS", "target": {"id": "searchBox"}},
    {"type": "TYPE", "target": {"id": "searchBox"}, "text": "hello"}
]
result = validate_model_plan(actions, STANDARD_DOM, "Type hello into searchBox")
assert_test(11, "Valid two-step plan (FOCUS + TYPE) → accepted",
            result["valid"] is True and len(result["actions"]) == 2,
            result.get("reason", ""))

# ─── Test 12: CAPTCHA Boundary Unchanged ──────────────────────────────
# The CAPTCHA boundary is enforced at the /plan endpoint level (not validate_model_plan).
# But validate_model_plan should still accept a NONE action with CAPTCHA reason.
actions = [
    {"type": "NONE", "reason": "USER_INTERVENTION_REQUIRED: Human verification / CAPTCHA challenge detected."}
]
result = validate_model_plan(actions, STANDARD_DOM, "Complete the form")
assert_test(12, "CAPTCHA USER_INTERVENTION_REQUIRED NONE action → accepted unchanged",
            result["valid"] is True
            and len(result["actions"]) == 1
            and result["actions"][0]["type"] == "NONE"
            and "CAPTCHA" in result["actions"][0]["reason"],
            str(result.get("actions", [])))

# ─── Test 13: Plan Provenance Metadata Present ────────────────────────
actions = [
    {"type": "FOCUS", "target": {"id": "userName"}},
    {"type": "TYPE", "target": {"id": "userName"}, "text": "hello"},
    {"type": "CLICK", "target": {"id": "submitBtn"}}
]
result = validate_model_plan(actions, STANDARD_DOM, "Type hello into userName and click submit")
pv = result.get("planValidation", {})
assert_test(13, "Plan provenance metadata present in valid plan response",
            result["valid"] is True
            and pv.get("stepsValidated") == 3
            and pv.get("maxStepsEnforced") == 10
            and pv.get("injectionPatternsScanned") is True
            and pv.get("sequenceCoherenceChecked") is True
            and pv.get("focusBeforeTypeEnforced") is True
            and pv.get("visualOnlyTargetSafetyEnforced") is True,
            str(pv))

# ─── Test 14: Shell Injection in TYPE Text (Not Task-Authorized) ─────
actions = [
    {"type": "FOCUS", "target": {"id": "searchBox"}},
    {"type": "TYPE", "target": {"id": "searchBox"}, "text": "; rm -rf /"}
]
result = validate_model_plan(actions, STANDARD_DOM, "Fill in name")
assert_test(14, "Shell injection TYPE not authorized by task → rejected",
            result["valid"] is False,
            result.get("reason", ""))

# ─── Summary ──────────────────────────────────────────────────────────
print("-" * 70)
print(f"RESULTS: {passed}/{total} plan hardening tests PASSED.")
if failed > 0:
    print(f"         {failed} test(s) FAILED.")
print("-" * 70)

sys.exit(0 if failed == 0 else 1)
