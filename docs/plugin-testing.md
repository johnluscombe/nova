# Plugin-owned GUI tests

External plugins own their product-specific unit, Python, and Playwright tests.
Nova Imagery owns shared host behavior and built-in Raster, SVG, and Video tests. Host
integration tests may still install packaged readers to exercise shared analysis,
IPC, workspace persistence, and plugin API contracts.

## Download a GUI build

From a reader or SAR Processing repository:

```sh
npm ci
npm run test:host
python3 -m pip install -r requirements.txt
NOVA_TEST_PYTHON=/absolute/path/to/python3 npm run test:e2e
```

`test:host` uses the GitHub CLI (`gh`) to download the `nova-plugin-test-host`
artifact from the latest successful `main` run of Nova Imagery's `ci.yml`. Authenticate
`gh` first. Private Nova Imagery repositories require a token with Actions read access
on Nova Imagery; configure `NOVA_GUI_TOKEN` in each plugin repository for CI. The default
workflow token works when the host artifact is publicly readable. No credentials
are written into the artifact.

Set `NOVA_GUI_RUN_ID` to pin a known CI run, and optionally
`NOVA_GUI_REPOSITORY=owner/repo` to test a fork. Artifacts expire after 30 days;
run Nova Imagery CI again if no retained artifact exists. The first download requires a
Nova Imagery build containing the new artifact publishing step.

The host contains the built GUI, scientific toolkit, test entry, shared
Playwright helpers, minimal image fixtures, and a manifest with its source
commit and Electron/Playwright versions. It excludes optional reader plugins,
Python environments, and Nova Imagery's node_modules. Each plugin pins its own Electron
and Playwright dependencies; use the versions recorded in `.nova-host/host.json`
when updating the host. The host is test infrastructure, not a distributed Nova Imagery
installer.

Workspace-enabled plugins require host schema version 2. Rebuild a local host
or select a newer Nova Imagery CI run if preparation reports an older host schema.

The fixture creates an isolated temporary profile, copies the plugin's current
`dist` directory there, configures its Python interpreter, launches the GUI,
and closes it and removes the profile after each test. Source files in the
plugin's `examples/data` and `tests/python` directories remain owned by that
plugin. Python fixture generators use the toolkit from the same downloaded GUI.
Optional plugins are never installed into the user's profile. The SAR Processing
suite explicitly installs its packaged NGA reader dependency as well.

The test entry automatically chooses Discard for unsaved-workspace confirmations.
Tests of Save or Cancel can override `dialog.showMessageBox` through
`application.evaluate()`. Teardown resets the answer to Discard before closing,
so an overridden Cancel response cannot block cleanup. Refresh your local test
host after changing shared fixtures.

## Test against local Nova Imagery changes

From Nova Imagery, create an uninstrumented test host:

```sh
npm run test:host:pack
```

Then, from a sibling plugin:

```sh
NOVA_TEST_HOST=../nova npm run test:host
NOVA_TEST_PYTHON=/absolute/path/to/python3 npm run test:e2e
```

`NOVA_TEST_HOST` can also point directly to an extracted host containing
`host.json`. Preparation replaces the plugin's ignored `.nova-host` directory;
repeat it after rebuilding Nova Imagery. `test:e2e` rebuilds the plugin before running
Playwright's `plugin-e2e` project. Use `-- --grep ...` to select tests or
`-- --list` to list them. Linux GUI runs need an X display, such as
`xvfb-run -a npm run test:e2e`, plus Electron's system libraries.

SAR Processing also needs the NGA reader's Python requirements:

```sh
python3 -m pip install -r node_modules/@nova/nga-imagery-reader/dist/requirements.txt
```

## Ownership and reporting

- NGA Imagery Reader: SICD/SIDD/CPHD/CRSD variants, channels, source metadata,
  scientific source inspection, and cropping.
- NASA Airborne SAR Reader: UAVSAR layer and ZIP workflows.
- NISAR Reader: SLC, covariance, interferometry, offsets, and layer persistence.
- Capella Reader: native SLC and detected/geocoded products.
- SAR Processing: formation, derived products, cancellation, and processing chains.

Each repository uploads Playwright failure traces from its own CI. These suites
exercise a plain GUI build; their coverage is not merged into Nova Imagery's host
coverage number. The base app retains generic plugin protocol and shared UI
coverage. The Python forwarding wrappers formerly in Nova Imagery are removed because
the original suites already live in their respective reader repositories.

`testing/plugin-host` in Nova Imagery is the source for the downloaded harness. The
small `scripts/prepare-test-host.ts` bootstraps are copied into plugin repos so
no SDK release or Nova Imagery source checkout is required just to download a test host.
Keep their download protocol in sync when changing the host archive schema.

The shared GUI fixture launches with `--no-splash` and waits for the main title
bar before yielding the application. This keeps reader tests from selecting a
transient splash window. Normal launches retain the splash screen; its lifecycle
is covered by the application unit tests.
