"""Generic source capabilities supplied by product-family providers."""

from __future__ import annotations
from types import SimpleNamespace
from typing import TYPE_CHECKING, Any, Callable, Literal

if TYPE_CHECKING:
    from contracts import ImageAxes, JsonObject, Metadata, PathInput, Reader


class SourceAdapter:
    """Delegate source I/O while exposing plugin-owned interpretation callbacks."""

    def __init__(
        self,
        reader: Reader,
        *,
        sample_kind: Literal["complex", "detected"] = "complex",
        metadata: Callable[[], Metadata] | None = None,
        axes: Callable[[], ImageAxes | None] | None = None,
        value_label: str | None = None,
        calibration: Any = None,
        crop_extension: str | None = None,
        crop: Callable[[PathInput, int, int, int, int], None] | None = None,
        output_info: Callable[[], JsonObject] | None = None,
    ) -> None:
        """Bind capabilities for one selected source.

        Args:
            reader: Owned source reader; closed through this adapter.
            sample_kind: Complex samples or detected intensity/color values.
            metadata: Optional plugin callback returning display metadata.
            axes: Optional plugin callback returning interpreted axes.
            value_label: Optional scalar quantity label.
            calibration: Optional plugin-defined calibration operations.
            crop_extension: Native crop container extension, when supported.
            output_info: Optional plugin callback returning presentation capabilities.
            crop: Callback writing a crop to an assigned temporary file.
        """
        self.source_reader = reader
        self.sample_kind = sample_kind
        self._output_info = output_info
        self._metadata = metadata
        self._axes = axes
        self.calibration = calibration
        self.crop_extension = crop_extension
        self.write_crop = crop
        if value_label is not None:
            self.value_label = value_label

    def __getattr__(self, name: str) -> Any:
        """Delegate source-specific optional operations without interpreting them.

        Args:
            name: Requested source attribute.
        """
        return getattr(self.source_reader, name)

    def metadata(self) -> Metadata:
        """Return the plugin's interpreted source metadata."""
        return dict(
            self._metadata()
            if self._metadata
            else self.source_reader.metadata()
        )

    def axes(self) -> ImageAxes | None:
        """Return plugin-provided coordinates when available."""
        if self._axes:
            return self._axes()
        return (
            self.source_reader.axes()
            if hasattr(self.source_reader, "axes")
            else None
        )

    def scientific_metadata(self) -> Any:
        """Provide dimensions and optional calibration through a format-neutral contract."""
        height, width = self.get_data_size_as_tuple()[0][:2]
        return SimpleNamespace(
            ImageData=SimpleNamespace(NumRows=height, NumCols=width),
            nova_reader=self,
            calibration=self.calibration,
        )

    def output_info(self) -> JsonObject:
        """Return plugin-owned presentation capabilities and source choices."""
        if self._output_info:
            return self._output_info()
        return (
            self.source_reader.output_info()
            if hasattr(self.source_reader, "output_info")
            else {}
        )
