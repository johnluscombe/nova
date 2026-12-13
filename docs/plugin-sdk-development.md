# Developing Nova Imagery and external plugins

The public TypeScript API now lives in the independent `nova-plugin-sdk` repo.
Nova Imagery and built-in/example plugins import it through `@nova/plugin-sdk`. Host type
modules re-export extracted contracts for internal compatibility; they no longer
define a second copy. UI-only state and host validators remain in Nova Imagery.

```text
Documents/
  nova/                  # Application and built-in plugins
  nova-plugin-sdk/       # Public declarations and contract type tests
  nova-plugin-example/   # Independent example, Python worker, and tests
  nova-nga-imagery-reader/ # Optional SICD, SIDD, CPHD, and CRSD reader
  nova-sar-processing/   # Optional SAR processing workflows
  nova-nasa-airborne-sar-reader/ # Optional UAVSAR reader
  nova-nisar-reader/       # Optional NISAR HDF5 reader
  nova-capella-reader/     # Optional native Capella reader
```

The sibling repositories are initialized locally with no remote or commits made
by the extraction. They can be reviewed and assigned remote repositories later.
Nothing has been published. Their CI workflows build/test independently.

## Dependency and packaging boundary

This first SDK release is **types only**. It has no Electron, Vue, Quasar, or Nova Imagery
runtime imports. Python services and the scientific factory remain host-injected
through `initialize(context)`. `python/provider.pyi` documents the structural
provider contract and is not a runtime Python dependency. The scientific factory
is still tied to the Nova Imagery host release; independent toolkit version negotiation
is not implemented in this extraction.

Until the SDK is published, Nova Imagery, NGA Imagery Reader, NASA Airborne SAR Reader, NISAR Reader, Capella Reader, the external example, and SAR Processing pin
`vendor/nova-plugin-sdk-0.1.0.tgz` as a development dependency. Their lockfiles
record its integrity. A normal `npm ci` therefore needs no sibling checkout and
no unpublished registry package. Compiled plugin entries contain no SDK runtime
import. After publication, replace the archive dependency with a pinned SDK
release and retain package-isolation tests.

## Work on the SDK

In `nova-plugin-sdk`, run `npm ci`, `npm run build`, and `npm test`. The latter
checks valid plugin implementations and rejects invalid manifests/metadata with
TypeScript negative tests. Review public contracts before changing them. Until
the first GitHub release, keep the SDK at `0.1.0` and replace its vendored archive
when contracts change. Manifest `apiVersion: 1` and SDK semantic
versions serve different purposes; sharing an API number alone is not a blanket
compatibility guarantee.

From Nova Imagery, run `npm run sdk:refresh` to test/build/pack the adjacent SDK and update
the archive dependencies/lockfiles in Nova Imagery, the plugin example, and SAR
Processing when those sibling checkouts are present. An alternate SDK checkout
can be passed as an argument. This runs code in that trusted SDK checkout and writes its build output.
The refresh removes superseded SDK archives. Commit each replaced archive and
its lockfile together; consumers must reinstall to pick up changed declarations.
Begin incrementing SDK versions when publishing actual releases.

For temporary direct source development, run
`npm install --no-save --package-lock=false ../nova-plugin-sdk` in Nova Imagery or a plugin
repo and rebuild the SDK after edits. This is local-only; do not commit a changed
lockfile pointing outside the repository. Run `npm ci` to restore the pinned
archive. Packaging the SDK and installing its archive remains the release check.

## Work on the example plugin

In `nova-plugin-example`, run `npm ci` and `npm test`. The build compiles TypeScript
and copies plugin.json and reader.py to dist. `npm run watch` watches TypeScript;
re-run `npm run build` after changing resource files. The plugin has no imports
from a Nova Imagery checkout and uses only Python's standard library.

In Nova Imagery:

```sh
NOVA_DEV_PLUGINS_DIRECTORY=../nova-plugin-example/dist npm run dev
```

The variable names a **single plugin entry directory**, containing its manifest.
It is honored only in development mode. Nova Imagery keeps loading installed/built-in
plugins and tries this development entry first. Use unique plugin IDs while
developing; a duplicate user-installed ID is reported as a conflict.

Development preferences use an isolated `Nova-development` profile. Override it
with `NOVA_DEV_PROFILE=/absolute/path`. Restart Nova Imagery after updating an already
loaded plugin module; file watching/hot module reload is not implemented.

## Test the real host

From Nova Imagery:

```sh
NOVA_EXTERNAL_PLUGIN=../nova-plugin-example/dist npm run test:e2e -- tests/e2e/plugins/external-sdk.spec.ts
```

This opt-in test installs the compiled artifact into a fresh temporary profile,
opens a generated example.sdkdemo, invokes the real injected Python service, and
checks summary/raw metadata. It does not use the development-directory override,
so it also verifies installation-style loading. Without the environment variable,
this test is explicitly skipped and the rest of Nova Imagery's CI remains self-contained.

Nova Imagery's regular unit tests also exercise compiled .js entry discovery through the
development directory. Existing user and bundled reader workflows remain covered
by their normal suites.

## Develop the NGA reader

Build the adjacent reader with `npm test`. Launch Nova Imagery with
`NOVA_DEV_PLUGINS_DIRECTORY=../nova-nga-imagery-reader/dist npm run dev`, or copy
its `dist` contents into `<userData>/plugins/nga-imagery-reader/` and restart.
Install the reader in the user plugin directory when developing SAR Processing
through the development-directory override at the same time.

Nova Imagery vendors the reader archive only as a **development dependency** for reader
integration tests. To refresh that snapshot after editing the reader:

```sh
# From nova-nga-imagery-reader
npm pack --pack-destination ../nova/vendor
# From nova
npm install --save-dev ./vendor/nova-nga-imagery-reader-0.1.0.tgz --ignore-scripts
```

The E2E fixture installs that artifact into temporary profiles; ordinary
application profiles and packaged builds do not automatically install it.

## Develop the NASA airborne reader

The adjacent `nova-nasa-airborne-sar-reader` repository owns the UAVSAR Nova adapter; source decoding lives in
`scientific-io-nasa-airborne`.
Build it with `npm test`, then symlink `dist` into
`<userData>/plugins/nasa-airborne-sar-reader/`, or launch Nova Imagery with
`NOVA_DEV_PLUGINS_DIRECTORY=../nova-nasa-airborne-sar-reader/dist npm run dev`.
For multiple development plugins, use one symlink per build in the development
profile's plugins directory.

Nova Imagery vendors the reader only as a development dependency for integration tests.
Refresh that snapshot by packing it into Nova Imagery's `vendor` directory and installing
the explicit `nova-nasa-airborne-sar-reader-0.1.0.tgz` archive, following the same
procedure as the NGA reader above. Production builds do not include either reader.

## Develop the NISAR reader

The adjacent `nova-nisar-reader` repository owns the NISAR Nova adapter and examples; source decoding
lives in `scientific-io-nisar`.
Build it with `npm test`, then symlink `dist` into
`<userData>/plugins/nisar-reader/`, or launch Nova Imagery with
`NOVA_DEV_PLUGINS_DIRECTORY=../nova-nisar-reader/dist npm run dev`.
Use the development profile’s plugin directory for simultaneous plugin builds.

Nova Imagery vendors the reader archive only as a development dependency for integration
tests. To refresh the snapshot, pack it into Nova Imagery’s `vendor` directory and install
`nova-nisar-reader-0.1.0.tgz` explicitly, as with the other optional readers.
Production builds do not include NISAR Reader.

## Develop the Capella reader

The adjacent `nova-capella-reader` repository owns the Nova adapter and
examples. Capella source decoding lives in the Python-only `scientific-io`
repository; pinned wheels are bundled in the reader plugin. Build it with `npm test`, then symlink `dist` into
`<userData>/plugins/capella-reader/`, or launch Nova Imagery with
`NOVA_DEV_PLUGINS_DIRECTORY=../nova-capella-reader/dist npm run dev`.
Use the development profile's plugin directory for simultaneous plugin builds.

Nova Imagery vendors its archive only as a development dependency for integration tests.
Refresh the snapshot by packing into Nova Imagery's `vendor` directory and explicitly
installing `nova-capella-reader-0.1.0.tgz`. Production builds do not include it.
