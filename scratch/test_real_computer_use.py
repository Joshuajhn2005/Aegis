"""
AegisBot Acceptance Test Suite — Real Computer Use & Desktop Automation
Verifies:
1. Notepad launch & text write/save in approved directory
2. Calculator launch & mathematical computation
3. Chrome browser launch & search query
4. Permitted content extraction & summarization
5. Complete browser-to-desktop multistep workflow with human approval gate
6. Rejection of unauthorized actions (shell execution, path traversal, forbidden extensions)
7. Cancellation of an executing task
8. Emergency Stop halt and recovery
9. Genuine cryptographic Activity Receipt generation
10. Desktop accessibility perception & deterministic PII redaction
11. Microsoft Word COM document creation
12. Microsoft Excel COM spreadsheet creation
13. Microsoft PowerPoint COM presentation creation
14. FastAPI /desktop/* REST endpoints integration
"""

import hashlib
import json
import os
import sys
import unittest
from pathlib import Path

# Add project root to path
PROJECT_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PROJECT_ROOT))

from desktop_controller import (
    DesktopSecurityError,
    EmergencyStopTriggered,
    desktop_controller,
    emergency_stop,
    get_approved_directory,
    validate_destination_path,
)
from desktop_perception import desktop_perceiver, sanitize_text
from multistep_planner import MultistepPlanner, StepState, multistep_executor
from starlette.testclient import TestClient
os.environ["AEGIS_ENABLE_DIRECT_ACTIONS"] = "1"  # the API tests call /desktop/action
from server.main import app


class RealComputerUseAcceptanceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        os.environ["AEGIS_ENV"] = "test"
        emergency_stop.reset()
        cls.safe_dir = get_approved_directory()
        cls.client = TestClient(app, base_url="http://127.0.0.1:8000")

    def tearDown(self):
        emergency_stop.reset()

    # -------------------------------------------------------------------------
    # Test 1: Open Notepad and Write Sample Message
    # -------------------------------------------------------------------------
    def test_01_open_notepad_and_write_sample_message(self):
        filename = "acceptance_notepad_sample.txt"
        message = "AegisBot Real Computer Use — Acceptance Verification Message."
        result = desktop_controller.notepad_write_and_save(message, filename)

        self.assertEqual(result["status"], "success")
        self.assertEqual(result["filename"], filename)
        target_path = Path(result["file_path"])
        self.assertTrue(target_path.exists())
        self.assertEqual(target_path.read_text(encoding="utf-8"), message)
        self.assertGreater(result["pid"], 0)
        self.assertEqual(result["sha256"], hashlib.sha256(message.encode("utf-8")).hexdigest())

    # -------------------------------------------------------------------------
    # Test 2: Open Calculator and Compute Expression
    # -------------------------------------------------------------------------
    def test_02_open_calculator_and_compute(self):
        expr = "512 * 8 + 64"
        result = desktop_controller.calculator_compute(expr)

        self.assertEqual(result["status"], "computed")
        self.assertEqual(result["expression"], expr)
        self.assertEqual(result["result"], "4160")

    # -------------------------------------------------------------------------
    # Test 3: Open Chrome and Search for Artificial Intelligence
    # -------------------------------------------------------------------------
    def test_03_open_chrome_and_search_ai(self):
        query = "artificial intelligence"
        result = desktop_controller.browser_search(query, browser="chrome")

        self.assertEqual(result["status"], "opened_search")
        self.assertEqual(result["browser"], "chrome")
        self.assertIn("google.com/search?q=artificial+intelligence", result["url"])
        self.assertGreater(result["pid"], 0)

    # -------------------------------------------------------------------------
    # Test 4: Read and Summarize Permitted Content with PII Scrubbing
    # -------------------------------------------------------------------------
    def test_04_read_and_summarize_permitted_content(self):
        raw_page_text = (
            "Solar power generation increased by 24% globally in 2026. "
            "For billing contact user@example.com or call 555-019-2834. "
            "Internal token is sk-secret123456789012345."
        )
        clean_text, redactions = sanitize_text(raw_page_text)

        self.assertGreater(redactions, 0)
        self.assertNotIn("user@example.com", clean_text)
        self.assertNotIn("555-019-2834", clean_text)
        self.assertNotIn("sk-secret123456789012345", clean_text)
        self.assertIn("<REDACTED_EMAIL>", clean_text)
        self.assertIn("<REDACTED_PHONE>", clean_text)
        self.assertIn("<REDACTED_API_KEY>", clean_text)
        self.assertIn("Solar power generation", clean_text)

    # -------------------------------------------------------------------------
    # Test 5: Complete Browser-to-Desktop Multistep Workflow with Approval Gate
    # -------------------------------------------------------------------------
    def test_05_browser_to_desktop_multistep_workflow(self):
        cmd = "Search Google for renewable energy, summarize the information, open Notepad and save the summary."
        wf = multistep_executor.start_workflow(cmd)
        wf_id = wf["workflow_id"]

        # Verify it halted at the Human Verification Gate
        self.assertEqual(wf["status"], StepState.AWAITING_APPROVAL)
        self.assertIsNotNone(wf["pending_approval"])
        self.assertEqual(wf["pending_approval"]["step_id"], 3)
        self.assertIn("Notepad", wf["pending_approval"]["title"])

        # Explicitly grant approval
        res = multistep_executor.advance_workflow(wf_id, approved=True)

        self.assertEqual(res["status"], StepState.COMPLETED)
        self.assertGreaterEqual(len(res["created_files"]), 1)
        created_file = Path(res["created_files"][0])
        self.assertTrue(created_file.exists())

        receipt = res.get("activity_receipt")
        self.assertIsNotNone(receipt)
        self.assertTrue(receipt["success"])
        self.assertEqual(len(receipt["signature"]), 64)  # SHA-256 signature

    # -------------------------------------------------------------------------
    # Test 6: Rejection of Unauthorized Actions
    # -------------------------------------------------------------------------
    def test_06_reject_unauthorized_actions(self):
        # 1. Arbitrary shell binary
        with self.assertRaises(DesktopSecurityError):
            desktop_controller.launch_application("cmd.exe")

        with self.assertRaises(DesktopSecurityError):
            desktop_controller.launch_application("powershell")

        # 2. Directory traversal
        with self.assertRaises(DesktopSecurityError):
            validate_destination_path("../../windows/system32/malicious.txt", (".txt",))

        # 3. Disallowed extension
        with self.assertRaises(DesktopSecurityError):
            validate_destination_path("payload.bat", (".txt", ".md"))

        # 4. Dangerous shell characters in args
        with self.assertRaises(DesktopSecurityError):
            desktop_controller.launch_application("notepad", ["test.txt & dir"])

    # -------------------------------------------------------------------------
    # Test 7: Cancellation of an Executing Task
    # -------------------------------------------------------------------------
    def test_07_cancel_executing_task(self):
        cmd = "Search Google for quantum computing, summarize the information, open Notepad and save the summary."
        wf = multistep_executor.start_workflow(cmd)
        wf_id = wf["workflow_id"]

        # Cancel while awaiting approval
        canceled = multistep_executor.cancel_workflow(wf_id)
        self.assertEqual(canceled["status"], StepState.ABORTED)
        self.assertFalse(canceled["activity_receipt"]["success"])

    # -------------------------------------------------------------------------
    # Test 8: Emergency Stop Halts Automation & Recovers
    # -------------------------------------------------------------------------
    def test_08_emergency_stop_halts_automation(self):
        self.assertFalse(emergency_stop.is_stopped())

        # Trigger emergency stop
        emergency_stop.trigger()
        self.assertTrue(emergency_stop.is_stopped())

        # Any operation must raise EmergencyStopTriggered
        with self.assertRaises(EmergencyStopTriggered):
            desktop_controller.notepad_write_and_save("test", "test.txt")

        with self.assertRaises(EmergencyStopTriggered):
            desktop_controller.calculator_compute("2 + 2")

        with self.assertRaises(EmergencyStopTriggered):
            multistep_executor.start_workflow("Open Notepad")

        # Reset Emergency Stop
        emergency_stop.reset()
        self.assertFalse(emergency_stop.is_stopped())

        # Operations resume normally
        res = desktop_controller.calculator_compute("10 + 20")
        self.assertEqual(res["result"], "30")

    # -------------------------------------------------------------------------
    # Test 9: Genuine Cryptographic Activity Receipt Generation
    # -------------------------------------------------------------------------
    def test_09_generate_genuine_activity_receipt(self):
        task_name = "Automated System Audit"
        steps_log = [
            {"step_id": 1, "action": "PERCEIVE_DESKTOP", "status": "SUCCESS"},
            {"step_id": 2, "action": "VALIDATE_POLICY", "status": "APPROVED"},
        ]
        receipt = desktop_controller.generate_activity_receipt(task_name, steps_log, success=True)

        self.assertTrue(receipt["receipt_id"].startswith("rec_desktop_"))
        self.assertTrue(receipt["success"])
        self.assertEqual(receipt["task"], task_name)
        self.assertEqual(receipt["platform"], "Windows 11 / x64")
        self.assertEqual(len(receipt["signature"]), 64)

    # -------------------------------------------------------------------------
    # Test 10: Desktop Accessibility Perception & UI Tree Inspection
    # -------------------------------------------------------------------------
    def test_10_desktop_perception(self):
        active = desktop_perceiver.get_active_window_info()
        # active may be None in headless tests, but function must execute without crashing
        self.assertTrue(active is None or isinstance(active, dict))

        controls = desktop_perceiver.perceive_active_window_controls(max_elements=10)
        self.assertIn("status", controls)
        self.assertIn("elements", controls)
        self.assertIn("total_redactions", controls)

    # -------------------------------------------------------------------------
    # Test 11: Microsoft Word Integration (COM Automation)
    # -------------------------------------------------------------------------
    def test_11_microsoft_word_integration(self):
        title = "AegisBot Word Acceptance Document"
        text = "This document was generated and formatted using Microsoft Word COM automation."
        filename = "acceptance_word_doc.docx"

        result = desktop_controller.word_create_document(title, text, filename)
        self.assertEqual(result["status"], "success")
        self.assertEqual(result["app"], "Microsoft Word")
        target_path = Path(result["file_path"])
        self.assertTrue(target_path.exists())
        self.assertGreater(target_path.stat().st_size, 1000)

    # -------------------------------------------------------------------------
    # Test 12: Microsoft Excel Integration (COM Automation)
    # -------------------------------------------------------------------------
    def test_12_microsoft_excel_integration(self):
        sheet_title = "Metrics"
        headers = ["Category", "Status", "PassCount"]
        rows = [
            ["Security", "Verified", 24],
            ["Automation", "Verified", 14],
        ]
        filename = "acceptance_excel_sheet.xlsx"

        result = desktop_controller.excel_create_sheet(sheet_title, headers, rows, filename)
        self.assertEqual(result["status"], "success")
        self.assertEqual(result["app"], "Microsoft Excel")
        target_path = Path(result["file_path"])
        self.assertTrue(target_path.exists())
        self.assertEqual(result["rows_written"], 2)

    # -------------------------------------------------------------------------
    # Test 13: Microsoft PowerPoint Integration (COM Automation)
    # -------------------------------------------------------------------------
    def test_13_microsoft_powerpoint_integration(self):
        title = "AegisBot Privacy Presentation"
        bullets = [
            "On-Device Visual Perception",
            "Deterministic Privacy Filter",
            "Zero-Trust Policy Validation",
        ]
        filename = "acceptance_powerpoint_deck.pptx"

        result = desktop_controller.powerpoint_create_presentation(title, bullets, filename)
        self.assertEqual(result["status"], "success")
        self.assertEqual(result["app"], "Microsoft PowerPoint")
        target_path = Path(result["file_path"])
        self.assertTrue(target_path.exists())
        self.assertEqual(result["slides_count"], 2)

    # -------------------------------------------------------------------------
    # Test 14: FastAPI /desktop/* REST Endpoints Integration
    # -------------------------------------------------------------------------
    def test_14_server_desktop_endpoints(self):
        # 1. GET /desktop/status
        resp_status = self.client.get("/desktop/status")
        self.assertEqual(resp_status.status_code, 200)
        data = resp_status.json()
        self.assertEqual(data["status"], "connected")
        self.assertIn("notepad", data["supported_apps"])

        # 2. GET /desktop/perceive
        resp_perceive = self.client.get("/desktop/perceive")
        self.assertEqual(resp_perceive.status_code, 200)

        # 3. POST /desktop/plan
        resp_plan = self.client.post("/desktop/plan", json={"command": "Open Calculator and calculate 10 + 20"})
        self.assertEqual(resp_plan.status_code, 200)
        self.assertIn("workflow_id", resp_plan.json())

        # 4. POST /desktop/action (calculate)
        resp_act = self.client.post("/desktop/action", json={"action": "calculate", "params": {"expression": "25 * 4"}})
        self.assertEqual(resp_act.status_code, 200)
        self.assertEqual(resp_act.json()["result"]["result"], "100")

        # 5. POST /desktop/stop and /desktop/reset-stop
        resp_stop = self.client.post("/desktop/stop")
        self.assertEqual(resp_stop.status_code, 200)
        self.assertEqual(resp_stop.json()["status"], "stopped")

        resp_reset = self.client.post("/desktop/reset-stop")
        self.assertEqual(resp_reset.status_code, 200)
        self.assertEqual(resp_reset.json()["status"], "reset")


if __name__ == "__main__":
    print("======================================================================")
    print("      AEGISBOT REAL COMPUTER USE & DESKTOP AUTOMATION TESTS")
    print("======================================================================")
    suite = unittest.TestLoader().loadTestsFromTestCase(RealComputerUseAcceptanceTests)
    runner = unittest.TextTestRunner(verbosity=2)
    result = runner.run(suite)
    sys.exit(0 if result.wasSuccessful() else 1)
