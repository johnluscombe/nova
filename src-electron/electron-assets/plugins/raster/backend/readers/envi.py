"""Nova presentation adapter for shared envi source reading."""

from __future__ import annotations
from typing import Any
from scientific_io_raster import envi as _source
from scientific_io_raster.envi import MAX_BAND_NAME_CHARACTERS

JsonObject = dict[str, Any]


class EnviReader(_source.EnviReader):
    """Expose shared source operations through Nova's raster interface."""

    reader_type = "TIFF"

    def output_info(self) -> JsonObject:
        """Expose named bands without changing one-based workspace persistence."""

        return {
            "sourceSelectorLabel": "ENVI band",
            "rasterBand": self.band,
            "rasterBandCount": self.dataset.count,
            "rasterBandNames": [
                (name or f"Band {index}")[:MAX_BAND_NAME_CHARACTERS]
                + f" ({index})"
                for index, name in enumerate(self.dataset.descriptions, 1)
            ],
        }
