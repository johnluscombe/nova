"""Discover installed scientific family providers without a central format list."""

from __future__ import annotations
import importlib.util
import os
import sys
from pathlib import Path
from typing import TYPE_CHECKING
from request_models import ProviderManifest

if TYPE_CHECKING:
    from contracts import PathInput, Reader


_provider_directory: Path | None = None

PLUGIN_DIRECTORY = Path(__file__).resolve().parents[3] / "plugins"
if str(PLUGIN_DIRECTORY) not in sys.path:
    sys.path.insert(0, str(PLUGIN_DIRECTORY))


def provider_directories() -> list[Path]:
    """List explicitly installed providers before bundled fallback decoders."""

    roots = [
        *(
            Path(item).resolve()
            for item in os.environ.get(
                "NOVA_SCIENTIFIC_PLUGIN_DIRECTORIES", ""
            ).split(os.pathsep)
            if item
        ),
        PLUGIN_DIRECTORY,
    ]
    folders = []
    for root in roots:
        if (root / "plugin.json").is_file():
            folders.append(root)
        elif root.is_dir():
            folders.extend(
                folder for folder in sorted(root.iterdir()) if folder.is_dir()
            )
    return list(dict.fromkeys(folders))


def open_family(
    file_path: PathInput, band: int, max_pixels: int
) -> Reader | None:
    """Select a family provider using its manifest claims and content probe.

    Args:
        file_path: Local product entry path.
        band: One-based source measurement selector.
        max_pixels: Source pixel limit; zero disables the limit.
    """

    path = Path(file_path)
    for folder in (
        [_provider_directory] if _provider_directory else provider_directories()
    ):
        provider = folder / "backend/provider.py"
        manifest_file = folder / "plugin.json"
        if not provider.is_file() or not manifest_file.is_file():
            continue
        manifest = ProviderManifest.model_validate_json(
            manifest_file.read_text()
        ).model_dump()
        if not (
            path.suffix[1:].lower() in manifest.get("extensions", [])
            or path.name.lower()
            in [name.lower() for name in manifest.get("filenames", [])]
            or any(
                path.name.lower().startswith(prefix.lower())
                for prefix in manifest.get("filenamePrefixes", [])
            )
        ):
            continue
        spec = importlib.util.spec_from_file_location(
            f"nova_family_{folder.name}", provider
        )
        module = importlib.util.module_from_spec(spec)
        sys.modules[spec.name] = module
        backend = str(folder / "backend")
        if backend not in sys.path:
            sys.path.insert(0, backend)
        spec.loader.exec_module(module)
        if module.matches(str(path)):
            reader = module.open_reader(str(path), band, max_pixels)
            if not hasattr(reader, "nova_family"):
                reader.nova_family = manifest["id"].removeprefix("nova.")
            return reader
    return None


def set_provider_directory(directory: str) -> None:
    """Bind this worker request to the trusted owning plugin's provider.

    Args:
        directory: Absolute installed plugin directory supplied by the host.
    """

    global _provider_directory
    _provider_directory = Path(directory).resolve()
    import readers

    backend = str(_provider_directory / "backend")
    if backend not in sys.path:
        sys.path.insert(0, backend)
    modules = str(_provider_directory / "backend/readers")
    if modules not in readers.__path__:
        readers.__path__.insert(0, modules)


def has_family_claim(file_path: PathInput) -> bool:
    """Check installed providers' manifest claims without importing their decoders.

    Args:
        file_path: Local product or annotation path.
    """

    source = Path(file_path)
    folders = (
        [_provider_directory] if _provider_directory else provider_directories()
    )
    for folder in folders:
        manifest_file = folder / "plugin.json"
        if (
            not (folder / "backend/provider.py").is_file()
            or not manifest_file.is_file()
        ):
            continue
        manifest = ProviderManifest.model_validate_json(
            manifest_file.read_text()
        ).model_dump()
        if (
            source.suffix[1:].lower() in manifest.get("extensions", [])
            or source.name.lower()
            in [name.lower() for name in manifest.get("filenames", [])]
            or any(
                source.name.lower().startswith(prefix.lower())
                for prefix in manifest.get("filenamePrefixes", [])
            )
        ):
            return True
    return False


def worker_settings() -> object:
    """Find an installed provider offering legacy worker decode settings."""
    for folder in provider_directories():
        file = folder / "backend/provider.py"
        if not file.is_file():
            continue
        spec = importlib.util.spec_from_file_location(
            f"nova_settings_{folder.name}", file
        )
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        if hasattr(module, "worker_settings"):
            return module.worker_settings()
    raise ValueError("No installed provider offers raster decode settings")


def recognizes_source(file_path: PathInput) -> bool:
    """Probe installed providers without opening their source arrays.

    Args:
        file_path: Local source container or annotation.
    """
    path = Path(file_path)
    for folder in (
        [_provider_directory] if _provider_directory else provider_directories()
    ):
        file = folder / "backend/provider.py"
        manifest_file = folder / "plugin.json"
        if not file.is_file() or not manifest_file.is_file():
            continue
        manifest = ProviderManifest.model_validate_json(
            manifest_file.read_text()
        ).model_dump()
        if not (
            path.suffix[1:].lower() in manifest.get("extensions", [])
            or path.name.lower()
            in [name.lower() for name in manifest.get("filenames", [])]
            or any(
                path.name.lower().startswith(prefix.lower())
                for prefix in manifest.get("filenamePrefixes", [])
            )
        ):
            continue
        spec = importlib.util.spec_from_file_location(
            f"nova_probe_{folder.name}", file
        )
        module = importlib.util.module_from_spec(spec)
        backend = str(folder / "backend")
        if backend not in sys.path:
            sys.path.insert(0, backend)
        spec.loader.exec_module(module)
        if module.matches(str(file_path)):
            return True
    return False


def raw_metadata(file_path: PathInput) -> dict:
    """Read source metadata through the selected provider's own extractor.

    Args:
        file_path: Local source file whose metadata is requested.
    """
    if _provider_directory is None:
        raise ValueError("A metadata provider must be selected")
    file = _provider_directory / "backend/provider.py"
    spec = importlib.util.spec_from_file_location("nova_raw_metadata", file)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    if not hasattr(module, "raw_metadata"):
        raise ValueError("Raw metadata is unavailable for this reader")
    return module.raw_metadata(str(file_path))
