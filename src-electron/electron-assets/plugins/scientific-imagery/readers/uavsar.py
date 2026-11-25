"""UAVSAR PolSAR SLC, MLC, and GRD arrays described by local annotation files."""

import math
from pathlib import Path
import re
from types import SimpleNamespace
import numpy as np

EXTENSIONS = (".ann", ".slc", ".mlc", ".grd")
TERMS = ("HH", "HV", "VH", "VV", "HHHH", "HVHV", "VVVV", "HHHV", "HHVV", "HVVV")
DIAGONALS = {"HHHH", "HVHV", "VVVV"}


def annotation(file):
    """Parse bounded keyword/value annotations, preserving units and rejecting duplicate keys."""
    if file.stat().st_size > 5 * 1024 * 1024:
        raise ValueError("UAVSAR annotation exceeds 5 MB")
    fields, units = {}, {}
    for line in file.read_text(encoding="utf-8-sig").splitlines():
        line = line.split(";", 1)[0].strip()
        if not line or "=" not in line:
            continue
        left, value = line.split("=", 1)
        match = re.fullmatch(r"\s*([^()]+?)\s*(?:\(([^()]*)\))?\s*", left)
        if not match:
            raise ValueError("Malformed UAVSAR annotation key")
        key = match[1].strip().lower()
        if key in fields:
            raise ValueError(f"Duplicate UAVSAR annotation key: {key}")
        fields[key] = value.strip().strip('"').strip("'")
        units[key] = (match[2] or "").strip().lower()
    return fields, units


def product_path(root, value):
    """Accept only local product references contained in the annotation directory."""
    path = Path(value)
    if not value or path.is_absolute() or re.search(r"[:\\]", value):
        raise ValueError("UAVSAR product references must be local relative paths")
    result = (root / path).resolve()
    if not result.is_relative_to(root.resolve()):
        raise ValueError("UAVSAR reference escapes the product directory")
    return result


def products(file, fields):
    """List downloaded supported channels in a deterministic source-selection order."""
    result = []
    for kind in ("slc", "mlc", "grd"):
        for term in TERMS:
            if (kind == "slc") != (len(term) == 2):
                continue
            key = kind + term.lower()
            if key not in fields:
                continue
            path = product_path(file.parent, fields[key])
            if path.suffix.lower() != "." + kind:
                raise ValueError(
                    "UAVSAR referenced extension does not match its product type"
                )
            if path.is_file():
                result.append(dict(kind=kind, term=term, file=path))
    return result


def find_annotation(source):
    """Resolve binary inputs by exact annotation references, rejecting ambiguous associations."""
    if source.suffix.lower() == ".ann":
        fields, units = annotation(source)
        return source, fields, units, products(source, fields)
    matches = []
    candidates = sorted(source.parent.glob("*.ann"))
    if len(candidates) > 256:
        raise ValueError("Too many UAVSAR annotations; open the intended .ann file")
    for file in candidates:
        fields, units = annotation(file)
        selected = [item for item in products(file, fields) if item["file"] == source]
        if selected:
            matches.append((file, fields, units, selected))
    if len(matches) != 1:
        raise ValueError("UAVSAR raster requires exactly one matching local .ann file")
    return matches[0]


class UavsarReader:
    """Expose one source polarization/covariance layer without reformatting or resampling."""

    def __init__(self, file_path, selection=1, max_pixels=1_000_000_000):
        """Validate the annotation, encoding, and complete selected binary array."""
        self.annotation, self.fields, self.units, self.products = find_annotation(
            Path(file_path).resolve()
        )
        if not self.products:
            raise ValueError(
                "UAVSAR annotation contains no downloaded SLC, MLC, or GRD products"
            )
        if type(selection) is not int or not 1 <= selection <= len(self.products):
            raise ValueError("UAVSAR layer selection is outside the available range")
        self.selection = selection
        self.product = self.products[selection - 1]
        self.complex = (
            self.product["kind"] == "slc" or self.product["term"] not in DIAGONALS
        )
        kind = self.product["kind"]
        self.prefix = kind + ("_mag" if self.complex else "_pwr")
        if kind == "slc" and "slc_mag.set_rows" not in self.fields:
            self.prefix = "slc_amp"
        self.shape = tuple(
            self.integer(f"{self.prefix}.set_{axis}") for axis in ("rows", "cols")
        )
        if min(self.shape) <= 0 or (max_pixels and math.prod(self.shape) > max_pixels):
            raise ValueError(
                "Invalid UAVSAR dimensions or product exceeds maxTiffPixels"
            )
        dtype = np.dtype("<c8" if self.complex else "<f4")
        if self.integer(f"{self.prefix}.val_size", dtype.itemsize) != dtype.itemsize:
            raise ValueError("Unsupported UAVSAR sample size")
        encoding = self.fields.get(f"{self.prefix}.val_frmt", "").upper()
        allowed = (
            ("", "COMPLEX", "COMPLEX*8", "COMPLEX_MAGNITUDE", "COMPLEX_PHASE")
            if self.complex
            else ("", "REAL*4", "FLOAT32")
        )
        if encoding not in allowed:
            raise ValueError("Unsupported UAVSAR sample encoding")
        if (
            self.fields.get(
                f"{self.prefix}.val_endi", self.fields.get("val_endi", "LITTLE ENDIAN")
            ).upper()
            != "LITTLE ENDIAN"
        ):
            raise ValueError("Only little-endian UAVSAR samples are supported")
        if self.integer("set_hddr", 0) or self.integer("set_tail", 0):
            raise ValueError("UAVSAR header/trailer bytes are not supported")
        if (
            self.product["file"].stat().st_size
            != math.prod(self.shape) * dtype.itemsize
        ):
            raise ValueError(
                "UAVSAR binary size does not match annotated dimensions and sample type"
            )
        self.reader_type = "UAVSAR" if self.complex else "TIFF"
        self.value_label = "Stored UAVSAR linear power"
        self.samples = np.memmap(
            self.product["file"], dtype=dtype, mode="r", shape=self.shape
        )

    def integer(self, key, default=None):
        """Read required integral dimensions without accepting fractions or nonfinite values."""
        value = self.fields.get(key, default)
        try:
            number = float(value)
            if not math.isfinite(number) or number != int(number):
                raise ValueError()
            return int(number)
        except (ValueError, TypeError, OverflowError):
            raise ValueError(f"Invalid or missing UAVSAR integer: {key}") from None

    def get_data_size_as_tuple(self):
        """Return the selected original source dimensions."""
        return (self.shape,)

    def read(self, rows, columns, index=0, squeeze=False):
        """Copy only requested source samples from the mapped little-endian array."""
        if (rows.step or 1) < 1 or (columns.step or 1) < 1:
            raise ValueError("UAVSAR source reads require positive strides")
        values = np.array(
            self.samples[rows, columns],
            dtype=np.complex128 if self.complex else np.float64,
        )
        return np.where(np.isfinite(values), values, np.nan)

    def output_info(self):
        """Reuse source-layer selection and prevent invalid standalone vendor crops."""
        return dict(
            rasterBand=self.selection,
            rasterBandCount=len(self.products),
            rasterBandNames=[
                f"{item['kind'].upper()} / {item['term']} ({i + 1})"
                for i, item in enumerate(self.products)
            ],
            supportsCrop=False,
        )

    def metadata(self):
        """Distinguish complex scattering/cross-products from already detected power."""
        product = self.product
        result = {
            "Format": "UAVSAR " + product["kind"].upper(),
            "Polarization / term": product["term"],
            "Source file": product["file"].name,
            "Annotation": self.annotation.name,
            "Values": "Stored complex scattering samples"
            if product["kind"] == "slc"
            else "Stored complex cross-product"
            if self.complex
            else "Stored linear power (not squared again)",
            "Calibration": "As supplied; no additional calibration, normalization, display gain, or noise subtraction",
            "Byte order": "Little endian",
            "Layer": f"{self.selection} of {len(self.products)}",
        }
        if self.complex and product["kind"] != "slc":
            result["Power interpretation"] = (
                "Power scaling computes squared cross-product magnitude, not channel backscatter power"
            )
        for key in (
            "site description",
            "acquisition mode",
            "date of acquisition",
            "look direction",
            "center wavelength",
            "slc data units",
            "mlc data units",
            "grd data units",
            "cross talk removed",
            "phase calibration applied",
            "area normalized",
            "processor version number",
        ):
            if key in self.fields:
                result[key] = self.fields[key]
        return result

    def axes(self):
        """Use annotation coordinates only for supported SCX and EQA grids and explicit units."""
        projection = self.fields.get(f"{self.prefix}.set_proj", "").upper()
        if projection not in ("SCX", "EQA"):
            return None
        axes = {}
        for direction, label in zip(
            ("row", "column"),
            ("Along-track", "Cross-track")
            if projection == "SCX"
            else ("Latitude", "Longitude"),
        ):
            key = "row" if direction == "row" else "col"
            origin_key, step_key = (
                f"{self.prefix}.{key}_addr",
                f"{self.prefix}.{key}_mult",
            )
            try:
                origin, step = (
                    float(self.fields[origin_key]),
                    float(self.fields[step_key]),
                )
            except (KeyError, ValueError):
                return None
            unit = "m" if projection == "SCX" else "deg"
            if (
                self.units.get(origin_key) != unit
                or self.units.get(step_key) != unit + "/pixel"
                or not math.isfinite(origin)
                or not math.isfinite(step)
                or step == 0
            ):
                return None
            axes[direction] = dict(
                label=label,
                unit="degree" if unit == "deg" else unit,
                origin=origin,
                spacing=step,
            )
        return axes

    def close(self):
        """Release the mapping before source files may be removed or replaced."""
        self.samples._mmap.close()


def complex_metadata(reader):
    """Adapt complex source quantities without fabricating SICD calibration metadata."""
    height, width = reader.shape
    return SimpleNamespace(
        ImageData=SimpleNamespace(NumRows=height, NumCols=width), uavsar=reader
    )
