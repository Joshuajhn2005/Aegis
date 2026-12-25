"""Optional on-device microphone recognition for Windows without a SAPI recognizer."""

import json
import os
import queue
import time
from functools import lru_cache
from pathlib import Path

from desktop_windows import TaskError


@lru_cache(maxsize=1)
def load_vosk_model(path):
    from vosk import Model

    return Model(model_path=str(path))


def recognize_with_vosk(cancel):
    default_model = Path(__file__).resolve().parent / "models" / "vosk-model-small-en-us-0.15"
    model_path = Path(os.environ.get("AEGIS_VOSK_MODEL", default_model))
    try:
        import sounddevice as sd
        from vosk import KaldiRecognizer
    except ImportError:
        raise TaskError("No Windows recognizer is installed. Set up offline voice using the steps in README.md.") from None
    if not model_path.is_dir():
        raise TaskError("The offline voice model is missing. See the voice setup in README.md.")
    try:
        model = load_vosk_model(model_path)
        rate = int(sd.query_devices(kind="input")["default_samplerate"])
        recognizer = KaldiRecognizer(model, rate)
        recognizer.SetWords(True)
        packets = queue.Queue(maxsize=32)

        def record(indata, frames, timing, status):
            try:
                packets.put_nowait(bytes(indata))
            except queue.Full:
                pass

        with sd.RawInputStream(samplerate=rate, blocksize=rate // 8, dtype="int16", channels=1, callback=record):
            deadline = time.monotonic() + 8
            answer = None
            while not (cancel and cancel.is_set()) and time.monotonic() < deadline:
                try:
                    packet = packets.get(timeout=0.15)
                except queue.Empty:
                    continue
                if recognizer.AcceptWaveform(packet):
                    candidate = json.loads(recognizer.Result())
                    if candidate.get("text"):
                        answer = candidate
                        break
            if cancel and cancel.is_set():
                raise TaskError("Voice command cancelled.")
            if answer is None:
                answer = json.loads(recognizer.FinalResult())
    except (sd.PortAudioError, OSError, ValueError, RuntimeError):
        raise TaskError("Offline voice could not use the installed model or default microphone.") from None
    words = answer.get("result", [])
    if not words or sum(word["conf"] for word in words) / len(words) < 0.60:
        raise TaskError("I did not hear a clear command. Try again or type it.")
    return answer["text"]
