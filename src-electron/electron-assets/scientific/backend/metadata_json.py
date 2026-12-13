"""JSON representation of embedded metadata, including typed binary values."""

from __future__ import annotations
import base64
import json
from typing import Any


def encode(value: Any) -> Any:
    """Represent metadata objects without silently discarding binary content.

    Args:
        value: Source metadata value.
    """
    if isinstance(value, bytes):
        try:
            text = value.decode("utf8")
            if all(
                character.isprintable() or character in "\n\r\t"
                for character in text
            ):
                return text
        except UnicodeDecodeError:
            pass
        return {
            "encoding": "base64",
            "data": base64.b64encode(value).decode("ascii"),
        }
    if hasattr(value, "tolist"):
        return value.tolist()
    return str(value)


def document(value: Any) -> dict:
    """Return an indented JSON metadata document.

    Args:
        value: Original metadata structure extracted by its plugin.
    """
    return {
        "format": "json",
        "content": json.dumps(
            value, default=encode, indent=2, ensure_ascii=False
        ),
    }
