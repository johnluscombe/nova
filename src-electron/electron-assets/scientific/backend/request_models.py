"""Strict Pydantic v2 schemas for untrusted scientific worker messages.

Numerical geometry and allocation checks remain in the operation services.
These models reject coercion and unknown request fields before dispatch.
"""

from __future__ import annotations
import json
from typing import Annotated, Literal, Self
from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    JsonValue,
    RootModel,
    TypeAdapter,
    field_validator,
    model_validator,
)

Finite = Annotated[float, Field(allow_inf_nan=False)]
Nonnegative = Annotated[int, Field(ge=0)]
Positive = Annotated[int, Field(gt=0)]
SourcePath = Annotated[str, Field(min_length=1, max_length=32768)]
Scaling = Literal[
    "amplitude",
    "real",
    "imaginary",
    "phase",
    "power",
    "log-power",
    "relative-power",
    "rcs",
    "rcs-db",
    "sigma-zero",
    "sigma-zero-db",
    "beta-zero",
    "beta-zero-db",
    "gamma-zero",
    "gamma-zero-db",
]


class Payload(BaseModel):
    """Reject extra fields, nonfinite numbers, and implicit scalar conversions."""

    model_config = ConfigDict(strict=True, extra="forbid", allow_inf_nan=False)


class ColorScalePayload(Payload):
    """Source clipping limits and ordered six-digit RGB palette stops."""

    minimum: Finite | None
    maximum: Finite | None
    colors: Annotated[
        list[Annotated[str, Field(pattern=r"^#[0-9a-fA-F]{6}$")]],
        Field(min_length=2, max_length=8),
    ]

    @model_validator(mode="after")
    def ordered_limits(self) -> Self:
        """Require an increasing explicit display interval.

        Returns:
            This validated palette; automatic limits may remain unset.
        """
        if (
            self.minimum is not None
            and self.maximum is not None
            and self.minimum >= self.maximum
        ):
            raise ValueError("Color scale minimum must be below maximum")
        return self


class VertexPayload(Payload):
    """One finite source-pixel edge coordinate pair."""

    row: Finite
    column: Finite


class PolygonPayload(
    RootModel[
        Annotated[list[VertexPayload], Field(min_length=3, max_length=256)]
    ]
):
    """Bounded source geometry; intersection/image-bound checks stay in services."""

    model_config = ConfigDict(strict=True)


class CropPayload(Payload):
    """Integer crop rectangle and the grid against which it was selected."""

    left: Nonnegative
    top: Nonnegative
    width: Positive
    height: Positive
    sourceWidth: Positive
    sourceHeight: Positive


class NumericalExportPayload(Payload):
    """Settings for a host-assigned numerical output file."""

    scaling: Scaling = "amplitude"
    peakPower: Annotated[float, Field(ge=0, allow_inf_nan=False)] = 0
    band: Positive | None = None
    polygon: (
        Annotated[list[VertexPayload], Field(min_length=3, max_length=256)]
        | None
    ) = None
    compressed: bool = True
    format: Literal["csv", "npz", "npz-uncompressed"] | None = None


class SourceRequest(Payload):
    """Source path common to every scientific operation."""

    source: SourcePath


class InspectRequest(SourceRequest):
    """Header-only source discovery or raw metadata extraction."""

    command: Literal["identify", "metadata"]


class RenderRequest(SourceRequest):
    """Display a selected numerical source interpretation."""

    command: Literal["render"]
    scaling: Scaling = "amplitude"
    colors: ColorScalePayload | None = None


class ExportRequest(SourceRequest):
    """Export display pixels to a host-assigned destination."""

    command: Literal["export"]
    scaling: Scaling = "amplitude"
    colors: ColorScalePayload | None = None
    output: SourcePath


class NumericalRequest(SourceRequest):
    """Export full-resolution scalar source values."""

    command: Literal["numerical"]
    output: SourcePath
    options: NumericalExportPayload


class CropRequest(SourceRequest):
    """Create a product from a selected source rectangle."""

    command: Literal["crop"]
    output: SourcePath
    rectangle: CropPayload


class RegionRequest(SourceRequest):
    """Analyze one source polygon in the selected numerical representation."""

    command: Literal["region"]
    polygon: Annotated[list[VertexPayload], Field(min_length=3, max_length=256)]
    scaling: Scaling
    peak: Annotated[float, Field(ge=0, allow_inf_nan=False)]


class PixelRequest(SourceRequest):
    """Inspect a single source pixel."""

    command: Literal["pixel"]
    row: Nonnegative
    column: Nonnegative
    scaling: Scaling
    peak: Annotated[float, Field(ge=0, allow_inf_nan=False)]


class SliceRequest(SourceRequest):
    """Read one original source row or column."""

    command: Literal["slice"]
    orientation: Literal["horizontal", "vertical"]
    index: Nonnegative
    scaling: Scaling = "amplitude"


WorkerRequest = Annotated[
    InspectRequest
    | RenderRequest
    | ExportRequest
    | NumericalRequest
    | CropRequest
    | RegionRequest
    | PixelRequest
    | SliceRequest,
    Field(discriminator="command"),
]
REQUESTS = TypeAdapter(WorkerRequest)


class ReaderSettings(Payload):
    """Trailing interpreter-worker source settings validated before side effects."""

    band: Positive = 1
    max_pixels: Nonnegative = 0
    provider_directory: SourcePath | None = None


class ProviderManifest(BaseModel):
    """Reader-provider identity and file claims; other plugin capabilities stay opaque."""

    model_config = ConfigDict(strict=True, extra="allow")
    apiVersion: Literal[1]
    id: Annotated[str, Field(min_length=1, max_length=256)]
    name: Annotated[str, Field(min_length=1, max_length=256)]
    main: Annotated[str, Field(min_length=1, max_length=1024)]
    extensions: list[Annotated[str, Field(min_length=1, max_length=32)]] = (
        Field(default_factory=list)
    )
    filenames: list[str] = Field(default_factory=list)
    filenamePrefixes: list[str] = Field(default_factory=list)

    @field_validator("apiVersion", mode="before")
    @classmethod
    def integer_version(cls, value: object) -> object:
        """Reject booleans even though Python considers True equal to one.

        Args:
            value: Untrusted API version from the provider manifest.

        Returns:
            The original integer for literal-version validation.
        """
        if type(value) is not int:
            raise ValueError("Provider API version must be an integer")
        return value


def parse_request(argv: list[str]) -> WorkerRequest:
    """Translate the established CLI wire format into a discriminated request.

    Args:
        argv: Worker script name, source path, and exact operation arguments.

    Returns:
        Strict validated operation; malformed arity and payloads raise ValueError.
    """
    if len(argv) < 2:
        raise ValueError("Expected a source file")
    data: dict[str, JsonValue] = {"source": argv[1]}
    match argv[2:]:
        case []:
            data.update(command="render")
        case ["--identify" | "--metadata" as operation]:
            data.update(command=operation[2:])
        case ["--scaling", scaling]:
            data.update(command="render", scaling=scaling)
        case ["--display", scaling, colors]:
            data.update(
                command="render", scaling=scaling, colors=json.loads(colors)
            )
        case ["--export-numerical", output, options]:
            data.update(
                command="numerical", output=output, options=json.loads(options)
            )
        case ["--export", output, scaling, *colors] if len(colors) <= 1:
            data.update(
                command="export",
                output=output,
                scaling=scaling,
                colors=json.loads(colors[0]) if colors else None,
            )
        case ["--crop", output, rectangle]:
            data.update(
                command="crop", output=output, rectangle=json.loads(rectangle)
            )
        case ["--region", polygon, scaling, peak]:
            data.update(
                command="region",
                polygon=json.loads(polygon),
                scaling=scaling,
                peak=float(peak),
            )
        case ["--pixel", row, column, scaling, peak]:
            data.update(
                command="pixel",
                row=int(row),
                column=int(column),
                scaling=scaling,
                peak=float(peak),
            )
        case ["--slice", orientation, index, *scaling] if len(scaling) <= 1:
            data.update(
                command="slice",
                orientation=orientation,
                index=int(index),
                scaling=scaling[0] if scaling else "amplitude",
            )
        case _:
            raise ValueError("Unknown worker command or argument count")
    return REQUESTS.validate_python(data)
