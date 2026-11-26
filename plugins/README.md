# Optional Nova plugins

These product families are maintained with Nova but are **not included in the
application or loaded automatically during development**:

| Folder         | Product family                           |
| -------------- | ---------------------------------------- |
| `nisar`        | NASA–ISRO NISAR (joint US/India mission) |
| `sentinel1`    | ESA/Copernicus Sentinel-1                |
| `iceye`        | ICEYE                                    |
| `palsar`       | JAXA ALOS PALSAR / PALSAR-2              |
| `terrasar`     | TerraSAR-X / TanDEM-X                    |
| `radarsat2`    | RADARSAT-2                               |
| `rcm`          | RADARSAT Constellation Mission           |
| `cosmo-skymed` | COSMO-SkyMed / CSG                       |

Nova ships SICD, SIDD, CPHD, CRSD, Capella, UAVSAR, Raster and SVG support. This is
a default-distribution choice, not a restriction on where an image was collected.

## Install

1. Extract the optional plugin collection archive, or use the folders here.
2. Copy a desired **whole family folder**, such as `nisar`, into Nova's user
   plugins directory. Keep `plugin.json`, `index.ts` and `backend/` together.
3. Restart Nova. Its file picker and reader selection now include that family.

Typical plugin directories:

- macOS: `~/Library/Application Support/Nova/plugins/`
- Windows: `%APPDATA%/Nova/plugins/`
- Linux: `~/.config/Nova/plugins/`

Use the actual directory reported by Nova if it differs. Install plugins by
copying folders, not through Add Image; Add Image imports imagery archives.

The current optional families reuse Nova's shared scientific toolkit and private
Python runtime. They do not need a separate Python installation. All common Image
tab controls and supported source operations remain available after installation.

## Development and tests

E2E fixtures install these folders into temporary profiles, exercising the same
installation path as users. The default-distribution test disables that fixture
and verifies the application's eight shipped plugins. Standalone Python tests
explicitly opt into this directory via their test setup helper.

The normal runtime smoke test checks shipped formats. To also validate these
repository optional readers, run:

```sh
node scripts/verify-python-runtime.ts --optional-plugins
```

CI distributes `Nova-optional-plugins` separately from the application artifact.
Reader code is trusted local Python/TypeScript code, like any other Nova plugin.
