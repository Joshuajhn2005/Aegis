# AegisBot: Project Abstract

**Project Title:** AegisBot — Privacy-Preserving Intelligent Automation Agent  
**Release:** v0.11.0 — Maker Edition  
**Theme / Problem Statement:** SIH26171 — On-device Visual Perception for Light-weight Browser Agents  
**Category:** Artificial Intelligence, Cybersecurity, and Human-in-the-Loop Intelligent Automation  

---

## Executive Summary

Autonomous web and desktop agents represent a transformative shift in human-computer interaction, but current market solutions rely on a dangerous architectural compromise: streaming unredacted screenshots, form inputs, session cookies, and system credentials to opaque cloud vision-language models. This creates severe enterprise compliance violations, exposure to remote prompt injection, and catastrophic credential leakage.

**AegisBot** solves this fundamental crisis by pioneering an auditable, privacy-first automation architecture governed by a strict invariant:

> *"The device perceives first. A deterministic privacy layer decides what may leave. The AI proposes a plan. A separate policy boundary validates the plan. The browser or desktop companion executes only authorized and currently valid actions. Human verification remains human-controlled."*

AegisBot couples client-side visual layout perception (Layer B heuristics & local OCR) with live DOM extraction. Sensitive regions (passwords, payment cards, identity tokens) are redacted in-memory on local canvas before any proposal generation. A deterministic pre-transmission egress guard enforces fail-closed isolation on credential pages. 

For action generation, AegisBot provides a modular AI provider abstraction supporting local loopback Ollama (`qwen3-vl:2b`), cloud providers, and a 100% offline deterministic rule-based planner that guarantees out-of-the-box reliability without an API key. Proposed plans are independently validated server-side against strict safety rules before execution against fresh, verified DOM targets. Every operation generates a tamper-evident, 256-bit cryptographically auditable Activity Receipt with zero raw secrets.

AegisBot proves that intelligent automation and uncompromising data privacy can co-exist on standard consumer hardware.
