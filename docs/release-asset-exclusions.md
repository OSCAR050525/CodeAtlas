# v0.1.0 release asset exclusions

Review date: **2026-11-29**. This is a proposed source-upload policy, not deletion,
license certification, or a passing acceptance of the filtered application.
All original files remain local. See [release-public-files.json](release-public-files.json).

## Scope and decision rules

The 37 rows below correspond one for one to the final file-level matrix in
[THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md). Four OFL fonts are retained with
embedded notices and full license texts. GSAP is retained only as an embedded
application dependency under its Standard License Permitted Uses, with its header.
It is **not MIT**, not a blanket redistribution grant, and not approved for a
competing visual-animation builder. A changed packaging scope requires a new review.
The other 32 assets have no sufficiently established permission or authorship;
exclude them from the proposed upload rather than inferring rights from source MIT.

**Exclusion does not fix retained references.** Graph/Agent computation does not
require these media, but metadata, legacy pages, tests and video packaging do.
The original missing references have now been repaired or disabled for the source candidate. Current-round acceptance is recorded below; final Linux revalidation is blocked, and binary/image publication remains a separate boundary.

## The 37 reviewed assets

| Path                                                             | Use / runtime necessity                                                                   | License / source evidence                                                                                             | Candidate action                                                                                                                            |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `public/video-engine/assets/fonts/Geist-Variable.woff2`          | Legacy video CSS typography; not core Graph/Agent.                                        | SIL OFL 1.1, explicitly embedded; Embedded name table: Geist Project Authors / vercel/geist-font; version 1.800       | Retain embedded metadata and full OFL text in licenses/. Exact acquisition/subsetting history undocumented.                                 |
| `public/video-engine/assets/fonts/GeistMono-Variable.woff2`      | Legacy video CSS typography; not core Graph/Agent.                                        | SIL OFL 1.1, explicitly embedded; Embedded name table: Geist Project Authors / vercel/geist-font; version 1.700       | Retain embedded metadata and full OFL text in licenses/. Exact acquisition/subsetting history undocumented.                                 |
| `public/video-engine/assets/fonts/InstrumentSerif-Regular.woff2` | Legacy video CSS typography; not core Graph/Agent.                                        | SIL OFL 1.1; Embedded name table: Instrument/instrument-serif, version 1.000; upstream Google Fonts notice matches    | Retain embedded metadata and full OFL text in licenses/. Exact acquisition/subsetting history undocumented.                                 |
| `public/video-engine/assets/fonts/InstrumentSerif-Italic.woff2`  | Legacy video CSS typography; not core Graph/Agent.                                        | SIL OFL 1.1; Embedded name table: Instrument/instrument-serif, version 1.000; upstream Google Fonts notice matches    | Retain embedded metadata and full OFL text in licenses/. Exact acquisition/subsetting history undocumented.                                 |
| `public/video-engine/assets/vendor/gsap.min.js`                  | Legacy stage/shot animation; stage.html, stage.js and shots.js consume it.                | GSAP Standard License; not MIT/OSI; Official greensock/GSAP tag 3.14.2 dist file; identical after CRLF normalization  | Retain for embedded Permitted Uses only; preserve copyright/header and Standard License conditions.                                         |
| `public/video-engine/assets/sfx/pop.mp3`                         | Legacy video audio inputs consumed by explainer/ffmpeg.ts; not core Graph/Agent.          | Unknown; Inherited video asset; metadata contains encoder, no creator/license credit                                  | Exclude. Obtain permission or replace with documented original/licensed sound; review complete video packaging before claiming it works.    |
| `public/video-engine/assets/sfx/stamp.mp3`                       | Legacy video audio inputs consumed by explainer/ffmpeg.ts; not core Graph/Agent.          | Unknown; Inherited video asset; metadata contains encoder, no creator/license credit                                  | Exclude. Obtain permission or replace with documented original/licensed sound; review complete video packaging before claiming it works.    |
| `public/video-engine/assets/sfx/tick.mp3`                        | Legacy video audio inputs consumed by explainer/ffmpeg.ts; not core Graph/Agent.          | Unknown; Inherited video asset; metadata contains encoder, no creator/license credit                                  | Exclude. Obtain permission or replace with documented original/licensed sound; review complete video packaging before claiming it works.    |
| `public/video-engine/assets/sfx/whoosh.mp3`                      | Legacy video audio inputs consumed by explainer/ffmpeg.ts; not core Graph/Agent.          | Unknown; Inherited video asset; metadata contains encoder, no creator/license credit                                  | Exclude. Obtain permission or replace with documented original/licensed sound; review complete video packaging before claiming it works.    |
| `public/video-engine/assets/grain.png`                           | Legacy video texture consumed by engine.css; not core Graph/Agent.                        | Unknown; Inherited video texture; engine.css consumes it                                                              | Exclude; video pages/APIs/stage and server enablement disabled for v0.1.0.                                                                  |
| `public/sponsors/coderabbit-wordmark-dark.svg`                   | Legacy sponsor-creative.ts selects variants; sponsor-creative.test.ts reads files/hashes. | No asset-specific permission located; source-code MIT is not trademark clearance; Inherited third-party brand artwork | Exclude; sponsor UI/provider and advertising entry disabled. Original local hashes remain checked; release exclusion is tested.             |
| `public/sponsors/coderabbit-wordmark-white.svg`                  | Legacy sponsor-creative.ts selects variants; sponsor-creative.test.ts reads files/hashes. | No asset-specific permission located; source-code MIT is not trademark clearance; Inherited third-party brand artwork | Exclude; sponsor UI/provider and advertising entry disabled. Original local hashes remain checked; release exclusion is tested.             |
| `public/sponsors/coderabbit-wordmark.svg`                        | Legacy sponsor-creative.ts selects variants; sponsor-creative.test.ts reads files/hashes. | No asset-specific permission located; source-code MIT is not trademark clearance; Inherited third-party brand artwork | Exclude; sponsor UI/provider and advertising entry disabled. Original local hashes remain checked; release exclusion is tested.             |
| `public/sponsors/meteorops-wordmark-white.png`                   | Legacy sponsor-creative.ts selects variants; sponsor-creative.test.ts reads files/hashes. | No asset-specific permission located; source-code MIT is not trademark clearance; Inherited third-party brand artwork | Exclude; sponsor UI/provider and advertising entry disabled. Original local hashes remain checked; release exclusion is tested.             |
| `public/sponsors/meteorops-wordmark.png`                         | Legacy sponsor-creative.ts selects variants; sponsor-creative.test.ts reads files/hashes. | No asset-specific permission located; source-code MIT is not trademark clearance; Inherited third-party brand artwork | Exclude; sponsor UI/provider and advertising entry disabled. Original local hashes remain checked; release exclusion is tested.             |
| `public/sponsors/nango-wordmark-white.svg`                       | Legacy sponsor-creative.ts selects variants; sponsor-creative.test.ts reads files/hashes. | No asset-specific permission located; source-code MIT is not trademark clearance; Inherited third-party brand artwork | Exclude; sponsor UI/provider and advertising entry disabled. Original local hashes remain checked; release exclusion is tested.             |
| `public/sponsors/nango-wordmark.svg`                             | Legacy sponsor-creative.ts selects variants; sponsor-creative.test.ts reads files/hashes. | No asset-specific permission located; source-code MIT is not trademark clearance; Inherited third-party brand artwork | Exclude; sponsor UI/provider and advertising entry disabled. Original local hashes remain checked; release exclusion is tested.             |
| `public/sponsors/sent-logo-dark.svg`                             | Legacy sponsor-creative.ts selects variants; sponsor-creative.test.ts reads files/hashes. | No asset-specific permission located; source-code MIT is not trademark clearance; Inherited third-party brand artwork | Exclude; sponsor UI/provider and advertising entry disabled. Original local hashes remain checked; release exclusion is tested.             |
| `public/sponsors/sent-logo.png`                                  | Legacy sponsor-creative.ts selects variants; sponsor-creative.test.ts reads files/hashes. | No asset-specific permission located; source-code MIT is not trademark clearance; Inherited third-party brand artwork | Exclude; sponsor UI/provider and advertising entry disabled. Original local hashes remain checked; release exclusion is tested.             |
| `public/sponsors/sentry-wordmark-bold.svg`                       | Legacy sponsor-creative.ts selects variants; sponsor-creative.test.ts reads files/hashes. | No asset-specific permission located; source-code MIT is not trademark clearance; Inherited third-party brand artwork | Exclude; sponsor UI/provider and advertising entry disabled. Original local hashes remain checked; release exclusion is tested.             |
| `public/sponsors/sentry-wordmark-white-bold.svg`                 | Legacy sponsor-creative.ts selects variants; sponsor-creative.test.ts reads files/hashes. | No asset-specific permission located; source-code MIT is not trademark clearance; Inherited third-party brand artwork | Exclude; sponsor UI/provider and advertising entry disabled. Original local hashes remain checked; release exclusion is tested.             |
| `public/sponsors/sentry-wordmark-white.svg`                      | Legacy sponsor-creative.ts selects variants; sponsor-creative.test.ts reads files/hashes. | No asset-specific permission located; source-code MIT is not trademark clearance; Inherited third-party brand artwork | Exclude; sponsor UI/provider and advertising entry disabled. Original local hashes remain checked; release exclusion is tested.             |
| `public/sponsors/sentry-wordmark.svg`                            | Legacy sponsor-creative.ts selects variants; sponsor-creative.test.ts reads files/hashes. | No asset-specific permission located; source-code MIT is not trademark clearance; Inherited third-party brand artwork | Exclude; sponsor UI/provider and advertising entry disabled. Original local hashes remain checked; release exclusion is tested.             |
| `public/sponsors/temporal-wordmark-bold.svg`                     | Legacy sponsor-creative.ts selects variants; sponsor-creative.test.ts reads files/hashes. | No asset-specific permission located; source-code MIT is not trademark clearance; Inherited third-party brand artwork | Exclude; sponsor UI/provider and advertising entry disabled. Original local hashes remain checked; release exclusion is tested.             |
| `public/sponsors/temporal-wordmark-white-bold.svg`               | Legacy sponsor-creative.ts selects variants; sponsor-creative.test.ts reads files/hashes. | No asset-specific permission located; source-code MIT is not trademark clearance; Inherited third-party brand artwork | Exclude; sponsor UI/provider and advertising entry disabled. Original local hashes remain checked; release exclusion is tested.             |
| `public/sponsors/temporal-wordmark-white.svg`                    | Legacy sponsor-creative.ts selects variants; sponsor-creative.test.ts reads files/hashes. | No asset-specific permission located; source-code MIT is not trademark clearance; Inherited third-party brand artwork | Exclude; sponsor UI/provider and advertising entry disabled. Original local hashes remain checked; release exclusion is tested.             |
| `public/sponsors/temporal-wordmark.svg`                          | Legacy sponsor-creative.ts selects variants; sponsor-creative.test.ts reads files/hashes. | No asset-specific permission located; source-code MIT is not trademark clearance; Inherited third-party brand artwork | Exclude; sponsor UI/provider and advertising entry disabled. Original local hashes remain checked; release exclusion is tested.             |
| `public/sponsor-previews/browse.png`                             | Legacy advertise/sponsor-content.ts preview references; not core Graph/Agent.             | No screenshot/embedded-artwork permission established; Inherited site/sponsor screenshot                              | Exclude. Use a reviewed CodeAtlas capture or separately review removal of legacy preview references.                                        |
| `public/sponsor-previews/diagram.png`                            | Legacy advertise/sponsor-content.ts preview references; not core Graph/Agent.             | No screenshot/embedded-artwork permission established; Inherited site/sponsor screenshot                              | Exclude. Use a reviewed CodeAtlas capture or separately review removal of legacy preview references.                                        |
| `public/sponsor-previews/home.png`                               | Legacy advertise/sponsor-content.ts preview references; not core Graph/Agent.             | No screenshot/embedded-artwork permission established; Inherited site/sponsor screenshot                              | Exclude. Use a reviewed CodeAtlas capture or separately review removal of legacy preview references.                                        |
| `public/sponsor-previews/readme.png`                             | Legacy advertise/sponsor-content.ts preview references; not core Graph/Agent.             | No screenshot/embedded-artwork permission established; Inherited site/sponsor screenshot                              | Exclude. Use a reviewed CodeAtlas capture or separately review removal of legacy preview references.                                        |
| `docs/readme_img.png`                                            | Upstream README artwork; no CodeAtlas runtime requirement.                                | Underlying artwork permissions unconfirmed; Inherited upstream README screenshot                                      | Exclude. README uses a screenshot placeholder and external upstream attribution; historical local file preserved.                           |
| `docs/readme_video.jpg`                                          | Upstream README artwork; no CodeAtlas runtime requirement.                                | Underlying artwork permissions unconfirmed; Inherited upstream README screenshot                                      | Exclude. README uses a screenshot placeholder and external upstream attribution; historical local file preserved.                           |
| `public/favicon.ico`                                             | Legacy layout/MCP icon; performance-budget script statSync requires file.                 | Separate asset/trademark grant not established; Inherited upstream product branding                                   | Exclude. Supply cleared artwork and review layout/MCP/performance references; performance input now uses codeatlas-map.svg.                 |
| `public/diagram-badge.svg`                                       | Legacy diagram/video README sharing badges; not core Graph/Agent.                         | Separate asset/trademark grant not established; Inherited upstream product branding                                   | Exclude. Clear or replace badges before claiming retained sharing behavior is complete.                                                     |
| `public/video-badge.svg`                                         | Legacy diagram/video README sharing badges; not core Graph/Agent.                         | Separate asset/trademark grant not established; Inherited upstream product branding                                   | Exclude. Clear or replace badges before claiming retained sharing behavior is complete.                                                     |
| `public/codeatlas-icon.svg`                                      | CodeAtlas metadata references it; core Graph/Agent does not consume image bytes.          | Authorship not independently attested; Local project SVG; no external resource references                             | Exclude until maintainer ownership attestation or cleared replacement. Metadata now references the separate ISC-licensed codeatlas-map.svg. |

## Additional assets outside the 37-row matrix

| Path                                 | Use                                                                              | Rights / candidate action                                                                              |
| ------------------------------------ | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `plugins/gitdiagram/assets/logo.png` | Plugin manifest logo/composer icon; plugin-package.test.ts checks file existence | Unconfirmed upstream artwork permission: exclude; logo/composerIcon fields removed; MCP entry disabled |
| `src/app/opengraph-image.png`        | App Router file-based inherited social image                                     | Unconfirmed inherited artwork permission: exclude; legacy sharing metadata needs review                |
| `src/app/twitter-image.png`          | App Router file-based inherited social image                                     | Unconfirmed inherited artwork permission: exclude; no replacement invented                             |

## v0.1.0 reference closure

- `public/codeatlas-map.svg` is a new, cleared replacement using the unchanged
  Lucide Map icon paths from installed lucide-react 1.61.0, under ISC. Its full
  license is embedded, and licenses/lucide-LICENSE.txt is retained. Original
  CodeAtlas SVG/favicon/social images remain excluded and unchanged on disk.
- CodeAtlas and legacy metadata, MCP icon metadata, diagram badge output and
  the performance-budget input now use that cleared SVG. Legacy social-image
  metadata no longer requests the excluded Open Graph/Twitter artwork.
- Sponsor slots/catalog rows are disabled by SPONSORS_ENABLED=false; the legacy
  layout no longer mounts sponsor scheduling, and its footer has no ad entry.
  /advertise and /api/sponsor return 404 at the Node proxy boundary. Sponsor tests
  assert release exclusion; if original local files exist they still verify all
  pinned hashes. No hash requirement is relaxed for retained originals.
- Plugin metadata no longer contains logo/composerIcon paths. The /mcp entry is
  closed; retained registry/plugin metadata is archival, not a published CodeAtlas
  extension. Its tests verify no uncleared artwork is advertised.
- Video navigation and server enablement are disabled, including when video env
  flags are set. Proxy rejects video pages, APIs and the /video-engine stage before
  legacy media is requested. Implementations and original sounds/texture remain
  local; this is not a functional video release or media substitution.
- Docker's dependency stage now uses Node 22 with the exact Bun 1.3.14 binary and
  copies scripts/prepare.mjs before frozen install. Dependency versions and locks
  are unchanged. Docker validation is recorded below; no image is pushed.

## Materials retained

- Root GitDiagram MIT license/copyright, THIRD_PARTY_NOTICES and all five license files.
- Zustand fixed-Commit source fixtures, their MIT notice and both JSON files used by
  runtime-evidence.test.ts. Three public evaluation files remain; no whole-directory
  exclusion. Private answers, raw captures and browser-recovery investigations do not ship.
- Application source, valuable tests and their configuration/plugin metadata, bun.lock,
  patches and CI. Installed FFmpeg, node_modules, caches and built images do not ship.
  FFmpeg executable/image distribution requires a separate GPL compliance review.
- Four OFL fonts with metadata/notices; embedded GSAP with its license/header and
  restrictions above. Unknown media permission is not supplied by the root MIT license.

## Package and history boundary

The previous allowlist had 919 files. Remove 48: 35 uncleared media/image files
(32 of the reviewed 37 plus three new images), ten nonessential internal/upstream
documents and three deployment/advertising automation workflows. Add this document, the cleared SVG and its release regression test:
**874 candidate files**. No file was deleted locally; CI was not silently disabled.

This allowlist selects a future source snapshot, not historical Git blobs. Pushing
existing history still exposes excluded historical assets and author metadata.
Prefer a separately reviewed new source-only repository after blockers are resolved,
with required copyrights and upstream attribution intact. No repository/archive is
created here, and no Git staging or publication is performed.

The current source candidate must be judged using this round's Linux checks, not
older complete-snapshot results. Binary/container redistribution is not cleared by
a source-release pass.
Native Windows is experimental/unverified; macOS and WSL are untested.

## Current-round validation outcome

This is **not yet an accepted final Linux release**. Detailed commands, exit codes
and revision boundaries are in the local release-readiness report, section 12.

- Preliminary 874-file Linux source: cold frozen install, TypeScript, ESLint and
  production build passed. The original two missing-asset tests passed after the
  reference fixes. Focused tests passed 311/312; complete tests passed 2,480/2,503.
- Those 23 failures concerned the obsolete sponsor-provider expectation (1), proxy
  matcher mirroring (21) and an old badge URL expectation (1). They were corrected.
- Final corrected source: supplemental Windows TypeScript, ESLint and **471/471**
  core/assets/proxy/export tests passed. This does not establish Linux acceptance
  or supported native Windows production builds.
- Final Linux rerun could not stage: Docker returned HTTP 500/timeouts. Alternate
  Ubuntu frozen install reported `EROFS` / `ReadOnlyFileSystem` for native packages.
  Final Linux tests/build remain unverified. No skipping dependencies or tests.
- Docker dependency/prepare and Next builder stages completed; image layer export
  stalled, and the task's build client was terminated. **No successful Docker image
  build or runtime smoke test is claimed.** No existing service was restarted.

Restore the Linux/Docker environment, then rerun the final allowlisted source.
Original unapproved assets must remain excluded; passing source checks will not
approve distribution of installed FFmpeg binaries or a container image.
