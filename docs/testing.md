# Testing

- `npm test` runs the TypeScript unit tests with Vitest.
- `npm run test:watch` runs Vitest in watch mode.
- `npm run test:e2e` builds the Electron app without packaging and runs Playwright.
- `npm run test:e2e:ui` opens Playwright's UI using the last build. Run
  `npm run test:e2e` first, or rebuild with `npx quasar build -m electron --skip-pkg`.

Playwright uses the Electron executable installed in `src-electron`; no browser
installation is needed. A desktop session is required (use `xvfb-run` on headless
Linux). Tests use a temporary user profile and workspace, stub native file dialogs,
and remove their profile afterward. End-to-end tests cover workspace creation and reopening, loading widgets,
metadata and statistics, movement and resizing, ribbon contributions, canceled
dialogs, missing images, and save failures. Test plugins run inside the real
Electron process and use release files to control slow decoding deterministically.
Failure traces are stored under `test-results/`.

Python unit tests live in `tests/unit/python/`. They run separately from Vitest
because they require the scientific imagery plugin's Python environment:
`<venv>/bin/python tests/unit/python/geotiff-reader.test.py`.
External reader Python suites run in their own repositories.

### Istanbul coverage

- `npm run test:coverage` generates unit reports in `coverage/unit/`.
- `npm run test:e2e:coverage` builds an instrumented Electron renderer, runs
  Playwright, and generates reports in `coverage/playwright/`.

Each directory contains `index.html` and `lcov.info`. The JSON reports are
`coverage/unit/coverage-final.json` and
`coverage/playwright/coverage-playwright.json`. Coverage summaries also appear in the terminal. Reports are ignored by Git.

Unit coverage includes TypeScript application logic, TypeScript image plugins,
and Vue components. Vue unit tests use jsdom and stub native IPC/Quasar controls.
Electron main/preload entrypoints remain outside its scope.
Playwright coverage measures renderer files loaded by the tests, including Vue
components, and maps results back to original sources. It does not currently
measure Electron main/preload, plugin subprocesses, or Python. The two reports
have different scopes; the combined report takes the union of their files.

Instrumentation is enabled only by `NOVA_COVERAGE=1` during the coverage build.
Normal development and production builds do not include coverage instrumentation.
Coverage is collected before the test app closes, including on test failures;
missing instrumentation fails the coverage run instead of producing an empty
report. Playwright raw data is cleared for each run, merged across tests, and kept
in `coverage/playwright/raw/` for inspection.

### Combined coverage

`npm run test:coverage:all` runs both suites with coverage and generates a single
Istanbul report in `coverage/combined/` using Istanbul's coverage-map merger and `nyc report`. The final summary’s **Lines**
percentage is the single overall metric. Shared files are merged by source path:
a line covered by either suite is covered in the combined report. Percentages
are computed from merged counts, not averaged between suites.

Open `coverage/combined/index.html` for details. `coverage-summary.json` contains
`total.lines.pct` for CI, alongside statement, function, and branch summaries.
LCOV and the merged raw JSON are also generated. Electron main/preload and Python
remain outside the combined scope.

`npm run coverage:merge` merges existing unit and Playwright reports without
rerunning tests. Use it only for reports from the same checkout; use
`npm run test:coverage:all` to generate fresh reports together. Both input reports
must be present. The full command stops if either suite fails. The merge script normalizes Windows and POSIX path
separators before combining coverage, so a file covered by both suites is counted
once. `nyc report` generates the final reports.

The Playwright coverage reporter optionally accepts an existing Istanbul JSON
file instead of merging its default `coverage/playwright/raw/*.json` inputs:

```ts
reporter: [
    ["list"],
    [
        "./tests/e2e/support/coverage-reporter.ts",
        { rawInputFile: "artifacts/coverage.json" }
    ]
];
```

Relative paths resolve from the working directory. Custom input is preserved at
startup and must exist by the end of the run. Reports still go to
`coverage/playwright/`. This setting changes the reporter's input; it does not
change where `collectCoverage` writes its per-window files.

All Electron specs should import `test` and `expect` from `./fixtures` rather than
`@playwright/test`. The shared automatic `application` fixture launches an isolated
app per test and collects coverage before closing it, including on failures. The
`profile` fixture supplies the temporary directory and removes it after app
teardown. Specs can access them with `async ({ application, profile }) => { ... }`;
no per-spec coverage hooks are needed.

Playwright suites are organized as named `projects` in `playwright.config.ts`.
The `e2e` project discovers `tests/e2e/**/*.spec.ts`; e2e npm commands explicitly
select `--project=e2e`. Future component tests can use a separate project and test
directory without being picked up by the Electron suite. Component tests will
also need their own component-testing setup and fixtures.

Coverage instrumentation lives in `tests/coverage/instrumentation.ts`. It passes
Vite's combined source map directly to Istanbul, preserving original Vue SFC
locations. A regression test verifies that generated line 1 remaps to original
line 5 before merging. Avoid replacing those maps with identity maps: that makes
unit and e2e coverage refer to different lines in the same Vue source file.

Plugin-owned Vue settings panels are included alongside the main renderer. The
combined percentage measures TypeScript/Vue code in the configured scope, not
Python readers or the native Electron main/preload entrypoints. Those entrypoints
retain their existing exclusions; native behavior is also exercised by Electron
tests and worker command contracts by unit tests.

## GitHub Actions

Set `NOVA_TEST_PYTHON` to an installed interpreter to run the radar/GeoTIFF
Electron tests with a specific Python environment. It must have the scientific
and Raster requirements installed, including Rasterio. The default remains the
configured scientific interpreter or the platform Python command.

`.github/workflows/ci.yml` runs on pushes and pull requests to `main`, and supports
manual dispatch. The macOS job installs both npm lockfiles, checks types and lint,
runs Python/SarPy tests, and runs the combined Vitest/Playwright coverage command.
It then builds and uploads an unsigned macOS app archive. Download `Nova-macos`
from a successful Actions run; the archive preserves app permissions and symlinks.

The Actions summary displays coverage percentages. The `combined-coverage`
artifact contains the HTML, LCOV, JSON, and summary reports; failed runs also
upload available Playwright traces. Artifacts expire after 14 days (failure
traces after 7 days).

After all checks and packaging succeed on `main`, a separate job uses the built-in
`GITHUB_TOKEN` to create/update the `coverage` branch with a Shields-compatible
`coverage.json` and `coverage-summary.json`. The README badge uses combined
**line coverage**, including unit and renderer e2e results. No personal token,
external coverage account, or GitHub Pages setup is needed. The first successful
main-branch run initializes the badge. Fork PRs never publish badge data; test
jobs have read-only repository permissions. Repository/org policy must allow
the publishing job's `contents: write` permission.

The macOS package is unsigned; this workflow does not sign, notarize, or publish a
release. Windows and Linux installers are not produced by this workflow.

### Test layout

TypeScript tests are grouped by feature so related checks stay together:

- `tests/unit/application/`: application shell, ribbon, settings, and classification.
- `tests/unit/analysis/`: statistics, regions, slices, axes, and measurements.
- `tests/unit/image/`: image editing, overlays, and saving.
- `tests/unit/plugins/`: decoder contracts and plugin integration.
- `tests/unit/workspace/`: workspaces, widget lifecycle, linking, and window layout.
- `tests/unit/video/`: video behavior and display settings.
- `tests/unit/infrastructure/`: coverage, packaging, runtime, and export infrastructure.
- `tests/unit/python/`: standalone Python reader and processing tests.

Playwright follows the same feature groups under `tests/e2e/`. Shared fixtures,
helpers, the Electron launcher, and coverage collection/reporting live in
`tests/e2e/support/`. Both test runners discover feature subdirectories recursively.
For example, run `npx vitest run tests/unit/plugins/` or
`npm run test:e2e -- tests/e2e/workspace/` to target a feature area.

### Radar product variations

See the [CPHD support audit](cphd-support-audit.md) for the distinction between
decoding regressions, untested layouts, unavailable capabilities, and conformance
evidence. The audit includes known fixture limitations and prioritized follow-up.

The NGA Imagery Reader repo's `tests/python/product-variations.test.py` uses actual SarPy/SARkit containers
to verify SICD 1.x XML versions and segmentation, nonlinear amplitude/phase
samples, SIDD 1–3 monochrome/RGB encodings, associated SICD metadata and multiple
derived images, scaled integer CPHD signals, and CRSDsar/CRSDrcv encodings.
Checks compare source pixels, slices, polygon percentiles/histograms, and numerical
exports against independent expected arrays, including zero amplitude factors and
integer limits. Source files must remain unchanged.

Its `tests/e2e/products/product-variations.spec.ts` imports every corresponding committed
example through Electron and checks a known source value. See the
[example matrix](../examples/data/README.md#sicd-sidd-cphd-and-crsd-variation-fixtures)
for regeneration and remaining limitations. These tests establish compatibility
with specific synthetic layouts, rather than full standard conformance.

## Data Import

`tests/unit/python/data-import.test.py` exercises source discovery, read-only
raw byte layouts, array planes, classic/v7.3 MATLAB, HDF5 links, CSV parsing,
coordinate vectors, complex values, and precision limits. Run it with the
configured scientific Python interpreter.

`tests/e2e/plugins/data-import.spec.ts` tests the shared dialog, source values,
cancellation, visual export, and workspace restoration after deleting the
disposable descriptor cache. Samples live in `examples/data/numeric/` and can
be regenerated with `generate-numeric.py`.

## External plugin tests

Format-specific suites live in the plugin repositories and run against a
separately downloaded Nova Imagery GUI. See [Plugin-owned GUI tests](plugin-testing.md).
Nova Imagery retains built-in reader tests and shared host integration coverage.
