"""Compatibility import for shared TIFF crop writing."""

import sys
from scientific_io_raster import raster_crop as _source

sys.modules[__name__] = _source
