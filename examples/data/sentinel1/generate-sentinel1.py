"""Generate small synthetic GRD/SLC SAFE-layout examples, not ESA-certified products."""

from pathlib import Path
import sys
import xml.etree.ElementTree as ET
import numpy as np
import rasterio


def add(parent, name, value=None, **attributes):
    """Append a fixture XML element with optional text."""
    element = ET.SubElement(parent, name, attributes)
    if value is not None:
        element.text = str(value)
    return element


def write_safe(root, kind="GRD", width=256, height=192):
    """Write two annotated measurements with known values and optional SLC burst padding."""
    root = Path(root)
    for directory in ("measurement", "annotation"):
        (root / directory).mkdir(parents=True, exist_ok=True)
    manifest = ET.Element("{urn:ccsds:schema:xfdu:1}XFDU")
    metadata = add(manifest, "metadataSection")
    platform = add(metadata, "{http://www.esa.int/safe/sentinel-1.0}platform")
    add(
        platform,
        "{http://www.esa.int/safe/sentinel-1.0}familyName",
        "SENTINEL-1",
    )
    objects = add(manifest, "dataObjectSection")
    for index, polarization in enumerate(("VH", "VV"), 1):
        swath = f"IW{index}" if kind == "SLC" else "IW"
        name = f"s1a-{swath.lower()}-{kind.lower()}-{polarization.lower()}-demo-{index:03d}"
        values = (
            np.arange(1, width * height + 1, dtype="float32").reshape(
                height, width
            )
            * index
        )
        if kind == "SLC":
            values = (values + 2j * values).astype("complex64")
        else:
            values = values.astype("uint16")
        with rasterio.open(
            root / "measurement" / (name + ".tiff"),
            "w",
            driver="GTiff",
            width=width,
            height=height,
            count=1,
            dtype=values.dtype,
            compress="deflate",
        ) as image:
            image.write(values, 1)
        product = ET.Element("{urn:nova:synthetic:annotation}product")
        header = add(product, "adsHeader")
        for key, value in dict(
            missionId="S1A",
            productType=kind,
            swath=swath,
            polarisation=polarization,
            mode="IW",
            startTime="2025-01-01T12:00:00Z",
            stopTime="2025-01-01T12:00:25Z",
            absoluteOrbitNumber="12345",
        ).items():
            add(header, key, value)
        general = add(product, "generalAnnotation")
        add(add(general, "productInformation"), "pass", "DESCENDING")
        info = add(add(product, "imageAnnotation"), "imageInformation")
        for key, value in dict(
            numberOfSamples=width,
            numberOfLines=height,
            rangePixelSpacing=10,
            azimuthPixelSpacing=10,
        ).items():
            add(info, key, value)
        grid = add(
            add(product, "geolocationGrid"),
            "geolocationGridPointList",
            count="2",
        )
        for latitude, longitude in ((40, -120), (39.9, -119.8)):
            point = add(grid, "geolocationGridPoint")
            add(point, "latitude", latitude)
            add(point, "longitude", longitude)
        if kind == "SLC":
            timing = add(product, "swathTiming")
            add(timing, "linesPerBurst", height // 2)
            bursts = add(timing, "burstList", count="2")
            for index_burst in range(2):
                burst = add(bursts, "burst")
                first = [1 if index_burst == 0 else 2] * (height // 2)
                last = [width - 2] * (height // 2)
                first[0] = last[0] = -1
                add(
                    burst,
                    "firstValidSample",
                    " ".join(map(str, first)),
                    count=str(height // 2),
                )
                add(
                    burst,
                    "lastValidSample",
                    " ".join(map(str, last)),
                    count=str(height // 2),
                )
        ET.ElementTree(product).write(
            root / "annotation" / (name + ".xml"),
            encoding="utf-8",
            xml_declaration=True,
        )
        for directory, extension in (
            ("measurement", ".tiff"),
            ("annotation", ".xml"),
        ):
            obj = add(objects, "dataObject", ID=f"{directory}-{index}")
            add(
                add(obj, "byteStream"),
                "fileLocation",
                href=f"./{directory}/{name}{extension}",
            )
    file = root / "manifest.safe"
    ET.ElementTree(manifest).write(file, encoding="utf-8", xml_declaration=True)
    return file


def main():
    """Generate both sample products beside this script or in a chosen directory."""
    directory = (
        Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).parent
    )
    for kind in ("GRD", "SLC"):
        print(write_safe(directory / f"S1A_DEMO_{kind}.SAFE", kind))


if __name__ == "__main__":
    main()
