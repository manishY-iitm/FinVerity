"""Interchangeable multimodal AI provider protocol (extraction & wording only — never math)."""

from __future__ import annotations

import base64
import json
import os
from dataclasses import dataclass
from typing import Protocol

import httpx


@dataclass(frozen=True)
class ProviderResult:
    text: str
    provider_name: str


class AIProvider(Protocol):
    name: str

    def is_configured(self) -> bool: ...

    def complete(
        self,
        prompt: str,
        media: tuple[str, bytes] | None = None,
        *,
        json_output: bool = False,
    ) -> str: ...


class GeminiProvider:
    name = "gemini"

    def __init__(self, api_key: str | None = None, model: str | None = None) -> None:
        self._api_key = api_key if api_key is not None else os.getenv("GEMINI_API_KEY", "")
        self._model = model or os.getenv("GEMINI_MODEL", "gemini-2.5-flash")

    def is_configured(self) -> bool:
        return bool(self._api_key)

    def complete(
        self,
        prompt: str,
        media: tuple[str, bytes] | None = None,
        *,
        json_output: bool = False,
    ) -> str:
        parts: list[dict] = [{"text": prompt}]
        if media:
            mime_type, data = media
            parts.append(
                {
                    "inlineData": {
                        "mimeType": mime_type,
                        "data": base64.b64encode(data).decode("ascii"),
                    }
                }
            )
        body: dict = {"contents": [{"parts": parts}]}
        if json_output:
            body["generationConfig"] = {"responseMimeType": "application/json"}
        response = httpx.post(
            f"https://generativelanguage.googleapis.com/v1beta/models/{self._model}:generateContent",
            headers={"x-goog-api-key": self._api_key},
            json=body,
            timeout=25,
        )
        response.raise_for_status()
        return next(
            part["text"]
            for part in response.json()["candidates"][0]["content"]["parts"]
            if "text" in part and not part.get("thought")
        )


class OpenAIProvider:
    name = "openai"

    def __init__(self, api_key: str | None = None, model: str | None = None) -> None:
        self._api_key = api_key if api_key is not None else os.getenv("OPENAI_API_KEY", "")
        self._model = model or os.getenv("OPENAI_MODEL", "gpt-4.1-mini")

    def is_configured(self) -> bool:
        return bool(self._api_key)

    def complete(
        self,
        prompt: str,
        media: tuple[str, bytes] | None = None,
        *,
        json_output: bool = False,
    ) -> str:
        content: list[dict] = [{"type": "input_text", "text": prompt}]
        if media:
            mime_type, data = media
            url = f"data:{mime_type};base64,{base64.b64encode(data).decode('ascii')}"
            if mime_type == "application/pdf":
                content.append({"type": "input_file", "filename": "document.pdf", "file_data": url})
            else:
                content.append({"type": "input_image", "image_url": url, "detail": "high"})
        body: dict = {
            "model": self._model,
            "input": [{"role": "user", "content": content}],
            "store": False,
        }
        if json_output:
            body["text"] = {"format": {"type": "json_object"}}
        response = httpx.post(
            "https://api.openai.com/v1/responses",
            headers={"Authorization": f"Bearer {self._api_key}"},
            json=body,
            timeout=25,
        )
        response.raise_for_status()
        return next(
            part["text"]
            for item in response.json()["output"]
            if item["type"] == "message"
            for part in item["content"]
            if part["type"] == "output_text"
        )


class MockProvider:
    """Deterministic offline provider for unit tests and local dry runs."""

    name = "mock"

    def __init__(self, canned_rows: list[dict] | None = None, canned_text: str = "") -> None:
        self._canned_rows = canned_rows or []
        self._canned_text = canned_text

    def is_configured(self) -> bool:
        return True

    def complete(
        self,
        prompt: str,
        media: tuple[str, bytes] | None = None,
        *,
        json_output: bool = False,
    ) -> str:
        _ = (prompt, media)
        if json_output:
            return json.dumps({"rows": self._canned_rows})
        return self._canned_text


def get_configured_providers() -> list[AIProvider]:
    """Return configured providers honoring RECONOVA_AI_PROVIDER preference."""
    preferred = os.getenv("RECONOVA_AI_PROVIDER", "auto").strip().lower()
    candidates: list[AIProvider] = [GeminiProvider(), OpenAIProvider()]
    if preferred == "openai":
        candidates = [OpenAIProvider(), GeminiProvider()]
    return [provider for provider in candidates if provider.is_configured()]
