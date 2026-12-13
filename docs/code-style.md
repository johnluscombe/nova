# Code documentation and readability

Use JSDoc for named TypeScript/Vue functions, class methods, and public interface
methods. Use Python docstrings for scientific processing functions and reusable
test fixture helpers. Test names already describe individual test cases; small
inline callbacks need comments only when they carry a non-obvious contract.

Python functions and methods must annotate every parameter (except implicit
`self`/`cls`) and their return value, including `-> None` for side effects. Use
NumPy array types, reader protocols, and named settings/results from
`scientific/backend/contracts.py` where appropriate. Keep dynamic third-party
metadata at explicit adapter boundaries rather than spreading `Any` through
application logic. Put annotation-only imports under `TYPE_CHECKING` and use
deferred annotations so optional decoders remain lazy.

Use Google-style `Args:` sections to explain each parameter's meaning, units,
coordinate convention, ownership, and special values. Add `Returns:` and
`Raises:` when the result or failure behavior needs explanation. Validate
untrusted values before relying on annotations; typing does not replace runtime
validation.

Prefer cohesive functions of roughly 20–40 implementation lines when practical.
Separate validation, source reads, numerical conversion, and result formatting.
Use named state objects when several stages share context. A declarative metadata
record or a clear numerical loop can be longer; avoid arbitrary splitting into
helpers that merely hide a line or require excessive parameters.

Keep Python code, requirements, and interpreter support under the plugin's
`backend/` directory, and frontend panels under `components/`. Keep `plugin.json`
and the TypeScript plugin entry point at the root. Organize Python button
workflows under `backend/ribbon/<group>/<button>.py`, following
the application's ribbon names. Keep workflow classes with their button module.
Keep format adapters in `backend/readers/` and shared contracts, enums, source/session
helpers, and encoding infrastructure outside the ribbon hierarchy. Package
initializers should avoid eager workflow imports.

Use a single blank line between logical stages inside functions: validation,
source access, setup, processing, and result construction. Separate independent
checks and completed loops from the next stage, while keeping related assignments
and each guard with its condition. Leave a blank line after the docstring and
keep explanatory comments attached to the code they introduce.

Use composition for stateful processing: `ReaderSession` owns source handles,
`SourceContext` borrows a reader and its interpretation for one request, and
analysis/mapping objects hold their own fixed settings. Prefer
`with reader_session(path) as reader:` in worker operations so validation and
analysis failures release the source. Reader constructors and factories still
clean up partially initialized resources before transferring ownership.
Keep geometry and numerical transformations as functions, and keep dictionaries
at the JSON protocol boundary rather than exposing internal dataclasses there.

Prefix Python implementation methods with a single underscore when callers
should use the class's public operations instead. Keep reader protocol methods
and intended caller-facing methods public. Use the same single-underscore
convention for subclass helpers; avoid double-underscore name mangling.

Within Python classes, put constructors and lifecycle special methods first,
then public methods, then underscore-prefixed implementation helpers. Preserve
a logical order within each group so callers can find the public API quickly.

Keep inline conditionals to short, single-line choices. Use full conditional
blocks or named intermediate values when a choice needs multiple lines. Name compound conditions and
intermediate results so their intent is clear, and use explicit `if`/`elif`/`else`
branches for nested choices. Preserve lazy evaluation: do not compute an unused
branch that could read unavailable metadata, allocate a large array, or divide
by an invalid reference value.

Name domain strings and numeric policies as constants:
reader identifiers, scaling labels, protocol arguments, validation messages,
format extensions, required filenames, namespaces, and encoding policies. Reuse
is not required: a single-use string benefits from a constant when its name
documents a format rule, contract, or policy. Give constants names that describe
their role. Keep ordinary descriptive text and obvious record keys local when
extracting them would make the code harder to follow. Python and TypeScript worker argument
values must stay aligned, and plugin overrides must include their constants files.

Keep constants used by one module near the top of that module, after imports.
Use the owning plugin's `constants.py` or `constants.ts` for values shared by
multiple modules. Account for consumers reached through re-exports when deciding
ownership; tests alone do not make a module's implementation constants shared.

Name numeric limits, tolerances, buffer sizes, physical parameters, and format
codes by purpose. Include units in names when helpful, such as `_BYTES`, `_MS`,
or `_METERS`. Equal values with different meanings should have separate names.
Keep ordinary indices, zero/one arithmetic, and self-explanatory mathematical
operations local rather than replacing every numeric literal mechanically.

Use string-valued enums for closed sets of domain choices, such as scaling modes,
processing windows, contrast, interpolation, and reader identifiers. Convert
untrusted choices during validation and use enum members in processing code.
Keep these domain types in the owning plugin's `enums.py`, independent of
`constants.py`; constants may import enums for lookup tables and defaults.
Preserve plain-string formatting and JSON values at worker and decoder boundaries;
reader identifiers must also compare correctly with third-party reader strings.

Run `python scripts/check-python-contracts.py` to check runtime annotations and
parameter documentation without importing the scientific dependencies. CI runs
this check alongside the reader tests.

Document types and interfaces with JSDoc describing their purpose and ownership.
Add property comments for units, coordinate conventions, sentinel values such as
zero/null, optional capabilities, and persistence or asynchronous lifecycle rules.
Avoid repeating field names or information already obvious from the type.
Separate interface and object-type members with a blank line, keeping each
member's JSDoc directly above that member.

Start with a concise description of what the method does. Add details that help a
caller use it correctly:

- State coordinate conventions and units, including source versus preview pixels,
  zero-based indices, pixel edges versus centers, and physical distances.
- Explain return values such as null, cancellation, detached state, or partial
  results. TypeScript types already describe the shape of parameters and results.
- Document side effects such as file creation, replacing active state, mutation,
  listener registration, and cleanup obligations.
- Describe important failure conditions and limits. Use `@param`, `@returns`, and
  `@throws` when these clarify a public or numerical API.
- Keep implementation rationale near the code it explains, especially asynchronous
  ordering, sampling limits, source-data preservation, and stale-response guards.

Use a blank line between functions and methods, between imports and declarations,
and between logical phases within a method. Separate guard clauses, processing
loops, and returned results. Group related TypeScript variable declarations
without blank lines inside each group. Separate unrelated groups with a blank
line, and keep declarations together before helper functions when initialization
order permits. Add a blank line after imports and between declarations and
functions. Put a blank line between Vue template/script/style sections and CSS rules.
Keep individual CSS properties together. Split long Python conditions, argument lists, and dictionaries across
lines while preserving their evaluation order.

For example:

```ts
/**
 * Convert a zero-based source pixel center to its physical axis coordinate.
 *
 * @param index - Position in the original source grid, not the preview canvas.
 */
function coordinate(origin: number, spacing: number, index: number): number {
    return origin + spacing * index;
}
```

TypeScript, Vue, and styles use the repository's Oxfmt configuration. Run
`npm run lint` to format and apply lint fixes, or `npm run lint:check` to verify
without changes. Oxfmt preserves the blank lines used for logical grouping.

Python files use Ruff formatting with its default 88-character line width. Ruff
is an optional development tool, separate from the scientific plugin's runtime
requirements:

```sh
ruff format src-electron
ruff format --check src-electron
```

After documentation or whitespace changes, run `npm run typecheck`, `npm test`,
and the affected Python tests. Changes spanning the renderer or Electron bridges
should also be checked with `npm run test:e2e`.

## Vue component boundaries

Components are grouped by responsibility under `src/components`:

- `application/`: the ribbon and application settings dialog.
- `workspace/`: workspace coordination, widget windows, and product navigation.
- `image/`: image rendering, axes, and crop/polygon interactions.
- `panels/`: metadata and statistics panels and their content.
- `charts/`: graph rendering.

Keep presentation and local interaction state separate from document and window
coordination:

| Owner                                        | Responsibility                                                         |
| -------------------------------------------- | ---------------------------------------------------------------------- |
| `IndexPage`                                  | Workspace lifecycle, import progress, persistence, and desktop errors  |
| `WorkspaceRibbon`                            | Ribbon layout, contextual tabs, and action intents                     |
| `ImageWorkspace`                             | Window state, selections, and the public workspace controller          |
| `ImageWidget`                                | Window frame, controls, resize handles, and slots for content          |
| `ImageMetadataPanel`, `ImageStatisticsPanel` | Panel rendering and close/selection events                             |
| `ImageSliceView`                             | Image fitting, source coordinate mapping, slices, and pixel inspection |
| `ImageCropOverlay`, `ImageRegionOverlay`     | Local selection drafts and pointer/keyboard interactions               |

The workspace delegates statistics and stale-response protection to `useImageStatistics`, processing
operations to `useImageProcessing`, and canvas geometry to `useWidgetGestures`.
Children emit intents instead of owning workspace persistence or mutating window
state. Selection overlays receive the viewport's source-coordinate mapper so
image fitting remains consistent across interactions.

`ImageWindow` describes transient runtime state shared by renderers and
composables. `SavedImageWindow` is the narrower persistence contract; new UI state
should be saved only when intentionally added to that contract.

## Enforced AGENTS.md contracts

`AGENTS.md` is the authoritative repository guidance. `npm run lint:check` now
runs Oxlint JSDoc checks and `npm run check:contracts` in addition to formatting.
The latter checks public function/interface summaries, parameter documentation,
Electron IPC registrations, Vue setup syntax/order, and declaration spacing.

Keep imports and type declarations first, then props/emits/models, reactive
state, computed and dependent derived bindings, watchers, methods, and lifecycle
hooks. Watch callbacks can refer to hoisted function declarations. Move a
computed-dependent composable together with the computed state it consumes;
avoid eagerly reading a computed value before it exists. Blank lines should
separate methods and unrelated declarations without separating a JSDoc comment
from its declaration. Related one-line variables, computed values, watchers and
lifecycle hooks may form compact groups. The checker permits these groups;
relatedness remains a human readability decision. Multiline declarations and
functions retain their separators.

The Python contract checker covers all owned runtime, script, test and example
functions. Runtime and script parameters also require docstrings. Strict Pyright
checking covers the request-schema modules via `scripts/check-python-types.py`.
Numerical library metadata remains dynamic at explicit adapter boundaries.

External Python messages use Pydantic v2 models before dispatch or allocation.
Keep wire-shape validation in schemas and numerical/source-dependent validation
in service modules. Add tests for strict scalar types, finite numbers, unknown
fields and geometry limits when adding a request.

## Import order and compact groups

Keep imports contiguous, with a blank line after the final import. Order them as
built-ins, external libraries, in-house libraries such as `@nova/plugin-sdk` or
`scientific_io_*`, then modules within this repository. Oxfmt enforces TypeScript
and Vue import ordering; Ruff enforces Python import ordering. Runtime side-effect
imports retain their execution ordering. Imports separated by an executable setup
statement, such as a Python path injection, remain separate blocks.

Compact groups contain related one-line declarations, not unrelated setup state.
For example, a coordinate pair or matching mount/unmount subscriptions can stay
together. Leave blank lines between responsibilities and around multiline
computed properties, watchers, and methods. The exceptions in AGENTS.md take
precedence over its general instruction not to omit declaration separators.

## Numeric constants

Name policy limits, allocation caps, delays, numerical tolerances, and plotting
geometry where their purpose is not clear at the use site. Keep a constant in
its owning file when it has a single consumer. Put shared policies in focused
modules under `src/constants/`, with units in names such as `_PX` or `_MS`.
Different policies may have the same numeric value; they still need different
names. Keep tests' independently specified expected values, ordinary indices,
array/channel positions and straightforward mathematical identities readable.
Existing Python workflow constants remain owned by the scientific backend.

Shared application policies now include view navigation, widget geometry,
percentiles, polygon limits, preview/color interpretation and metadata attachment
limits. Chart bounds and image-editing formulas retain local constants, because
their dimensions and coefficients belong to those implementations. Numeric
validation messages interpolate the same shared limits as their controls.
