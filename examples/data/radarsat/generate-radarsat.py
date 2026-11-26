"""Generate synthetic native RADARSAT-2/RCM XML and complex TIFF examples."""

from pathlib import Path
import warnings

import numpy as np
import rasterio
from lxml import etree
from lxml.builder import ElementMaker

ROOT = Path(__file__).resolve().parent
POLARIZATIONS = ("HH", "HV")
IQ_COMPONENT_BITS = 16
IQ_COMPONENT_MASK = 0xFFFF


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


class ProductXml:
    """Build the native product tree with namespace-aware lxml elements."""

    def __init__(self, mission: str) -> None:
        """Configure the mission's namespace and element factory.

        Args:
            mission: Mission identifier used in the native namespace.
        """

        self.mission = mission
        namespace = f"http://www.rsi.ca/{mission.lower()}/prod/xml/schemas"
        self.elements = ElementMaker(
            namespace=namespace, nsmap={None: namespace}
        )

    def source_attributes(self) -> etree._Element:
        """Describe the satellite and its two polarization channels."""

        element = self.elements
        satellite = "RADARSAT-2" if self.mission == "RS2" else "RCM1"
        return element.sourceAttributes(
            element.satellite(satellite),
            element.radarParameters(
                element.polarizations(" ".join(POLARIZATIONS)),
                element.acquisitionType("Fine"),
            ),
        )

    def processing_information(self) -> etree._Element:
        """Describe the synthetic SLC processing and acquisition times."""

        element = self.elements
        return element.imageGenerationParameters(
            element.generalProcessingInformation(element.productType("SLC")),
            element.sarProcessingInformation(
                element.zeroDopplerTimeFirstLine("2024-01-01T00:00:00Z"),
                element.zeroDopplerTimeLastLine("2024-01-01T00:00:01Z"),
            ),
        )

    def image_attributes(self, width: int, height: int) -> list[etree._Element]:
        """Build the mission-specific raster description and measurement references.

        Args:
            width: Number of source samples per line.
            height: Number of source image lines.
        """

        element = self.elements
        if self.mission == "RS2":
            return [
                element.imageAttributes(
                    element.rasterAttributes(
                        element.numberOfSamplesPerLine(str(width)),
                        element.numberofLines(str(height)),
                        element.bitsPerSample("16"),
                        element.dataType("Complex"),
                    ),
                    *(
                        element.fullResolutionImageData(
                            f"image_{polarization}.tif", pole=polarization
                        )
                        for polarization in POLARIZATIONS
                    ),
                )
            ]

        return [
            element.sceneAttributes(
                element.numberOfEntries("1"),
                element.imageAttributes(
                    element.samplesPerLine(str(width)),
                    element.numLines(str(height)),
                    *(
                        element.ipdf(
                            f"../imagery/image_{polarization}.tif",
                            pole=polarization,
                        )
                        for polarization in POLARIZATIONS
                    ),
                ),
            ),
            element.imageReferenceAttributes(
                element.rasterAttributes(
                    element.sampleType("Complex"),
                    element.dataType("Integer"),
                    element.bitsPerSample("16"),
                ),
            ),
        ]

    def write(self, destination: Path, width: int, height: int) -> None:
        """Serialize a complete native XML document with readable indentation.

        Args:
            destination: Main product.xml destination.
            width: Number of source samples per line.
            height: Number of source image lines.
        """

        root = self.elements.product(
            self.source_attributes(),
            self.processing_information(),
            *self.image_attributes(width, height),
        )
        root.addprevious(
            etree.Comment(
                " Synthetic Nova numerical fixture; not a real acquisition. "
            )
        )
        etree.ElementTree(root).write(
            str(destination),
            encoding="UTF-8",
            xml_declaration=True,
            pretty_print=True,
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
    entry = metadata_directory / "product.xml"
    ProductXml(mission).write(entry, width, height)

    return entry


if __name__ == "__main__":
    for mission in ("RS2", "RCM"):
        print(write_product(ROOT / mission.lower(), mission))
