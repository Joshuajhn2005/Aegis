import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from desktop_agent import DesktopAgent, TaskError, Workspace
from desktop_windows import open_start_app, recognize_speech
from server.ollama_client import query_ollama


class DesktopAgentTests(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        self.root = Path(self.folder.name)
        (self.root / "meeting notes.txt").write_text("Book the room by Friday.", encoding="utf-8")
        self.workspace = Workspace(self.root)
        self.agent = DesktopAgent("qwen3-vl:2b")

    def test_common_commands_work_without_model(self):
        with patch("desktop_agent.query_ollama") as model:
            self.assertEqual(self.agent.run("Find files containing notes", self.workspace), "meeting notes.txt")
            self.assertEqual(self.agent.run("Read meeting notes.txt", self.workspace), "Book the room by Friday.")
            model.assert_not_called()

    def test_summarization_keeps_document_in_the_local_model_request(self):
        with patch("desktop_agent.query_ollama", return_value={
            "success": True, "output": {"summary": "Reserve the room by Friday."}
        }) as model:
            log = []
            result = self.agent.run("Summarize meeting notes.txt", self.workspace, log.append)
            self.assertEqual(result, "Reserve the room by Friday.")
            prompt, _, endpoint = model.call_args.args
            self.assertIn("Book the room by Friday.", prompt)
            self.assertEqual(endpoint, "http://127.0.0.1:11434")
            self.assertTrue(model.call_args.kwargs["require_local_only"])
            self.assertNotIn("Book the room", "\n".join(log))

    def test_launches_named_windows_app_on_direct_instruction(self):
        with patch("desktop_agent.launch_system_app") as launch:
            self.agent.run("Open Calculator")
            launch.assert_called_once_with("calculator")

    def test_spoken_open_chrome_uses_windows_and_skips_ollama(self):
        with patch("desktop_agent.open_start_app", return_value="Google Chrome") as launch, patch("desktop_agent.query_ollama") as model:
            result = self.agent.run("Hey AegisBot, open Chrome.")
            self.assertEqual(result, "Requested Windows to open Google Chrome.")
            launch.assert_called_once_with("chrome")
            model.assert_not_called()

    def test_start_menu_resolution_uses_only_exact_installed_app(self):
        apps = [
            {"Name": "Google Chrome", "AppID": "Chrome"},
            {"Name": "Google Chrome Beta", "AppID": "Chrome.Beta"},
        ]
        with patch("desktop_windows.start_apps", return_value=apps), patch("desktop_windows.windows_script") as shell:
            self.assertEqual(open_start_app("chrome"), "Google Chrome")
            self.assertEqual(shell.call_args.kwargs["data"], "Chrome")
            shell.reset_mock()
            with self.assertRaises(TaskError):
                open_start_app("chrome --unsafe-flag")
            shell.assert_not_called()

    def test_open_downloads_and_desktop_actions_are_direct(self):
        with patch("desktop_agent.open_folder") as open_folder, patch("desktop_agent.set_desktop_visibility") as show:
            self.agent.run("Could you open Downloads please?")
            self.agent.run("Show desktop")
            self.agent.run("Restore windows")
            open_folder.assert_called_once_with("downloads")
            self.assertEqual([call.args for call in show.call_args_list], [(True,), (False,)])

    def test_no_windows_recognizer_uses_local_fallback(self):
        with patch("desktop_windows.windows_script", return_value='{"status":"no_recognizer"}'), patch(
            "desktop_voice.recognize_with_vosk", return_value="open chrome"
        ) as fallback:
            self.assertEqual(recognize_speech(), "open chrome")
            fallback.assert_called_once_with(None)

    def test_applies_entire_plan_policy_before_dispatch(self):
        with patch.object(self.agent, "ask_local_model", return_value={"actions": [
            {"tool": "find_files", "query": "notes"},
            {"tool": "read_text", "filename": "../outside.txt"}
        ]}), patch.object(self.workspace, "find") as find:
            with self.assertRaises(TaskError):
                self.agent.run("Find the notes and show this document", self.workspace)
            find.assert_not_called()

    def test_model_cannot_choose_unrequested_file_or_launch_an_app(self):
        for action in ({"tool": "read_text", "filename": "meeting notes.txt"},
                       {"tool": "open_app", "app": "notepad"}):
            with self.subTest(tool=action["tool"]), patch.object(
                self.agent, "ask_local_model", return_value={"actions": [action]}
            ), patch.object(self.agent, "execute") as execute:
                with self.assertRaises(TaskError):
                    self.agent.run("Help me with an unrelated local task", self.workspace)
                execute.assert_not_called()

    def test_cannot_read_without_workspace_or_follow_path(self):
        for task, workspace in (
            ("Read meeting notes.txt", None),
            (r"Read C:\Users\outside.txt", self.workspace),
            ("Read ../outside.txt", self.workspace),
            ("Read notes.txt:stream.txt", self.workspace),
            ("Read NUL.txt", self.workspace),
        ):
            with self.subTest(task=task), self.assertRaises(TaskError):
                self.agent.run(task, workspace)

    def test_notepad_draft_saves_exact_text_and_opens_saved_file(self):
        task = 'Open Notepad, write “Review tomorrow’s train schedule,” and save it as Draft.txt in my selected folder.'
        path = self.root / "Draft.txt"
        activity = []
        with patch("desktop_agent.system_directory", return_value=self.root), patch(
            "desktop_agent.subprocess.Popen"
        ) as open_notepad, patch("desktop_agent.query_ollama") as model:
            self.agent.run(task, self.workspace, activity.append)
            self.assertEqual(path.read_bytes(), "Review tomorrow’s train schedule,".encode())
            open_notepad.assert_called_once_with([str(self.root / "notepad.exe"), str(path)], cwd=self.root)
            model.assert_not_called()
        self.assertIn("Saved Draft.txt", activity)

    def test_notepad_draft_replacement_requires_approval(self):
        task = 'Open Notepad, write "New text", and save it as draft.txt in my selected folder.'
        path = self.root / "draft.txt"
        path.write_text("Original", encoding="utf-8")
        with patch("desktop_agent.system_directory", return_value=self.root), patch("desktop_agent.subprocess.Popen"):
            with self.assertRaisesRegex(TaskError, "existing file was kept"):
                self.agent.run(task, self.workspace)
            self.assertEqual(path.read_text(encoding="utf-8"), "Original")

            def change_while_confirming(destination):
                destination.write_text("Changed while confirming", encoding="utf-8")
                return True

            with self.assertRaisesRegex(TaskError, "destination changed"):
                self.agent.run(task, self.workspace, confirm_replace=change_while_confirming)
            self.assertEqual(path.read_text(encoding="utf-8"), "Changed while confirming")
            self.agent.run(task, self.workspace, confirm_replace=lambda _: True)
            self.assertEqual(path.read_text(encoding="utf-8"), "New text")
        self.assertFalse(list(self.root.glob(".aegis-draft-*")))

    def test_notepad_draft_requires_folder_and_plain_filename(self):
        task = 'Open Notepad, write "Test", and save it as draft.txt in my selected folder.'
        with self.assertRaisesRegex(TaskError, "Choose a folder"):
            self.agent.run(task)
        with self.assertRaises(TaskError):
            self.agent.run(task.replace("draft.txt", "../draft.txt"), self.workspace)

    def test_brave_command_submits_search_and_waits_for_completion(self):
        with patch("desktop_agent.HTTPConnection") as http, patch("desktop_agent.query_ollama") as model:
            response = http.return_value.getresponse.return_value.__enter__.return_value
            response.status = 200
            response.read.side_effect = [b'{"id":"draft-job"}', b'{"state":"completed","verified":true}']
            result = self.agent.run("Search Brave for train schedules", browser_token="local-test-token")
            self.assertEqual(result, "Search executed for: train schedules")
            messages = [
                json.loads(call.args[2]) for call in http.return_value.request.call_args_list
            ]
            self.assertEqual(messages, [
                {"op": "submit", "query": "train schedules"},
                {"op": "status", "id": "draft-job"},
            ])
            model.assert_not_called()

    def test_brave_command_saves_only_a_verified_demo_result(self):
        task = "Search Brave for train schedules and save the result as browser-result.txt"
        destination = self.workspace.root / "browser-result.txt"
        with patch("desktop_agent.HTTPConnection") as http:
            response = http.return_value.getresponse.return_value.__enter__.return_value
            response.status = 200
            response.read.side_effect = [b'{"id":"draft-job"}', b'{"state":"completed","verified":false}']
            with self.assertRaisesRegex(TaskError, "did not verify"):
                self.agent.run(task, self.workspace, browser_token="local-test-token")
            self.assertFalse(destination.exists())

            response.read.side_effect = [b'{"id":"draft-job"}', b'{"state":"completed","verified":true}']
            result = self.agent.run(task, self.workspace, browser_token="local-test-token")
            self.assertIn(str(destination), result)
            self.assertEqual(destination.read_text(encoding="utf-8"), "Search executed for: train schedules")

    def test_rejects_non_loopback_model_configuration(self):
        agent = DesktopAgent("qwen3-vl:2b", "http://example.com:11434")
        with self.assertRaises(TaskError):
            agent.run("Summarize meeting notes.txt", self.workspace)

    def test_missing_local_model_surfaces_a_task_error(self):
        with patch("desktop_agent.query_ollama", return_value={
            "success": False, "code": "OLLAMA_UNAVAILABLE"
        }):
            with self.assertRaisesRegex(TaskError, "Could not reach local Ollama"):
                self.agent.run("Summarize meeting notes.txt", self.workspace)

    def test_model_prompt_is_withheld_if_cloud_is_enabled_or_unknown(self):
        for http_status, body in ((200, b'{"cloud":{"disabled":false}}'), (404, b''), (200, b'{}')):
            with self.subTest(status=http_status, body=body), patch("server.ollama_client.HTTPConnection") as http:
                connection = http.return_value
                response = connection.getresponse.return_value.__enter__.return_value
                response.status, response.read.return_value = http_status, body
                result = query_ollama("private content", "qwen3-vl:2b", "http://127.0.0.1:11434", require_local_only=True)
                self.assertEqual(result["code"], "OLLAMA_PRIVACY_UNVERIFIED")
                connection.request.assert_called_once_with("GET", "/api/status")


if __name__ == "__main__":
    unittest.main(verbosity=2)
