"""
AegisBot AI Provider Abstraction (v0.11.0 Maker Edition)
Provides unified interface for:
1. Deterministic on-device planner (100% offline, zero-dependency, guaranteed availability)
2. Local Ollama VLM/LLM provider (privacy-preserving loopback AI)
There is deliberately no cloud provider: task data never leaves this computer.

Principle: The device perceives first. Deterministic privacy layer decides what leaves.
Untrusted models only propose plans; policy boundary validates every action.
"""

import json
import logging
import os
import re
import time
from typing import Dict, List, Optional, Any, Tuple

from server.ollama_client import query_ollama

logger = logging.getLogger("AegisBot.AIProvider")

# Approved domain allowlist for navigation actions
APPROVED_DOMAINS = {
    "google.com", "www.google.com",
    "wikipedia.org", "en.wikipedia.org",
    "github.com",
    "huggingface.co",
    "developer.mozilla.org",
    "127.0.0.1", "localhost"
}

ALLOWED_DESKTOP_APPS = {
    "notepad": "Notepad",
    "calculator": "Calculator",
    "calc": "Calculator"
}


class DeterministicPlanner:
    """
    Deterministic command parser and plan generator.
    Guarantees that AegisBot functions out of the box even when no AI model or API key is available.
    """

    @classmethod
    def parse_intent(cls, user_task: str) -> Dict[str, Any]:
        """Extracts normalized intent and parameters from natural language command while preserving text casing."""
        text = user_task.strip()

        # 1. Search intent
        search_match = re.search(r"(?:search\s+(?:for\s+|google\s+for\s+)?|google\s+|find\s+)(.+?)(?:\s+on\s+google|\s+in\s+browser|[.!?])?$", text, re.IGNORECASE)
        if search_match and not re.search(r"\b(?:files?|folders?|apps?)\b", text, re.IGNORECASE):
            query = search_match.group(1).strip()
            query = re.sub(r'^["\']|["\']$', '', query).strip()
            return {
                "type": "SEARCH",
                "query": query,
                "description": f"Perform search for query: '{query}'",
                "permissions": ["activeTab:interact"]
            }

        # 2. Scroll intent
        if re.search(r"\bscroll\s+(?:down|to\s+bottom|page\s+down)\b", text, re.IGNORECASE) or text.lower() in ["scroll down", "page down", "down"]:
            return {
                "type": "SCROLL",
                "direction": "DOWN",
                "amount": 500,
                "description": "Scroll webpage down by 500px",
                "permissions": ["activeTab:scroll"]
            }
        if re.search(r"\bscroll\s+(?:up|to\s+top|page\s+up)\b", text, re.IGNORECASE) or text.lower() in ["scroll up", "page up", "up"]:
            return {
                "type": "SCROLL",
                "direction": "UP",
                "amount": 500,
                "description": "Scroll webpage up by 500px",
                "permissions": ["activeTab:scroll"]
            }

        # 3. Summarize / Read intent
        if re.search(r"\b(?:summarize|summary|summarise)\b", text, re.IGNORECASE):
            target = "page" if re.search(r"\b(?:page|article|tab)\b", text, re.IGNORECASE) else "text"
            return {
                "type": "SUMMARIZE",
                "target": target,
                "description": "Summarize permitted webpage readable text",
                "permissions": ["activeTab:read_content"]
            }
        if re.search(r"\b(?:read|extract|get)\s+(?:the\s+)?(?:page|content|article|text)\b", text, re.IGNORECASE):
            return {
                "type": "READ_CONTENT",
                "description": "Read permitted webpage readable text",
                "permissions": ["activeTab:read_content"]
            }

        # 4. Open website / navigate
        nav_match = re.search(r"(?:open|navigate\s+to|go\s+to)\s+(?:website\s+|page\s+)?([a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(?:/[^\s]*)?|https?://[^\s]+|wikipedia|google|github)", text, re.IGNORECASE)
        if nav_match:
            dest = nav_match.group(1).strip()
            dest_lower = dest.lower()
            if dest_lower == "wikipedia":
                url = "https://en.wikipedia.org"
            elif dest_lower == "google":
                url = "https://www.google.com"
            elif dest_lower == "github":
                url = "https://github.com"
            elif not dest.startswith("http://") and not dest.startswith("https://"):
                url = f"https://{dest}"
            else:
                url = dest
            return {
                "type": "NAVIGATE",
                "url": url,
                "description": f"Navigate browser to approved website: {url}",
                "permissions": ["tabs:navigate"]
            }

        # 5. Tab management
        if re.search(r"\b(?:open|create|new)\s+tab\b", text, re.IGNORECASE):
            return {
                "type": "TAB_NEW",
                "description": "Open new browser tab",
                "permissions": ["tabs:create"]
            }
        if re.search(r"\b(?:close|remove)\s+(?:this\s+|current\s+)?tab\b", text, re.IGNORECASE):
            return {
                "type": "TAB_CLOSE",
                "description": "Close current active tab",
                "permissions": ["tabs:close"]
            }

        # 6. Notepad write draft (checked before simple open app)
        draft_match = re.search(r'''(?:open\s+)?notepad[,\s]+write\s+(?:"([^"]+)"|“([^”]+)”|'([^']+)')''', text, re.IGNORECASE)
        if draft_match:
            draft_text = draft_match.group(1) or draft_match.group(2) or draft_match.group(3) or ""
            return {
                "type": "DESKTOP_NOTEPAD_WRITE",
                "text": draft_text,
                "description": f"Open Notepad and write user-approved draft ({len(draft_text)} chars)",
                "permissions": ["desktop:notepad_write"]
            }

        # 7. Desktop application launch
        app_match = re.search(r"\b(?:open|launch|start)\s+(notepad|calculator|calc)\b", text, re.IGNORECASE)
        if app_match:
            app_key = app_match.group(1).lower()
            app_name = ALLOWED_DESKTOP_APPS.get(app_key, "Notepad")
            return {
                "type": "DESKTOP_OPEN_APP",
                "app": app_name,
                "description": f"Launch approved desktop application: {app_name}",
                "permissions": ["desktop:open_allowlisted_app"]
            }

        # 8. Click element
        click_match = re.search(r"\b(?:click|press|tap)\s+(?:on\s+)?(?:the\s+)?(.+?)[.!?]?$", text, re.IGNORECASE)
        if click_match:
            target_label = click_match.group(1).strip()
            return {
                "type": "CLICK",
                "target_label": target_label,
                "description": f"Click element matching '{target_label}'",
                "permissions": ["activeTab:interact"]
            }

        # 9. Type/Fill field
        type_match = re.search(r'''\b(?:type|enter|fill)\s+(?:"([^"]+)"|'([^']+)'|([^\s]+))\s+(?:in|into)\s+(?:the\s+)?(.+?)[.!?]?$''', text, re.IGNORECASE)
        if type_match:
            text_to_type = type_match.group(1) or type_match.group(2) or type_match.group(3)
            field_label = type_match.group(4).strip()
            return {
                "type": "TYPE",
                "text": text_to_type,
                "target_label": field_label,
                "description": f"Type '{text_to_type}' into field '{field_label}'",
                "permissions": ["activeTab:interact"]
            }

        return {
            "type": "UNKNOWN",
            "description": f"General task request: '{text}'",
            "permissions": ["activeTab:inspect"]
        }

    @classmethod
    def generate_plan(cls, intent: Dict[str, Any], dom_elements: List[Dict], valid_elements_map: Dict) -> Tuple[List[Dict], str]:
        """
        Generates validated actions list based on parsed intent and inspected DOM elements.
        """
        itype = intent.get("type", "UNKNOWN")

        # Handle SEARCH
        if itype == "SEARCH":
            query = intent.get("query", "")
            # Find input field with role TEXT_FIELD or search/query semantics
            search_input_id = None
            search_button_id = None

            # First pass: search field matching search label or id
            for elem in dom_elements:
                eid = elem.get("id")
                role = elem.get("role", "")
                label = elem.get("label", "").lower()
                eid_lower = str(eid).lower()
                is_input = role in ("TEXT_FIELD", "INPUT") or "search" in eid_lower or "query" in eid_lower or "q" == eid_lower
                
                if elem.get("privacyDecision") != "ALLOW" or elem.get("sensitivity", "PUBLIC") != "PUBLIC":
                    continue

                if is_input and not search_input_id:
                    if "search" in label or "query" in label or "find" in label or eid_lower in ("search", "q", "query", "searchbox", "search-input"):
                        search_input_id = eid

            # Fallback pass for input if none matched specifically
            if not search_input_id:
                for elem in dom_elements:
                    role = elem.get("role", "")
                    if role in ("TEXT_FIELD", "INPUT") and elem.get("privacyDecision") == "ALLOW":
                        search_input_id = elem.get("id")
                        break

            # Find matching search/submit button
            for elem in dom_elements:
                eid = elem.get("id")
                role = elem.get("role", "")
                label = elem.get("label", "").lower()
                eid_lower = str(eid).lower()
                if role == "BUTTON" and elem.get("privacyDecision") == "ALLOW":
                    if "search" in label or "submit" in label or "go" in label or "search" in eid_lower:
                        search_button_id = eid
                        break

            actions = []
            if search_input_id:
                actions.append({"type": "FOCUS", "target": {"id": search_input_id}})
                actions.append({"type": "TYPE", "target": {"id": search_input_id}, "text": query})
                if search_button_id and search_button_id != search_input_id:
                    actions.append({"type": "CLICK", "target": {"id": search_button_id}})
                return actions, f"Plan: Focus #{search_input_id}, Type '{query}', Click submit"
            else:
                return [{"type": "NONE", "reason": f"No eligible search field found on current page for query '{query}'."}], "No search input found"

        # Handle SCROLL
        if itype == "SCROLL":
            direction = intent.get("direction", "DOWN")
            amount = intent.get("amount", 500)
            actions = [{"type": "SCROLL", "direction": direction, "amount": amount}]
            return actions, f"Plan: Scroll {direction} by {amount}px"

        # Handle CLICK
        if itype == "CLICK":
            target_label = intent.get("target_label", "").lower()
            matched_id = None
            # Look for button/link with matching label or id
            for elem in dom_elements:
                eid = elem.get("id")
                role = elem.get("role", "")
                label = elem.get("label", "").lower()
                eid_lower = str(eid).lower()
                if elem.get("privacyDecision") != "ALLOW":
                    continue
                if target_label in label or target_label in eid_lower:
                    matched_id = eid
                    break

            if matched_id:
                return [{"type": "CLICK", "target": {"id": matched_id}}], f"Plan: Click #{matched_id} ('{target_label}')"
            else:
                return [{"type": "NONE", "reason": f"Target element '{target_label}' not found or not eligible for automation."}], "Element not found"

        # Handle TYPE
        if itype == "TYPE":
            text_to_type = intent.get("text", "")
            target_label = intent.get("target_label", "").lower()
            matched_id = None
            for elem in dom_elements:
                eid = elem.get("id")
                role = elem.get("role", "")
                label = elem.get("label", "").lower()
                eid_lower = str(eid).lower()
                if role in ("TEXT_FIELD", "INPUT") and elem.get("privacyDecision") == "ALLOW":
                    if target_label in label or target_label in eid_lower:
                        matched_id = eid
                        break
            if matched_id:
                return [
                    {"type": "FOCUS", "target": {"id": matched_id}},
                    {"type": "TYPE", "target": {"id": matched_id}, "text": text_to_type}
                ], f"Plan: Focus #{matched_id}, Type '{text_to_type}'"
            else:
                return [{"type": "NONE", "reason": f"Input field '{target_label}' not found on page."}], "Field not found"

        # Handle SUMMARIZE or READ_CONTENT
        if itype in ("SUMMARIZE", "READ_CONTENT"):
            return [{"type": "NONE", "reason": f"Content operation ({itype}): Extracted readable text from verified DOM."}], f"{itype} completed"

        # Handle NAVIGATE
        if itype == "NAVIGATE":
            url = intent.get("url", "")
            return [{"type": "NONE", "reason": f"NAVIGATE_TO: {url}"}], f"Approved navigation to {url}"

        # Handle TAB operations
        if itype in ("TAB_NEW", "TAB_CLOSE"):
            return [{"type": "NONE", "reason": f"TAB_ACTION: {itype}"}], f"Tab action: {itype}"

        # Handle DESKTOP operations
        if itype == "DESKTOP_OPEN_APP":
            app = intent.get("app", "Notepad")
            return [{"type": "NONE", "reason": f"DESKTOP_APP: {app}"}], f"Launch desktop app: {app}"

        if itype == "DESKTOP_NOTEPAD_WRITE":
            text = intent.get("text", "")
            return [{"type": "NONE", "reason": f"DESKTOP_WRITE_NOTEPAD: {text}"}], f"Write to Notepad: '{text}'"

        return [{"type": "NONE", "reason": f"Task '{intent.get('description')}' does not match automated page actions."}], "No action planned"


class OllamaProvider:
    """
    Local Ollama VLM/LLM provider.
    Runs completely on loopback (127.0.0.1:11434).
    """
    def __init__(self, model: str = "qwen3-vl:2b", host: str = "http://127.0.0.1:11434", cpu_only: bool = False):
        self.model = model
        self.host = host
        self.cpu_only = cpu_only

    def generate_plan(self, prompt: str, images: Optional[List[str]] = None, schema: Optional[Dict] = None) -> Dict[str, Any]:
        return query_ollama(
            prompt=prompt,
            model=self.model,
            host=self.host,
            images=images,
            plan_only=True,
            require_local_only=True,
            response_schema=schema,
            cpu_only=self.cpu_only
        )


class AIProviderManager:
    """
    Unified manager that routes planning requests to the appropriate provider
    with automatic deterministic fallback.
    """
    def __init__(self):
        self.configured_provider = os.getenv("AEGIS_AI_PROVIDER", "deterministic").lower()
        self.ollama_model = os.getenv("AEGIS_LLM_MODEL", "qwen3-vl:2b")
        self.ollama_host = os.getenv("AEGIS_OLLAMA_HOST", "http://127.0.0.1:11434")
        self.cpu_only = os.getenv("AEGIS_OLLAMA_CPU_ONLY") == "1"

        self.deterministic = DeterministicPlanner()
        self.ollama = OllamaProvider(model=self.ollama_model, host=self.ollama_host, cpu_only=self.cpu_only)

    def get_active_provider_info(self) -> Dict[str, Any]:
        return {
            "active_provider": self.configured_provider,
            "ollama_model": self.ollama_model,
            "ollama_host": self.ollama_host,
            "deterministic_available": True
        }

    def plan(self, user_task: str, dom_elements: List[Dict], valid_elements_map: Dict,
             prompt: str, images_input: Optional[List[str]] = None,
             schema: Optional[Dict] = None) -> Dict[str, Any]:
        """
        Executes planning according to configured provider, with transparent deterministic fallback.
        """
        intent = DeterministicPlanner.parse_intent(user_task)
        logger.info(f"[AI PROVIDER] Parsed user intent: {intent.get('type')} ({intent.get('description')})")

        # 1. If provider is explicitly deterministic, use DeterministicPlanner
        if self.configured_provider == "deterministic" or not self.configured_provider:
            actions, note = DeterministicPlanner.generate_plan(intent, dom_elements, valid_elements_map)
            return {
                "success": True,
                "actions": actions,
                "intent": intent,
                "planner": "Deterministic On-Device Planner",
                "model": "rule-based-v0.11",
                "notes": note
            }

        # 2. If provider is ollama
        if self.configured_provider == "ollama":
            res = self.ollama.generate_plan(prompt, images=images_input, schema=schema)
            if res.get("success"):
                return {
                    "success": True,
                    "actions": res.get("output", {}).get("actions", []),
                    "intent": intent,
                    "planner": "Task-Aware Multimodal VLM Planner",
                    "model": self.ollama_model,
                    "notes": "Generated by Ollama local VLM"
                }
            logger.warning(f"[AI PROVIDER] Ollama unavailable ({res.get('code')}), activating deterministic fallback.")

        # Fallback: Deterministic Planner
        actions, note = DeterministicPlanner.generate_plan(intent, dom_elements, valid_elements_map)
        return {
            "success": True,
            "actions": actions,
            "intent": intent,
            "planner": "Deterministic Fallback Planner (On-Device)",
            "model": "deterministic-v0.11",
            "notes": f"Fallback applied: {note}"
        }
