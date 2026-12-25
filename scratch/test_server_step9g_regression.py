"""
Regression test for FastAPI server with Step 9H telemetry additions (direct async calls).
"""
import asyncio
import json
import os
import sys

# Add project root to sys.path so server can be imported
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))

from server.main import app, health_check, get_config, generate_action_plan

class BrowserlessRequest:
    headers = {}

class MockRequest:
    def __init__(self, payload_dict):
        self._body = json.dumps(payload_dict).encode("utf-8")

    async def body(self):
        return self._body

async def run_tests():
    # 1. Health check
    h = health_check(BrowserlessRequest())
    assert h["status"] == "AegisBot test server running"
    print("✅ Health check passed")

    # 2. Config check
    c = get_config()
    assert "planner" in c
    print("✅ Config check passed")

    # 3. Blocked plan telemetry
    payload_blocked = {
        "page": {"title": "Sensitive Page", "url": "http://127.0.0.1:8000/negative-test.html"},
        "task": {"safeTaskRepresentation": "Search for something"},
        "domElements": [
            {"id": "userPass", "role": "PASSWORD_FIELD", "safeRepresentation": "[PASSWORD]", "privacyDecision": "BLOCK"}
        ],
        "fusionSummary": {
            "effectivePrivacyStatus": "TRANSMISSION BLOCKED — PRIVACY POLICY VIOLATION"
        }
    }
    res_blocked = await generate_action_plan(MockRequest(payload_blocked))
    assert res_blocked["status"] == "rejected"
    assert "processingTimeMs" in res_blocked
    assert "payloadSizeBytes" in res_blocked
    assert res_blocked["payloadSizeBytes"] > 0
    print(f"✅ Blocked plan returned telemetry: time={res_blocked['processingTimeMs']}ms size={res_blocked['payloadSizeBytes']}B")

    # 4. CAPTCHA plan telemetry
    payload_captcha = {
        "page": {"title": "Captcha Page", "url": "http://127.0.0.1:8000/captcha.html"},
        "task": {"safeTaskRepresentation": "Verify identity"},
        "domElements": [
            {"id": "recaptcha-box", "role": "CAPTCHA_CHALLENGE", "safeRepresentation": "BUTTON", "privacyDecision": "ALLOW"}
        ],
        "fusionSummary": {
            "effectivePrivacyStatus": "READY_FOR_SAFE_TRANSMISSION"
        }
    }
    res_captcha = await generate_action_plan(MockRequest(payload_captcha))
    assert res_captcha["status"] == "ok"
    assert "USER_INTERVENTION_REQUIRED" in res_captcha["actions"][0]["reason"]
    assert "processingTimeMs" in res_captcha
    assert "payloadSizeBytes" in res_captcha
    print(f"✅ CAPTCHA plan returned telemetry: time={res_captcha['processingTimeMs']}ms size={res_captcha['payloadSizeBytes']}B")

if __name__ == "__main__":
    asyncio.run(run_tests())
    print("\n🎉 All server regression tests passed cleanly!")
