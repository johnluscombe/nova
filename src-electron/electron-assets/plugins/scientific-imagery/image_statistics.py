"""Finite-value percentile summaries shared by previews and polygon analysis."""


def image_statistics(magnitude):
    """Compute percentiles 0 through 100 over finite values; empty input yields nulls."""

    import numpy as np

    values = magnitude[np.isfinite(magnitude)].astype(np.float64)
    percentiles = list(range(101))

    def label(value):
        """Format the ordinal label for an integer percentile."""

        suffix = (
            "th"
            if 10 <= value % 100 <= 20
            else {1: "st", 2: "nd", 3: "rd"}.get(value % 10, "th")
        )

        return f"{value}{suffix} percentile"

    labels = [label(value) for value in percentiles]

    if not values.size:
        return dict.fromkeys(labels)

    return dict(zip(labels, map(float, np.percentile(values, percentiles))))
