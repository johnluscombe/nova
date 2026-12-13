"""Inspect or preview common scientific data sources independently of image loading."""

import json
import sys
from pathlib import Path


def main() -> None:
    """Load the injected host toolkit and return one bounded JSON response."""
    sys.path.insert(0, sys.argv[1])
    sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
    from raster.backend.data_import.reader import preview_source
    from raster.backend.data_import.schemas import (
        ImportConfiguration,
        InspectionOptions,
    )
    from raster.backend.data_import.sources import inspect_source

    config = json.loads(sys.argv[3]) if len(sys.argv) > 3 else None
    if config is not None:
        if not isinstance(config, dict):
            raise ValueError("Importer options must be an object")
        schema = ImportConfiguration if "kind" in config else InspectionOptions
        config = schema.model_validate(config).model_dump()
    result = (
        preview_source(config)
        if config and config.get("kind")
        else inspect_source(sys.argv[2], config)
    )
    print(json.dumps(result, allow_nan=False))


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(str(error), file=sys.stderr)
        raise SystemExit(1)
