"""Progress messages for bounded scientific image preview loading."""

import sys

_last_percent = -1


def report_load_progress(percent: int) -> None:
    """Send distinct percentage updates without changing the worker JSON output.

    Args:
        percent: Completed preview loading work from 0 to 100.
    """
    global _last_percent
    if percent != _last_percent:
        print(f"NOVA_LOAD_PROGRESS:{percent}", file=sys.stderr, flush=True)
        _last_percent = percent
