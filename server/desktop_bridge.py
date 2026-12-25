"""One-shot demo search messages shared by Desktop and the browser panel."""

import re
import secrets
import time
from threading import Lock


def is_public_search_query(query):
    return (
        isinstance(query, str)
        and query == query.strip()
        and re.fullmatch(r"[^\W_][^\W_\d]*(?:[ '-][^\W_\d]+)*", query) is not None
        and len(query) <= 100
        and not re.search(r"\b(?:password|passcode|token|secret|credential|bearer|captcha|then)\b", query, re.I)
        and not re.search(r"\band\s+(?:click|open|submit|type|go|close|download|buy|send|save)\b", query, re.I)
    )


class DemoSearchQueue:
    def __init__(self):
        self.lock = Lock()
        self.job = None

    def process(self, body):
        if not isinstance(body, dict):
            return {"code": "INVALID_BRIDGE_REQUEST"}, 400
        op = body.get("op")
        with self.lock:
            now = time.monotonic()
            job = self.job
            if job and job["state"] in {"pending", "running"} and now >= job["expires"]:
                job["state"] = "expired"
                job.pop("query", None)
            if op == "submit" and set(body) == {"op", "query"}:
                if not is_public_search_query(body["query"]):
                    return {"code": "INVALID_DEMO_QUERY"}, 400
                if job and job["state"] in {"pending", "running"}:
                    return {"code": "BRIDGE_BUSY"}, 409
                job_id = secrets.token_hex(16)
                self.job = {"id": job_id, "query": body["query"], "state": "pending", "expires": now + 20}
                return {"id": job_id}, 200
            if op == "claim" and set(body) == {"op"}:
                if not job or job["state"] != "pending":
                    return {"job": None}, 200
                query = job.pop("query")
                job.update(state="running", expires=now + 30)
                return {"job": {"id": job["id"], "query": query}}, 200
            if op in ("status", "complete"):
                if not job or body.get("id") != job["id"]:
                    return {"code": "BRIDGE_JOB_NOT_FOUND"}, 404
                if op == "status" and set(body) == {"op", "id"}:
                    return {"state": job["state"], "verified": job["state"] == "completed"}, 200
                if op == "complete" and set(body) == {"op", "id", "outcome", "verified"}:
                    if (job["state"] != "running" or body["outcome"] not in ("completed", "failed")
                            or body["verified"] is not (body["outcome"] == "completed")):
                        return {"code": "INVALID_BRIDGE_COMPLETION"}, 409
                    job["state"] = body["outcome"]
                    return {"state": job["state"]}, 200
            return {"code": "INVALID_BRIDGE_REQUEST"}, 400
