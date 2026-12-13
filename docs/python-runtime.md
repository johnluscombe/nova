# Private scientific Python runtime

Installed Nova Imagery includes Python and the dependencies for its bundled scientific and
numerical raster readers. No terminal commands, Python installation, or first-run
download is required. The runtime lives at `resources/python` (macOS:
`Nova Imagery.app/Contents/Resources/python`) outside Electron's archive.

Both bundled plugin manifests use `parameters.python: "auto"`. Installed apps
select private Python; explicit custom paths/commands take precedence. Existing
user plugin overrides keep their explicit settings. Development uses
`~/.nova/bin/python3` or Windows `~/.nova/Scripts/python.exe`, falling back to the
platform Python command. Those development/custom environments need their own
requirements installation.

The worker ignores user Python packages, PYTHONPATH, and PYTHONHOME when using
private Python. Matplotlib writes its cache to a temporary directory rather than
the installed app. A missing installed runtime is an installation error rather
than a fallback to an unrelated system Python.

## Building

`npm run build` prepares the runtime automatically in Quasar's beforePackaging
hook, then copies it to the application resources. `--skip-pkg` test builds and
development startup do not download it. To prepare or check it separately:

```sh
npm run runtime:prepare
node scripts/verify-python-runtime.ts
npm run build
node scripts/verify-python-runtime.ts --packaged

# Optional edition, including NGA reader dependencies
npm run build:nga
node scripts/verify-python-runtime.ts --packaged
```

The build downloads a pinned CPython 3.12.16 install-only distribution from
[python-build-standalone](https://github.com/astral-sh/python-build-standalone/releases/tag/20261124),
verifies its SHA-256, and installs wheels for both plugin requirements using that
interpreter. There is no dependency on a build machine's Python installation.
Runtime/dependency license files stay with the distribution. `nova-runtime.json`
records the upstream archive digest and exact installed package versions.

`npm run build:nga` selects `NOVA_BUNDLE=nga`. Packaging copies the compiled
`@nova/nga-imagery-reader` package from Nova Imagery's local npm installation into the
application's bundled plugin directory. `npm ci` installs that package from the
committed `vendor/nova-nga-imagery-reader-0.1.0.tgz` archive, checked against the
lockfile integrity; CI does not fetch plugin source or artifacts from another
repository. Updating this edition's reader requires an intentional archive and
lockfile update in Nova Imagery.

This edition adds the reader's `requirements.txt` to runtime preparation and
cache fingerprinting. The packaged reader uses `python: auto` with
`managedDependencies: false`, since its dependencies already reside in the
private runtime. Its standalone package is unchanged. User-installed copies can
still override the bundled reader and retain their own managed environments.
The base edition continues to ship only its existing plugins. No first-launch
plugin copy or dependency download is needed for the NGA edition.

Build on the target OS and architecture: macOS arm64/x64, Linux arm64/x64, or
Windows x64. Universal macOS builds, Windows arm64, and cross-packaging are not
supported by this runtime preparation. The current application publishing workflow
produces base and NGA editions for macOS and Windows x64; the Linux job verifies
the standalone base runtime.
Wheels can impose a newer OS baseline than the interpreter itself.

Generated files live in ignored `.runtime/python`. The dependency requirements,
platform, architecture, and upstream version determine cache validity. Remove
`.runtime/python` to refresh resolved dependencies after updating package ranges.
The initial preparation requires network access; repeat builds reuse the prepared
runtime when its fingerprint matches. Keep dependency maintenance and upstream
Python checksum/version updates together.

CI verifies private dependencies and all bundled numerical example formats with
system Python removed from PATH. The macOS and Windows jobs repeat those checks
using the actual packaged interpreter and packaged worker modules, proving
relocation. NGA edition verification also opens real SICD, SIDD, CPHD, and CRSD
examples through the packaged NGA worker.
Runtime resolver unit tests cover packaged defaults, Windows executable layout,
explicit overrides, missing-runtime errors, and development fallback.

## Third-party plugins

Other plugins access shared Python through the host's optional
`initialize(context)` hook and `context.python.resolve()` / `context.python.run()`.
They can request an isolated dependency environment by supplying a plugin-local
requirements file. Those packages are installed under user data, never into the
private application runtime. See [the plugin Python API](image-plugins.md#shared-python-services)
and `examples/plugins/python/` for details.

## Python formatting

Install the pinned development tools in your development Python environment
(activate its virtual environment first):

```sh
python scripts/install-python-dependencies.py
npm run format:python
npm run format:python:check
```

The environment's `ruff` executable must be on PATH when running npm commands.
`npm run lint` also formats Python, and `npm run lint:check` checks it without
writing changes. CI installs the same pinned Ruff version and runs that check.
The workspace recommends the Ruff VS Code extension and selects it as the Python
formatter on save. Other languages continue to use Oxc.

`ruff.toml` keeps the existing 88-column, four-space, double-quote style and targets
Python 3.12. Generated output, dependencies, caches, and the private Python runtime
are excluded. Ruff is a development dependency and is not shipped with Nova Imagery.

NISAR is supplied by the optional NISAR Reader plugin, which declares its own
h5py, NumPy, Pillow, and rasterio requirements. Base Nova Imagery also includes h5py and SciPy for generic HDF5 and MATLAB data imports;
NISAR-specific interpretation remains in the separately installed reader. With `python: "auto"`, the plugin Python service prepares those
dependencies separately; an explicitly configured interpreter must provide them.

Development dependencies download pinned scientific-io wheels from GitHub Releases. Install them from
Nova with `python scripts/install-python-dependencies.py` after `npm ci`; add
`--base-only` to omit the optional reader test packages. This uses each plugin's
requirements directory so local wheel paths resolve correctly. Installed Nova
already carries its built-in reader packages in the bundled Python runtime.

## Worker request validation

The shared worker validates incoming operation payloads, provider identities,
import descriptors and reader settings using Pydantic v2. The private runtime
includes this dependency. Managed plugin environments install the host's schema
support alongside plugin requirements, and their cache key includes that support
requirement, so existing reader plugins do not reuse an incompatible environment.

Plugins using `managedDependencies: false` or a custom interpreter must install
Pydantic v2 in that interpreter along with their other requirements. The shared
scientific-io packages remain independent of Nova's request schemas.
