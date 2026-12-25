"""Regression tests for approval, direct actions, the event loop, arithmetic and typed text."""
import os
import sys
import threading
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
os.environ["AEGIS_ENV"] = "test"

from starlette.testclient import TestClient

from desktop_controller import DesktopSecurityError, desktop_controller, evaluate_arithmetic, spreadsheet_text
from multistep_planner import multistep_executor
from server import main

HEADERS = {"x-aegis-token": main.ACTIVE_SESSION_TOKEN}


class SafetyFixes(unittest.TestCase):
    def test_only_true_approves(self):
        with patch.object(multistep_executor.controller, "notepad_write_and_save") as write:
            workflow = multistep_executor.start_workflow("write 'hi' and save it as a.txt")
            for answer in ("no", "false", 1, 0, {}):
                result = multistep_executor.advance_workflow(workflow["workflow_id"], approved=answer)
                self.assertEqual(result["status"], "AWAITING_APPROVAL")
            write.assert_not_called()

    def test_direct_actions_are_off_by_default(self):
        with patch.object(desktop_controller, "type_into_active_window") as typing:
            response = TestClient(main.app).post("/desktop/action", headers=HEADERS,
                                                 json={"action": "type", "params": {"text": "x"}})
        self.assertEqual(response.status_code, 403)
        typing.assert_not_called()

    def test_stop_is_received_while_a_workflow_runs(self):
        started, stopped = threading.Event(), threading.Event()

        def slow(_command):
            started.set()
            return {"stopped_in_time": stopped.wait(10)}

        results = []
        with TestClient(main.app) as client, \
                patch.object(multistep_executor, "start_workflow", slow), \
                patch.object(main.emergency_stop, "trigger", stopped.set):
            worker = threading.Thread(target=lambda: results.append(
                client.post("/desktop/execute", headers=HEADERS, json={"command": "x"}).json()))
            worker.start()
            self.assertTrue(started.wait(5))
            self.assertEqual(client.post("/desktop/stop", headers=HEADERS).status_code, 200)
            worker.join(15)
        self.assertEqual(results, [{"stopped_in_time": True}])

    def test_arithmetic(self):
        self.assertEqual(evaluate_arithmetic("12 * (3 + 4) % 5"), 4)
        for expression in ("9**9**9", "__import__('os')", "(1).real"):
            with self.assertRaises(ValueError):
                evaluate_arithmetic(expression)
        with self.assertRaises(DesktopSecurityError):
            desktop_controller.calculator_compute("9**9**9")

    def test_spreadsheet_formulas_are_text(self):
        self.assertEqual(spreadsheet_text('=HYPERLINK("x")'), "'=HYPERLINK(\"x\")")
        self.assertEqual(spreadsheet_text("-5"), "-5")

    def test_typed_text_must_come_from_the_task(self):
        elements = {"f": {"role": "TEXT_FIELD", "rep": "TEXT_FIELD"}}

        def allowed(text, task):
            plan = [{"type": "FOCUS", "target": {"id": "f"}}, {"type": "TYPE", "target": {"id": "f"}, "text": text}]
            return main.validate_model_plan(plan, elements, task)["valid"]

        self.assertFalse(allowed("'; -- ../../ $(", "search for trains"))
        self.assertFalse(allowed("rain ear", "search for trains"))
        self.assertFalse(allowed("trains; search", "search for trains"))
        self.assertTrue(allowed("train schedules", "Search for train schedules."))
        self.assertTrue(allowed("schedules train", "Search for train schedules"))


if __name__ == "__main__":
    unittest.main()
