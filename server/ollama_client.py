"""Direct, loopback-only Ollama transport shared by browser and desktop."""

import json
import logging
import re
from http.client import HTTPConnection, HTTPException as UpstreamHTTPException
from urllib.parse import urlparse

OLLAMA_TIMEOUT_SECONDS = 90


def query_ollama(prompt: str, model: str, host: str, images: list = None, *,
                 require_local_only=False, plan_only=False, response_schema=None, cpu_only=False,
                 timeout=OLLAMA_TIMEOUT_SECONDS) -> dict:
    """
    Sends request to Ollama /api/generate endpoint.
    Extracts structured JSON from response or thinking fields.
    Supports optional images list for multimodal VLM inputs.
    """
    payload = {
        "model": model,
        "prompt": prompt,
        "format": response_schema if response_schema is not None else "json",
        "stream": False,
        "options": {
            "temperature": 0.0
        }
    }
    if images and isinstance(images, list):
        payload["images"] = images
    if plan_only:
        payload["think"] = False
        payload["options"]["num_predict"] = 768
    if cpu_only:
        payload["options"]["num_gpu"] = 0

    try:
        endpoint = urlparse(host)
        valid_endpoint = (
            endpoint.scheme == "http" and endpoint.hostname in {"127.0.0.1", "::1", "localhost"} and
            endpoint.username is None and endpoint.password is None and
            endpoint.path in {"", "/"} and not (endpoint.params or endpoint.query or endpoint.fragment)
        )
        port = endpoint.port or 11434
    except ValueError:
        valid_endpoint = False
    if not valid_endpoint:
        return {"success": False, "code": "OLLAMA_INVALID_ENDPOINT"}

    # Ollama runs "-cloud" models on remote servers even though the request is sent to loopback.
    if re.search(r"(:|-)cloud$", model, re.IGNORECASE):
        return {"success": False, "code": "OLLAMA_PRIVACY_UNVERIFIED"}

    # Use plain HTTP to a literal loopback socket. No proxy or redirect handling.
    address = "::1" if endpoint.hostname == "::1" else "127.0.0.1"
    connection = HTTPConnection(address, port, timeout=timeout)
    try:
        if require_local_only:
            connection.request("GET", "/api/status")
            with connection.getresponse() as response:
                if response.status != 200:
                    return {"success": False, "code": "OLLAMA_PRIVACY_UNVERIFIED"}
                try:
                    status = json.loads(response.read(4096))
                except ValueError:
                    return {"success": False, "code": "OLLAMA_PRIVACY_UNVERIFIED"}
                cloud = status.get("cloud") if isinstance(status, dict) else None
                if not isinstance(cloud, dict) or cloud.get("disabled") is not True:
                    return {"success": False, "code": "OLLAMA_PRIVACY_UNVERIFIED"}
        connection.request(
            "POST", "/api/generate", json.dumps(payload).encode("utf-8"),
            {"Content-Type": "application/json"}
        )
        with connection.getresponse() as response:
            if response.status == 404:
                return {"success": False, "code": "OLLAMA_MODEL_UNAVAILABLE"}
            if response.status != 200:
                logging.warning("[LLM] Ollama generation returned HTTP %d.", response.status)
                return {"success": False, "code": "OLLAMA_INVALID_RESPONSE"}
            data = json.loads(response.read().decode("utf-8"))
    except TimeoutError:
        return {"success": False, "code": "OLLAMA_TIMEOUT"}
    except OSError as error:
        logging.warning("[LLM] Ollama loopback socket failed (OS error %s).", getattr(error, "winerror", None) or error.errno)
        return {"success": False, "code": "OLLAMA_UNAVAILABLE"}
    except (UpstreamHTTPException, ValueError):
        return {"success": False, "code": "OLLAMA_INVALID_RESPONSE"}
    finally:
        connection.close()

    if isinstance(data, dict):
        if plan_only and data.get("done_reason") == "length":
            logging.warning("[LLM] Ollama exhausted the browser plan token limit.")
            return {"success": False, "code": "OLLAMA_INVALID_RESPONSE"}
        fields = ("response",) if plan_only else ("response", "thinking")
        for key in fields:
            value = data.get(key)
            if isinstance(value, str):
                parsed = extract_json(value.strip())
                if parsed is not None:
                    return {"success": True, "output": parsed}
    if plan_only:
        logging.warning("[LLM] Ollama did not return a parseable final browser plan.")
    return {"success": False, "code": "OLLAMA_INVALID_RESPONSE"}


def extract_json(text: str):
    """Attempts direct JSON parse, then regex block extraction."""
    if not text:
        return None
    try:
        return json.loads(text.strip())
    except Exception:
        pass
    match = re.search(r'(\{[\s\S]*\}|\[[\s\S]*\])', text)
    if match:
        try:
            return json.loads(match.group(1))
        except Exception:
            pass
    return None
