# SPDX-License-Identifier: Apache-2.0
"""Generate the browser-preview PWA icons from the repository brand PNG.

Source of truth: frontend/public/resumeforge-icon.png (512x512 brand logo).
No external artwork is used: every output is a resize/composite of that file.
Outputs (frontend/public/browser/icons/):
  icon-192.png, icon-512.png                     purpose=any
  icon-maskable-192.png, icon-maskable-512.png   purpose=maskable (brand mark at 76% on edge-matched background)
  apple-touch-icon-180.png                       iOS home-screen icon

Run from the repository root after the brand icon changes:
  python frontend/scripts/generate-browser-icons.py
Requires Pillow (already used by scripts/generate_icons.py).
"""

from __future__ import annotations

from pathlib import Path

from PIL import Image

REPO_ROOT = Path(__file__).resolve().parents[2]
SOURCE = REPO_ROOT / "frontend" / "public" / "resumeforge-icon.png"
OUTPUT_DIR = REPO_ROOT / "frontend" / "public" / "browser" / "icons"

# Average of the opaque edge samples in the brand PNG: keeps the maskable tile full-bleed.
MASKABLE_BACKGROUND = (215, 236, 254, 255)
MASKABLE_SCALE = 0.76
ANY_SIZES = (192, 512)
MASKABLE_SIZES = (192, 512)
APPLE_TOUCH_SIZE = 180


def _square(
    image: Image.Image, size: int, background: tuple[int, int, int, int] | None = None
) -> Image.Image:
    canvas = Image.new("RGBA", (size, size), background or (0, 0, 0, 0))
    resized = image.resize((size, size), Image.LANCZOS)
    canvas.alpha_composite(resized)
    return canvas


def _maskable(image: Image.Image, size: int) -> Image.Image:
    canvas = Image.new("RGBA", (size, size), MASKABLE_BACKGROUND)
    inner = round(size * MASKABLE_SCALE)
    resized = image.resize((inner, inner), Image.LANCZOS)
    offset = (size - inner) // 2
    canvas.alpha_composite(resized, (offset, offset))
    return canvas


def main() -> None:
    image = Image.open(SOURCE).convert("RGBA")
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    outputs: list[tuple[str, Image.Image]] = []
    for size in ANY_SIZES:
        outputs.append((f"icon-{size}.png", _square(image, size)))
    for size in MASKABLE_SIZES:
        outputs.append((f"icon-maskable-{size}.png", _maskable(image, size)))
    outputs.append(
        ("apple-touch-icon-180.png", _square(image, APPLE_TOUCH_SIZE, MASKABLE_BACKGROUND))
    )
    for name, icon in outputs:
        path = OUTPUT_DIR / name
        icon.save(path, format="PNG", optimize=True)
        print(f"Written: {path} ({icon.size[0]}x{icon.size[1]})")


if __name__ == "__main__":
    main()
