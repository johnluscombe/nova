"""Generate synthetic native RADARSAT-2/RCM XML and complex TIFF examples."""

from pathlib import Path
import warnings

import numpy as np
import rasterio

ROOT = Path(__file__).resolve().parent
POLARIZATIONS = ("HH", "HV")
IQ_COMPONENT_BITS = 16
IQ_COMPONENT_MASK = 0xFFFF

PROCESSING_XML = (
    "<imageGenerationParameters>"
    "<generalProcessingInformation>"
    "<productType>SLC</productType>"
    "</generalProcessingInformation>"
    "<sarProcessingInformation>"
    "<zeroDopplerTimeFirstLine>2024-01-01T00:00:00Z</zeroDopplerTimeFirstLine>"
    "<zeroDopplerTimeLastLine>2024-01-01T00:00:01Z</zeroDopplerTimeLastLine>"
    "</sarProcessingInformation>"
    "</imageGenerationParameters>"
)


def write_measurement(
    file_path: Path,
    real: np.ndarray,
    imaginary: np.ndarray,
    separate_bands: bool,
) -> None:
    """Store I/Q as separate int16 bands or one packed uint32 band.

    Args:
        file_path: Destination TIFF measurement file.
        real: Two-dimensional real source samples.
        imaginary: Imaginary source samples with the same shape as real.
        separate_bands: Whether to write individual I and Q bands instead of packing.
    """

    height, width = real.shape
    band_count, dtype = (2, "int16") if separate_bands else (1, "uint32")

    with warnings.catch_warnings():
        warnings.simplefilter("ignore", rasterio.errors.NotGeoreferencedWarning)

        with rasterio.open(
            file_path,
            "w",
            driver="GTiff",
            width=width,
            height=height,
            count=band_count,
            dtype=dtype,
        ) as image:
            if separate_bands:
                image.write(real.astype("int16"), 1)
                image.write(imaginary.astype("int16"), 2)
            else:
                # Packed RADARSAT-2 samples place I in the high half and Q in the low half.
                packed_samples = (
                    real.astype("uint32") << IQ_COMPONENT_BITS
                ) | (imaginary.astype("uint32") & IQ_COMPONENT_MASK)
                image.write(packed_samples, 1)


def source_attributes_xml(satellite: str) -> str:
    """Describe the synthetic mission and its two polarization channels.

    Args:
        satellite: Mission-specific satellite identifier.
    """

    return (
        "<sourceAttributes>"
        f"<satellite>{satellite}</satellite>"
        "<radarParameters>"
        "<polarizations>HH HV</polarizations>"
        "<acquisitionType>Fine</acquisitionType>"
        "</radarParameters>"
        "</sourceAttributes>"
    )


def image_attributes_xml(mission: str, width: int, height: int) -> str:
    """Describe native raster dimensions and references in the mission's XML layout.

    Args:
        mission: RS2 for RADARSAT-2, otherwise the RCM layout is used.
        width: Number of source samples per image line.
        height: Number of source image lines.
    """

    if mission == "RS2":
        references = "".join(
            f'<fullResolutionImageData pole="{polarization}">'
            f"image_{polarization}.tif"
            "</fullResolutionImageData>"
            for polarization in POLARIZATIONS
        )
        return (
            "<imageAttributes>"
            "<rasterAttributes>"
            f"<numberOfSamplesPerLine>{width}</numberOfSamplesPerLine>"
            f"<numberofLines>{height}</numberofLines>"
            "<bitsPerSample>16</bitsPerSample>"
            "<dataType>Complex</dataType>"
            "</rasterAttributes>"
            f"{references}"
            "</imageAttributes>"
        )

    references = "".join(
        f'<ipdf pole="{polarization}">'
        f"../imagery/image_{polarization}.tif"
        "</ipdf>"
        for polarization in POLARIZATIONS
    )
    return (
        "<sceneAttributes>"
        "<numberOfEntries>1</numberOfEntries>"
        "<imageAttributes>"
        f"<samplesPerLine>{width}</samplesPerLine>"
        f"<numLines>{height}</numLines>"
        f"{references}"
        "</imageAttributes>"
        "</sceneAttributes>"
        "<imageReferenceAttributes>"
        "<rasterAttributes>"
        "<sampleType>Complex</sampleType>"
        "<dataType>Integer</dataType>"
        "<bitsPerSample>16</bitsPerSample>"
        "</rasterAttributes>"
        "</imageReferenceAttributes>"
    )


def write_product(
    directory: Path, mission: str = "RS2", width: int = 32, height: int = 24
) -> Path:
    """Write known HH/HV I/Q samples, using both supported TIFF band layouts.

    Args:
        directory: Destination product directory.
        mission: RS2 for RADARSAT-2 or RCM for the metadata/imagery folder layout.
        width: Number of source columns in each measurement.
        height: Number of source rows in each measurement.
    """

    directory = Path(directory)
    metadata_directory = (
        directory / "metadata" if mission == "RCM" else directory
    )
    imagery_directory = directory / "imagery" if mission == "RCM" else directory
    metadata_directory.mkdir(parents=True, exist_ok=True)
    imagery_directory.mkdir(parents=True, exist_ok=True)

    row_indices, column_indices = np.indices((height, width))
    for layer_index, polarization in enumerate(POLARIZATIONS):
        real = row_indices * 100 + column_indices + 1 + layer_index * 1000
        imaginary = -(column_indices + 2)
        separate_bands = layer_index == 0 or mission == "RCM"

        write_measurement(
            imagery_directory / f"image_{polarization}.tif",
            real,
            imaginary,
            separate_bands,
        )

    # RCM references sibling imagery from metadata/product.xml; RS2 is flat.
    satellite = "RADARSAT-2" if mission == "RS2" else "RCM1"
    source = source_attributes_xml(satellite)
    body = image_attributes_xml(mission, width, height)
    entry = metadata_directory / "product.xml"
    product_xml = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        "<!-- Synthetic Nova numerical fixture; not a real acquisition. -->\n"
        f'<product xmlns="http://www.rsi.ca/{mission.lower()}/prod/xml/schemas">'
        f"{source}{PROCESSING_XML}{body}"
        "</product>"
    )
    entry.write_text(product_xml, encoding="utf-8")

    return entry


if __name__ == "__main__":
    for mission in ("RS2", "RCM"):
        print(write_product(ROOT / mission.lower(), mission))
