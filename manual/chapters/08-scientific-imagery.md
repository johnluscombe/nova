# Scientific imagery

Set up Python and work with SICD, SIDD, CPHD, CRSD, and TIFF.

## Formats and runtime setup

Scientific operations and TIFF source reading need an installed Python runtime and the plugin's Python dependencies. Python is not included in Nova. Ordinary NITF without SICD or SIDD metadata is not supported.

Create a persistent Python virtual environment and install the packages from the Scientific Imagery plugin's requirements.txt. On Windows, use python -m venv and the environment's Scripts/python.exe. On macOS or Linux, use python3 -m venv and bin/python.

| Reader             | Supported inputs                                                                |
| ------------------ | ------------------------------------------------------------------------------- |
| Scientific Imagery | SICD and SIDD NITF (.sicd, .sidd, .nitf, .ntf), CPHD (.cphd), and CRSD (.crsd). |
| Raster             | PNG and JPEG; TIFF source values through the shared Python worker.              |
| Vector             | SVG previews.                                                                   |

```
python -m venv /path/to/nova-python
/path/to/nova-python/Scripts/python.exe -m pip install -r /path/to/scientific-imagery/requirements.txt
```

> **Keep in mind**
>
> Replace the example paths with your own locations. If your environment is managed by an administrator, ask them to configure the scientific reader.

## Choose the interpreter

For an installed app, copy the complete bundled scientific-imagery plugin folder from the installation's electron-assets/plugins directory to Nova's user plugins directory, then edit that copy's plugin.json. The user plugin overrides the bundled one. Set parameters.python to the absolute path of the environment's interpreter, and restart Nova.

The user plugins directory is normally %APPDATA%/Nova/plugins/ on Windows, ~/Library/Application Support/Nova/plugins/ on macOS, or ~/.config/Nova/plugins/ on Linux. Nova also shows the directory in its plugin notice when a reader is missing or fails discovery.

TIFF belongs to Raster. To configure its Python interpreter, copy and edit the raster plugin in the same way, setting its own parameters.python to the environment's interpreter. It can use the same environment as Scientific Imagery.

In a development checkout, the bundled configuration is src-electron/electron-assets/plugins/scientific-imagery/plugin.json. Copy the entire folder for an override, including the readers subfolder. Paths containing spaces need no additional shell quotes inside the JSON value.

```
"parameters": {
    "python": "C:/Users/your-name/nova-python/Scripts/python.exe"
}
```

## Form SICD from CPHD

Formation is experimental CPU backprojection for supported monostatic FX-domain CPHD 1.x. Output uses a local ground plane at the scene reference point and is uncalibrated. A pixel spacing of 0 asks Nova to choose it automatically. Larger grids or apertures require more processing.

CRSD receive data supports complex inspection but does not offer image formation.

1. Open a supported CPHD source.
2. In Settings → Scientific Imagery, choose the backprojection output size, pixel spacing, maximum aperture vectors, and window. Save the preferences.
3. Activate the CPHD and choose Data → Form SICD in the Scientific Imagery tab.
4. Wait for the new SICD window. Use the Formation products sidebar to inspect available intermediate and final products.

## Create SIDD from SICD

Nova creates a monochrome ground-plane detected image, up to 16 megapixels. Pixel spacing 0 enables automatic sizing within output limits. The operation does not add terrain correction or radiometric calibration.

1. Open a supported SICD source.
2. In Settings → Scientific Imagery, choose SIDD version, bit depth, contrast, interpolation, and pixel spacing. Save the preferences.
3. Activate the SICD and choose Data → Create SIDD.
4. Inspect the new detected product. The scenario keeps references to both products.

> **Keep in mind**
>
> Scientific previews are quick-look displays, bounded to 1600 pixels on their longest edge. They are not a full-resolution tiled viewer or georectified map. Source inspection can still read original samples.
