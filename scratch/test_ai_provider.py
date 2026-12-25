"""
Unit tests for AegisBot AI Provider and Deterministic Command Parser.
"""
import sys
import os

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))

from server.ai_provider import DeterministicPlanner, AIProviderManager

def test_intent_parsing():
    tests = [
        ("Search for artificial intelligence", "SEARCH", "artificial intelligence"),
        ("Google python tutorials", "SEARCH", "python tutorials"),
        ("Scroll down", "SCROLL", "DOWN"),
        ("Scroll up", "SCROLL", "UP"),
        ("Summarize this article", "SUMMARIZE", "page"),
        ("Read page content", "READ_CONTENT", None),
        ("Open wikipedia.org", "NAVIGATE", "https://wikipedia.org"),
        ("Open Notepad", "DESKTOP_OPEN_APP", "Notepad"),
        ("Open Calculator", "DESKTOP_OPEN_APP", "Calculator"),
        ('Open Notepad, write "Hello World", and save it', "DESKTOP_NOTEPAD_WRITE", "Hello World"),
        ("Click submit button", "CLICK", "submit button"),
        ('Type "John" into nameField', "TYPE", "John"),
    ]

    for cmd, expected_type, expected_val in tests:
        intent = DeterministicPlanner.parse_intent(cmd)
        assert intent["type"] == expected_type, f"Failed for '{cmd}': got {intent['type']}, expected {expected_type}"
        if expected_type == "SEARCH":
            assert intent["query"] == expected_val
        elif expected_type == "SCROLL":
            assert intent["direction"] == expected_val
        elif expected_type == "NAVIGATE":
            assert intent["url"] == expected_val
        elif expected_type == "DESKTOP_OPEN_APP":
            assert intent["app"] == expected_val
        elif expected_type == "DESKTOP_NOTEPAD_WRITE":
            assert intent["text"] == expected_val
        print(f"  [PASS] Intent parsed: '{cmd}' -> {intent['type']}")

def test_plan_generation():
    dom_elements = [
        {"id": "searchInput", "role": "TEXT_FIELD", "label": "Search docs", "privacyDecision": "ALLOW", "sensitivity": "PUBLIC"},
        {"id": "searchBtn", "role": "BUTTON", "label": "Search", "privacyDecision": "ALLOW", "sensitivity": "PUBLIC"},
    ]
    valid_map = {"searchInput": {}, "searchBtn": {}}

    # Test Search Plan
    intent = DeterministicPlanner.parse_intent("Search for machine learning")
    actions, note = DeterministicPlanner.generate_plan(intent, dom_elements, valid_map)
    assert len(actions) == 3
    assert actions[0]["type"] == "FOCUS" and actions[0]["target"]["id"] == "searchInput"
    assert actions[1]["type"] == "TYPE" and actions[1]["text"] == "machine learning"
    assert actions[2]["type"] == "CLICK" and actions[2]["target"]["id"] == "searchBtn"
    print("  [PASS] Plan generation for SEARCH: FOCUS -> TYPE -> CLICK verified.")

    # Test Scroll Plan
    intent_scroll = DeterministicPlanner.parse_intent("Scroll down")
    actions_scroll, note = DeterministicPlanner.generate_plan(intent_scroll, dom_elements, valid_map)
    assert len(actions_scroll) == 1
    assert actions_scroll[0]["type"] == "SCROLL" and actions_scroll[0]["direction"] == "DOWN"
    print("  [PASS] Plan generation for SCROLL: verified.")

    # Test Manager Fallback
    mgr = AIProviderManager()
    plan_res = mgr.plan("Search for privacy", dom_elements, valid_map, prompt="test")
    assert plan_res["success"] is True
    assert len(plan_res["actions"]) >= 2
    print("  [PASS] AIProviderManager fallback verified.")

if __name__ == "__main__":
    print("Running AI Provider & Deterministic Planner Tests...")
    test_intent_parsing()
    test_plan_generation()
    print("\nALL AI PROVIDER TESTS PASSED!")
