# AegisBot Third-Party Software Notices & Software Bill of Materials (SBOM)

**Document Version:** 1.0.0  
**Target Release:** 0.10.0 (Industrial Prototype Hardened)  

This document lists all third-party software components, libraries, models, and dependencies bundled or utilized by AegisBot, along with their respective versions and licenses.

---

## 1. Software Bill of Materials (SBOM)

### 1.1 Python Service Dependencies (`server/requirements.txt`)

| Component | Version | License | Origin / Repository | Purpose |
|---|---|---|---|---|
| **FastAPI** | `>=0.110.0` | MIT | https://github.com/fastapi/fastapi | Local validation and planning loopback API |
| **Uvicorn** | `>=0.28.0` | BSD-3-Clause | https://github.com/encode/uvicorn | ASGI web server implementation |
| **Httpx** | `>=0.27.0` | BSD-3-Clause | https://github.com/encode/httpx | HTTP client for Ollama IPC |
| **Pydantic** | `>=2.6.0` | MIT | https://github.com/pydantic/pydantic | Schema definition and strict input validation |

### 1.2 Browser Extension Runtimes & Bundles

| Component | Version | License | Origin / Distribution | Purpose |
|---|---|---|---|---|
| **Transformers.js** | `v2.14.0` | Apache-2.0 | https://github.com/huggingface/transformers.js | Browser-local ML pipeline orchestration |
| **ONNX Runtime Web** | `1.14.0` | MIT | https://github.com/microsoft/onnxruntime | In-browser WebAssembly neural inference |
| **Tesseract.js** | `v5.0.0` (optional) | Apache-2.0 | https://github.com/naptha/tesseract.js | Browser-side WebAssembly OCR engine |

### 1.3 Machine Learning Model Weights

| Model Artifact | Version / Digest | License | Source / Upstream | Execution Provider |
|---|---|---|---|---|
| **YOLOS-Tiny** | `hustvl/yolos-tiny` | Apache-2.0 | Hugging Face Hub | In-browser WebAssembly (ONNX Runtime) |
| **Qwen 2.5 / Qwen3-VL** | `qwen2.5:latest` / `qwen3-vl:2b` | Apache-2.0 | Alibaba Cloud / Ollama Registry | Local Ollama Daemon (`127.0.0.1:11434`) |

---

## 2. Third-Party License Text Summaries

### Apache License 2.0
Licensed under the Apache License, Version 2.0 (the "License"); you may not use these files except in compliance with the License. You may obtain a copy of the License at:
http://www.apache.org/licenses/LICENSE-2.0

### MIT License
Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:
The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

### BSD 3-Clause License
Redistribution and use in source and binary forms, with or without modification, are permitted provided that the following conditions are met:
1. Redistributions of source code must retain the above copyright notice, this list of conditions and the following disclaimer.
2. Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following disclaimer in the documentation and/or other materials provided with the distribution.
3. Neither the name of the copyright holder nor the names of its contributors may be used to endorse or promote products derived from this software without specific prior written permission.
