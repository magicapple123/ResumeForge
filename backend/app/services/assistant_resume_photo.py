# SPDX-License-Identifier: Apache-2.0
"""Omit embedded resume photos only from data shown to or by the assistant."""

from __future__ import annotations

import re
from typing import Any

# The serialized history may end inside the base64 data, before the JSON quote.
_IMAGE_DATA = re.compile(
    r"data:image/[a-z0-9.+_-]+;base64,[a-z0-9+/=_-]*", re.IGNORECASE | re.ASCII
)
_PHOTO_OMITTED = "照片已省略"


def omit_photo_data(text: str) -> str:
    return _IMAGE_DATA.sub(_PHOTO_OMITTED, text)


def resume_content_without_photo(content: dict[str, Any]) -> dict[str, Any]:
    """Copy the resume JSON while omitting image data from legacy and current fields."""

    def project(value: Any) -> Any:
        if isinstance(value, str):
            return omit_photo_data(value)
        if isinstance(value, dict):
            return {key: project(item) for key, item in value.items()}
        if isinstance(value, list):
            return [project(item) for item in value]
        return value

    # Legacy resumes always kept the dedicated photo field out of the context,
    # including old records with an invalid or incomplete image URL.
    projected = {key: project(value) for key, value in content.items() if key != "photo"}
    if content.get("photo"):
        projected["photo"] = _PHOTO_OMITTED
    return projected
