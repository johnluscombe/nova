# CPHD support audit

Audit date: 2026-11-29. Scope: Nova's community CPHD reader, metadata,
coordinates, source analysis, and numerical export. Image formation and CPHD
writing are separate capabilities and are **not** prerequisites for reader support.

## Conclusion

Nova has tested signal reading and analysis for its advertised CPHD versions.
There are both implementation gaps and verification gaps. More tests alone do
not establish complete product interpretation. In particular, support arrays and
most PVP/metadata fields are not available through Nova, and analysis does not
interpret signal-normality or signal-support annotations.

Recommended description: **CPHD phase-history viewing and analysis, with channel
selection and documented limitations.** Do not claim complete CPHD conformance.

## Evidence and limits of this audit

Reviewed the CPHD provider, `cphd.py`, `cphd_compression.py`,
`cphd_coordinates.py`, `cphd_vector_axes.py`, shared analysis/export paths,
`tests/unit/python/cphd-reader.test.py`, `product-variations.test.py`, and
`tests/e2e/plugins/cphd-channels.spec.ts` / `product-variations.spec.ts`.
Paths for reader modules are relative to
`src-electron/electron-assets/plugins/cphd/backend/readers/`.

Inspected installed SarPy **2.1.1** (`sarpy/io/phase_history/cphd.py`) and SARkit
**1.12.0**, including SARkit's CPHD 1.1.0 XSD and consistency checker. Nova permits
`sarpy>=2.1,<3` and `sarkit>=1.12,<2`; conclusions about dependency internals must
be rechecked when the runtime is updated.

Primary references:

- [NGA CPHD Design and Implementation Description](https://nsgreg.nga.mil/doc/view?i=5388).
- [NGA CPHD schema](https://nsgreg.nga.mil/doc/view?i=5421).
- [NGA SarPy source and standards references](https://github.com/ngageoint/sarpy).
- [SarPy CPHD Data model](https://sarpy.readthedocs.io/en/latest/io/phase_history/cphd1_elements/data.html).
- [SarPy reading APIs](https://github.com/ngageoint/sarpy/blob/master/docs/examples/reading.rst).
- [NGA SARkit schemas and verification implementation](https://github.com/ngageoint/sarkit).

The NGA registry downloads timed out during this audit. This is an
**implementation/schema coverage audit**, not a completed clause-by-clause
review of the normative prose. The schema establishes structural alternatives;
it does not by itself establish all physical semantics or conformance rules.
No percentage of specification completeness is assigned.

## Status definitions

- **Tested**: focused Nova regression evidence exists for the named behavior;
  this does not certify all combinations or real producers.
- **Delegated / untested**: dependency code provides a path, but Nova has no
  focused regression establishing the variation end to end.
- **Partial**: Nova implements a subset or imposes a documented limit.
- **Unavailable**: no community application/API feature exposes the capability.

## File and signal reading

| Variation or capability                                               | Status               | Evidence / remaining work                                                                                                                                                                                                          |
| --------------------------------------------------------------------- | -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CPHD 0.3.0 single-channel reading                                     | Tested               | `test_version_specific_source_operations`; legacy float and both integer sample types also checked by `test_legacy_integer_samples_and_version_one_compressed_channels`.                                                           |
| CPHD 1.0.0, 1.0.1, 1.1.0                                              | Tested               | Header/version-specific source operations and committed examples; this is not complete validation of every version-specific XML branch.                                                                                            |
| Modern multiple channels, different vector/sample counts              | Tested               | `test_channel_selection_is_consistent_across_all_source_operations`; Electron channel changes and scenario restoration.                                                                                                            |
| Legacy 0.3 multiple channels and channel-dependent PVPs               | Delegated / untested | Existing legacy fixture is single-channel. SarPy's legacy PVP offset calculation deserves a targeted test before making this claim; see priorities below.                                                                          |
| CF8, CI4, CI2 modern signal encoding                                  | Tested               | Uncompressed scaled-value and compressed codec matrices; signed extrema checked in `product-variations.test.py`.                                                                                                                   |
| Optional per-vector AmpSF, including zero                             | Tested               | Scaled CF8/CI4/CI2 tests verify source results; zero is retained as a valid numeric value.                                                                                                                                         |
| FX and TOA domains; monostatic and bistatic collections               | Tested               | `test_domains_and_collection_types_preserve_source_interpretation`; modern versions, channels, and UI examples. Does not certify every geometry model.                                                                             |
| Explicit channel signal/PVP offsets                                   | Partial              | Multi-channel writer fixtures exercise ordinary distinct offsets. Arbitrary padding, reordered arrays, unusually large offsets, and independent producer layouts need dedicated tests.                                             |
| Optional support block and typed support-array layouts                | Delegated / untested | SarPy creates support-array mappings at open time; Nova fixtures do not exercise the full support-array matrix. These arrays can therefore affect opening even though Nova does not display them.                                  |
| Extra PVP fields, custom formats, reordered fields and record padding | Delegated / untested | SarPy constructs PVP dtypes from metadata; current fixtures use a small selected field set. Add deliberately reordered/padded and AddedPVP cases.                                                                                  |
| Legal optional XML branches and producer-added parameters             | Delegated / untested | SarPy parses its object model; Nova has no comprehensive legal-branch/extension matrix. Unknown content preservation is not established.                                                                                           |
| Schema and semantic validation on import                              | Unavailable          | Opening is not a conformance check. Nova does not run SARkit's schema/consistency checker or report a validation result.                                                                                                           |
| Corrupt/truncated headers, XML, PVP/support/signal blocks             | Partial              | Compressed-stream checks are focused and tested; equivalent comprehensive uncompressed/container malformed-input coverage is absent. Dependency parse errors are not a conformance guarantee.                                      |
| Large product behavior                                                | Partial              | Memory-mapped signals, bounded previews and slice point counts. SarPy reads whole AmpSF arrays during segment setup; exact optional vector coordinates are capped. No multi-GB benchmark establishes bounded total RAM or latency. |

## Compression

| Capability                                                            | Status      | Evidence / remaining work                                                                                                                                                                   |
| --------------------------------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Explicit GZIP, ZLIB, raw DEFLATE, BZIP2, XZ/LZMA identifiers          | Tested      | `test_lossless_compressed_channels_preserve_formats_scaling_and_source_reads` checks codecs, encodings, scaling, and channels. Version-specific compressed tests cover the modern versions. |
| Size mismatch, truncation, trailing data, unknown identifier, cleanup | Tested      | `test_compressed_stream_validation_and_temporary_cleanup`; corrupt channel isolation also tested.                                                                                           |
| Arbitrary product-defined compression                                 | Partial     | `signal_decoder` is an explicit alias allowlist. An unfamiliar identifier or vendor bitstream requires a matching decoder; generic codec support does not imply vendor interoperability.    |
| Fast random access within compressed channels                         | Unavailable | Opening a selected compressed channel expands it in full to a temporary file before memory mapping. Bounded buffers do not mean constant disk space or instant open.                        |

The Data schema identifies compression through `SignalCompressionID`; it does
not enumerate a universal codec list. Unsupported product-defined codecs must
remain explicit qualifications, rather than be represented as failed support
for a standard-mandated codec.

## Interpretation and application features

| Capability                                                                                                            | Status               | Evidence / remaining work                                                                                                                                                                                                                                                                                                   |
| --------------------------------------------------------------------------------------------------------------------- | -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Preview and complex scaling, pixel reads, slices, regions, histograms, percentiles, numerical export                  | Tested               | CPHD reader tests and product-variation tests compare decoded samples with independently constructed expected arrays. Source bytes must remain unchanged.                                                                                                                                                                   |
| SC0/SCSS sample coordinates, including vector-dependent mappings                                                      | Tested               | `test_sample_axes_follow_pvps_and_fall_back_for_varying_or_invalid_vectors` and irregular fixture; per-vector pixel/horizontal slice mappings, index fallback when a global mapping is invalid.                                                                                                                             |
| Vector time, path distance, SRP azimuth/elevation, bistatic angle                                                     | Partial              | Focused tests exist. Exact nonuniform time/path/angle tables are limited to 32,768 vectors; larger channels retain index and validated regular elapsed-time choices. These are selected derived coordinates, not a complete CPHD geometry interface.                                                                        |
| SIGNAL / Channel SignalNormal                                                                                         | Partial              | Fields may be parsed by SarPy but Nova does not surface them or use them to qualify statistics. Finite stored zeros can enter analysis. This is an interpretation/UX gap, not proof that stored samples decode incorrectly. Decide and document whether analysis includes all stored samples or only normal-signal vectors. |
| FX1/FX2, FXN1/FXN2, TOA1/TOA2, TOAE1/TOAE2 support annotations                                                        | Partial              | Viewer axes use SC0/SCSS. Analysis does not expose these intervals or offer signal/noise/extended-support selection. Do not silently label all stored samples as useful signal; masking policy requires normative review and tests.                                                                                         |
| General PVP browsing/export                                                                                           | Unavailable          | Adapter uses selected PVP fields internally but exposes no full PVP table or export API. Numerical export is a sample export.                                                                                                                                                                                               |
| IAZArray, AntGainPhase, DwellTimeArray, AddedSupportArray inspection/export                                           | Unavailable          | Underlying support-array access exists in SarPy, but the Nova adapter/API has no equivalent operation. Their use in processing is outside current community functionality.                                                                                                                                                  |
| Complete metadata tree / source XML access                                                                            | Unavailable          | `cphd_metadata` projects a small summary. CollectionID/Global/Data fields are selected; full raw XML and arbitrary source fields are not exposed.                                                                                                                                                                           |
| SceneCoordinates, Channel, Dwell, ReferenceGeometry, Antenna, TxRcv, ErrorParameters, ProductInfo, GeoInfo, MatchInfo | Partial              | These are schema branches, not implemented Nova feature groups. Some selected information feeds axes/summary; exhaustive display, interpretation, and round-trip preservation are unverified or absent.                                                                                                                     |
| Compensation sign (SGN), phase references, propagation and antenna corrections                                        | Partial              | Stored complex samples are displayed without claiming to reconstruct all physical corrections. No general processing/interpretation interface covers these quantities. Absence is not a raw-decoding failure.                                                                                                               |
| CPHD writing or metadata-preserving CPHD round trip                                                                   | Unavailable          | Numerical exports are not complete CPHD products. Reader completeness must not be confused with writer support.                                                                                                                                                                                                             |
| Image formation                                                                                                       | Outside reader scope | Community formation implementation was removed; it is not required to call Nova a CPHD viewer.                                                                                                                                                                                                                              |

## Important fixture limitation verified during this audit

Validated the embedded XML in `synthetic-v1.1.0.cphd` and `point-target.cphd`
against SARkit's CPHD 1.1.0 XSD. **Both fail schema validation.** The versioned
fixture omits required collection/global/scene metadata; the point-target fixture
also omits required global/scene content. They remain useful decoding regressions,
but are not conformance fixtures. Passing these fixtures proves neither complete
XML handling nor acceptance of a representative fully valid acquisition.

This is a concrete reason to strengthen the corpus before making broader claims.
It is not evidence that Nova rejects fully valid CPHDs.

## Prioritized follow-up

1. Add at least one schema-valid, semantically checked CPHD 1.1 product from an
   independent producer, then cover 1.0.x and legacy products. Keep synthetic
   decoding fixtures, but label conformance and interoperability evidence separately.
2. Verify legacy multi-channel PVP/AmpSF mapping. Installed SarPy 2.1.1 computes
   each legacy PVP channel start as `VB_BYTE_OFFSET + NumBytesVBP * channel_index`,
   rather than visibly accumulating preceding vector counts. This is a
   **suspected dependency defect from source inspection**, not a reproduced Nova
   failure. Test against an authoritative legacy layout before fixing or claiming support.
3. Add modern reordered/padded PVPs, AddedPVP, all support-array categories,
   deliberately separated/reordered channel blocks, optional metadata branches,
   and malformed/truncated uncompressed blocks. Separate unsupported cases from
   dependency regressions as evidence emerges.
4. Define and implement SIGNAL and signal/noise/extended-support inspection and
   analysis policies, backed by normative prose and source-value tests. Preserve
   an explicit way to inspect all stored samples.
5. Expose full source metadata and PVP/support-array inspection/export if the
   community edition promises complete product inspection. These are additional
   UI/API capabilities; not every reader must visualize every field.
6. Benchmark a multi-GB real product, multiple channels, coordinate-menu fallback,
   full AmpSF allocation, compressed temporary disk use, and cancellation behavior.
7. Add requested vendor codecs only with an identified encoding and a test corpus.

A formal completion claim still needs retrieval and review of the normative prose,
a version-by-version requirements checklist, and independent conformance evidence.
