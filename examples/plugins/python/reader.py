"""Read a small JSON color description and return a plugin preview using private Pillow."""

import base64
import json
import sys
from io import BytesIO
from pathlib import Path
from PIL import Image


def main() -> None:
    """Render a color swatch without depending on Nova's shared package versions."""

    description = json.loads(Path(sys.argv[1]).read_text(encoding="utf8"))

    image = Image.new("RGB", (128, 96), description["color"])
    buffer = BytesIO()
    image.save(buffer, format="PNG")

    print(
        json.dumps(
            {
                "width": 128,
                "height": 96,
                "previewDataUrl": "data:image/png;base64,"
                + base64.b64encode(buffer.getvalue()).decode("ascii"),
                "metadata": {
                    "Format": "Python example",
                    "Color": description["color"],
                },
            }
        )
    )


if __name__ == "__main__":
    main()
