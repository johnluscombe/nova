"""Explicit ownership of native and third-party reader lifetimes."""

from __future__ import annotations

from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from types import TracebackType

    from contracts import PathInput, Reader, ReaderFactory


class ReaderSession:
    """Own one source handle without proxying or subclassing its decoder.

    The reader returned by ``with`` is borrowed until the block exits. Each
    opened reader is closed once, including when analysis or validation raises.
    A completed session can be reused; overlapping entries are rejected.
    """

    def __init__(self, file_path: PathInput, opener: ReaderFactory) -> None:
        """Store the opening request without allocating source resources yet.

        Args:
            file_path: Local source path passed unchanged to the reader factory.
            opener: Factory responsible for constructing a fully initialized reader.
        """

        self.file_path = file_path
        self.opener = opener
        self._reader: Reader | None = None

    def __enter__(self) -> Reader:
        """Open and lend the source reader until this context exits.

        Raises:
            RuntimeError: The same session already owns an active reader.
        """

        if self._reader is not None:
            raise RuntimeError("Reader session is already open")

        self._reader = self.opener(self.file_path)

        return self._reader

    def __exit__(
        self,
        exception_type: type[BaseException] | None,
        exception: BaseException | None,
        traceback: TracebackType | None,
    ) -> None:
        """Close the reader without suppressing an exception from the context body.

        Args:
            exception_type: Exception class reported by the context-manager protocol.
            exception: Failure raised by the analysis, or None on normal completion.
            traceback: Traceback supplied by the context-manager protocol, if any.
        """

        self.close()

    def close(self) -> None:
        """Release the owned reader; repeated calls do not close it again."""

        reader = self._reader
        self._reader = None

        if reader is not None:
            reader.close()
