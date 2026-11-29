# CodeAtlas

**Explore a codebase through an interactive architecture map and source-backed AI conversations.**

CodeAtlas is a developer workspace built on [GitDiagram](https://github.com/ahmedkhaleel2004/gitdiagram). It combines a React Flow code map with a read-only Agent that can inspect the graph, search a bounded set of repository files, and return source excerpts with line references.

This is a **v0.1.0 local development preview candidate**. Final Linux revalidation and Docker image export are currently incomplete; this is not a fully accepted release. The product UI is independent of GitDiagram, while parts of the original server, storage integrations, and legacy routes remain in the repository. It is not a hardened public hosting service. For the source-package boundary and current acceptance results, see [release asset exclusions](docs/release-asset-exclusions.md).

## Features

- **GitHub architecture maps:** submit a public repository, follow generation over SSE, and display the validated Graph in React Flow.
- **Grouped exploration:** Module containers, typed architecture entities, an Unassigned area, search, selection, one-hop relationship exploration, Fit View, and Reset Positions.
- **Explorer and Inspector:** inspect original node descriptions, paths, relationship labels, and available evidence paths.
- **Read-only codebase Agent:** inspect the current Graph, read repository files, perform bounded text searches, and locate symbol-name matches.
- **Source evidence:** evidence cards contain source excerpts, line ranges, and, for real repository reads, Commit and Blob identifiers and GitHub links.
- **Demo / Real separation:** explore a labelled fixture Graph without generation; switch to Real mode for public GitHub repositories. Demo source fixtures are fictional. Sending an Agent question, including in Demo mode, still uses a configured model provider.
- **Model provider configuration:** DeepSeek, OpenAI, OpenRouter, and Meta use the existing model calling layer. Provider credentials stay on the server unless an inherited GitDiagram feature explicitly accepts a visitor's OpenAI key.

Architecture relationships are model-generated context, **not a statically verified import or call graph**. A valid source citation also does not guarantee that an AI conclusion is correct.

## Screenshots

CodeAtlas screenshots will be added after a reviewed capture of the current workspace. Upstream GitDiagram screenshots are not presented as CodeAtlas screenshots.

<!-- Add a reviewed CodeAtlas Demo screenshot here. Do not include credentials, personal paths, or private repository content. -->

## Architecture

```text
Browser: Landing / Workspace
  ├── Explorer + React Flow map + Inspector
  ├── Graph generation client → POST /api/generate/stream → SSE
  └── Agent panel → POST /api/codeatlas/agent → SSE

Next.js application (UI + server routes)
  ├── GitHub metadata, tree, README and bounded source sampling
  ├── Provider → architecture explanation / structured Graph
  ├── Zod validation → deterministic Mermaid compilation
  ├── Frontend Graph projection → Module containers and entity nodes
  └── Agent runtime → six read-only tools → source evidence

Inherited integrations
  ├── R2: generated-result persistence
  └── Upstash: original cancellation sessions, rate limits and coordination
```

The CodeAtlas generation client uses `request_abort`, without Redis cancellation-session registration or the separate cancel endpoint. Original GitDiagram clients keep their session-based cancellation path. Aborting a connection is not durable task cancellation and does not guarantee that a provider immediately stops billing.

### Core directories

| Path                          | Responsibility                                                                                                                   |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `src/app/`                    | App Router pages and API routes; `/`, `/workspace`, and `/codeatlas` compatibility redirect                                      |
| `src/components/codeatlas/`   | Workspace, map, Inspector, and Agent UI                                                                                          |
| `src/components/landing/`     | CodeAtlas Landing Page                                                                                                           |
| `src/features/codeatlas/`     | Graph projection, layout, presentation, exploration, and Agent contracts                                                         |
| `src/features/diagram/`       | Shared Graph schema, repository input parsing, and SSE client contracts                                                          |
| `src/hooks/codeatlas/`        | CodeAtlas generation hook using request-level cancellation                                                                       |
| `src/server/generate/`        | Repository context, source sampling, Graph generation, providers, usage, and pricing                                             |
| `src/server/codeatlas/agent/` | Agent runtime, repository reads, and tools                                                                                       |
| `src/server/storage/`         | Inherited R2 and Upstash adapters                                                                                                |
| `docs/`                       | Public release guidance and licensed offline evaluation fixtures; private experiment and recovery records are not release inputs |

## Tech Stack

Next.js App Router, React, TypeScript, React Flow (`@xyflow/react`), Tailwind CSS, CSS Modules, Lucide icons, Zod, the OpenAI SDK, Mermaid, and Vitest. Bun manages dependencies through the committed `bun.lock` and `patches/` files.

## Getting Started

### System support

The validated reference environment is **Linux x64 (Debian Bookworm), Node.js 22.23.5 and Bun 1.3.14**. The current filtered source candidate is validated separately from the earlier complete-source snapshot. Its installation, test and build results are recorded in the [asset/release review](docs/release-asset-exclusions.md). They do not establish support for every Linux distribution or architecture.

**Native Windows is experimental and is not a verified supported platform for v0.1.0.** With Node.js 24.22.1 and Bun 1.3.14, fresh-cache installation failed during minimatch patch-cache handling; the latest production builds exited with code 9. A previous warm-cache install or passing tests does not resolve those failures. WSL and macOS have not been separately validated.

### Prerequisites for Linux

- **Bun 1.3.14**, pinned by `packageManager`. Use the existing lockfile; do not switch package managers or upgrade dependencies to resolve installation failures.
- **Node.js 22.x**; the validated version is 22.23.5, matching the declared major in `package.json`.
- Network access to GitHub API, GitHub Raw, and your selected model provider for Real mode.

Clone your CodeAtlas repository after it has been published, then enter its root directory. No CodeAtlas remote URL has been assigned in this checkout yet.

### Install dependencies

```sh
bun install --frozen-lockfile
```

The `prepare` lifecycle runs `node scripts/prepare.mjs`. In a Git worktree it configures the local `core.hooksPath` to `.githooks`; in a source archive without Git metadata it does not configure hooks. Node must be available during installation. Do not skip lifecycle scripts, discard the lockfile, or blindly trust additional dependency scripts to manufacture an installation pass.

### Start the local preview with Node

```sh
node scripts/build-mcp-app.mjs
node node_modules/next/dist/bin/next dev --turbo --hostname 127.0.0.1 --port 3000
```

The first command builds an inherited static MCP asset bundle required by the current application packaging. It does not call a model. The second runs Next.js under Node. Check for an existing server before starting another one; Windows compatibility is subject to the limitations above.

Open `http://127.0.0.1:3000` for the Landing Page or `http://127.0.0.1:3000/workspace` for the workspace. `/codeatlas` redirects to `/workspace`.

The Demo map can be viewed without model credentials. Generating a Real map or sending an Agent question requires model configuration and may incur provider charges.

### Configure Real mode

Create a root `.env.local` containing your own server-side configuration. Never commit it. For DeepSeek:

```dotenv
AI_PROVIDER=deepseek
DEEPSEEK_API_KEY=replace_with_your_own_key
DEEPSEEK_MODEL=deepseek-flash
OPENAI_COMPLIMENTARY_GATE_ENABLED=false
```

Restart your own development server after changing environment configuration. This example does not require keys for every provider. The application defaults to OpenAI if `AI_PROVIDER` is absent; the example file also preserves that default, so explicitly select DeepSeek when using its key.

Use only a public GitHub repository in the CodeAtlas Agent. Select Real mode and generate a map, then select a real entity and ask the Agent a question. Repository content and your question may be sent to the configured model provider.

If you have previously saved an OpenAI key through an inherited GitDiagram credential UI, Graph generation can explicitly route that visitor key to OpenAI even when the server provider is DeepSeek. Remove that saved override when checking server-selected DeepSeek behavior. Agent requests use server provider credentials and omit browser credential overrides.

## Environment Variables

[`.env.example`](.env.example) already includes provider, storage, and inherited optional integrations. It is a reference, not a requirement to provision every service.

| Purpose                         | Variables                                                                                                                       | Local CodeAtlas requirement                                                                                                                                                      |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Select provider                 | `AI_PROVIDER`                                                                                                                   | Explicitly select `deepseek`, `openai`, `openrouter`, or `meta`; default is OpenAI                                                                                               |
| DeepSeek                        | `DEEPSEEK_API_KEY`, `DEEPSEEK_MODEL`                                                                                            | Required key when selected; supported model IDs in this code are `deepseek-flash` and `deepseek-v4-pro`                                                                          |
| Other providers                 | `OPENAI_API_KEY`, `OPENAI_MODEL`; `OPENROUTER_API_KEY`, `OPENROUTER_MODEL`; `META_API_KEY`, `META_MODEL`                        | Configure only the selected provider; model variables have code defaults                                                                                                         |
| GitHub authentication           | `GITHUB_PAT`, `GITHUB_PATS`, or GitHub App variables in the example                                                             | Optional for inherited Graph generation authentication/rate-limit capacity; the current public-only Agent repository reader deliberately does not use ambient GitHub credentials |
| Result persistence              | `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_PUBLIC_BUCKET`, `R2_PRIVATE_BUCKET`                            | Inherited storage; missing configuration can produce `persistence_warning` after an otherwise successful generation                                                              |
| Storage isolation / legacy auth | `CACHE_KEY_SECRET`                                                                                                              | Required by inherited private storage and encrypted credential features; not a model key                                                                                         |
| Original coordination           | `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`                                                                            | Required by original Redis-backed features; CodeAtlas request-level cancellation skips session registration. Missing Redis can still produce limiter/coordination warnings       |
| Optional legacy services        | `NEXT_PUBLIC_POSTHOG_KEY`, `POSTHOG_*`, `STRIPE_SECRET_KEY`, `RESEND_API_KEY`, `VIDEO_*`, GitHub Connect and presence variables | Not required for the core CodeAtlas local workflow; leave unneeded integrations unset                                                                                            |

Never put model keys in `NEXT_PUBLIC_*` variables. Do not copy upstream tenant identifiers into your own analytics or deployment settings.

The inherited `/api/healthz` checks R2, Redis, cache configuration, and provider availability. It can return **503** in this local preview even when the Demo page or an in-memory generated map is usable. This is an unresolved readiness-contract difference, not a reason to bypass the health check.

## Development

Commands available from the current checkout:

| Task                          | Command                                                                                                      |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Node development server       | Node commands in Getting Started                                                                             |
| Inherited development wrapper | `bun run dev` — requires Bash and starts Next with Bun                                                       |
| Production build              | `bun run build` — includes static MCP assets and uses Bun for Next; see the current Linux acceptance results |
| Production server             | `bun run start` — requires a successful production build                                                     |
| Tests                         | `node node_modules/vitest/vitest.mjs run --reporter=default`                                                 |
| TypeScript                    | `node node_modules/typescript-7/bin/tsc --noEmit --incremental false`                                        |
| ESLint                        | `bun run lint`                                                                                               |
| Formatting check              | `bun run format:check` — inherited command uses a formatter cache                                            |

The explicit Vitest reporter avoids overwriting a local JSON test report. Real storage integration tests need an isolated Redis instance. With Docker available, one possible local test-only setup is:

```sh
docker run -d --name codeatlas-test-redis -p 127.0.0.1:6379:6379 redis:7.4.12 redis-server --save "" --appendonly no
REDIS_TEST_URL=redis://127.0.0.1:6379 node node_modules/vitest/vitest.mjs run --reporter=default
```

Use a free port and a dedicated test instance with no business data. This container is a test prerequisite, not a CodeAtlas deployment. Do not configure live cloud storage just to run tests. The root README contract is independent of retained upstream sponsor utilities.

The [asset exclusion review](docs/release-asset-exclusions.md) records remaining release blockers. Uncleared original artwork is excluded, and the corresponding upstream sponsor, video and MCP entries are disabled for v0.1.0. Local archived artwork is preserved; its presence is not required by the filtered package.

## Current Limitations

- Architecture edges are AI-generated relationships. Paths and excerpts do not establish complete static call-graph correctness.
- Source sampling, searches, symbol lookup, and Agent tool rounds are bounded. Symbol lookup is heuristic, not AST resolution or full-repository indexing.
- The Agent is restricted to local same-origin requests and public repositories. Conversation state is held in one server process and is lost on restart; there is no persistent Run or checkpoint system.
- Graph and Agent APIs accept an optional full `commit_sha`, and real evidence records the read version. The workspace does **not yet automatically carry the generated Graph's Commit into the Agent request**; do not claim end-to-end pinned UI evaluation conditions.
- Without working R2 persistence, a Real map lives in browser memory and can be lost on refresh. There is no implemented local filesystem replacement or CodeAtlas Docker Compose one-command setup yet.
- Request cancellation cannot guarantee immediate provider termination. Usage and cost may be unavailable; displayed costs are project estimates, not provider bills.
- Legacy implementation remains, but upstream advertising, video pages/APIs/stage and MCP entry points return 404 in the Node application for v0.1.0. Sponsor slots and video navigation are disabled. Video environment flags do not re-enable the excluded-media feature. This preview should stay bound to loopback; it is not audited as a public multi-user service.
- Native Windows installation/build remain unsupported. The source manifest excludes inherited deployment/advertising automation while retaining CI; local workflow files remain on disk. Source-release validation does not approve redistribution of FFmpeg binaries or built images.
- The Dockerfile uses Node 22 plus the pinned Bun binary and copies the prepare helper before frozen installation. Docker build acceptance is recorded separately from source acceptance; no public image or Compose one-command deployment is offered. Built images retain legacy native/video dependencies and require a separate redistribution review.

## Roadmap

Planned work, not shipped guarantees:

- Validate the minimal release package after reviewed asset replacements and legacy-reference fixes.
- Carry a single Commit identity through Graph generation, workspace state, Agent requests, and archived evaluation inputs.
- Replace inherited cloud persistence and coordination with explicitly supported local implementations, then provide Docker Compose deployment.
- Improve evidence sufficiency, tool efficiency, and reproducible Agent evaluation.
- Explore deeper relationship analysis and map expansion after the current read-only workflow is reliable.

## License and Attribution

CodeAtlas is derived from GitDiagram by Ahmed Khaleel. The upstream MIT license and copyright notice are retained in [LICENSE](LICENSE). [Upstream documentation](https://github.com/ahmedkhaleel2004/gitdiagram#readme) describes GitDiagram; its branding, advertisements, and hosted-service claims do not describe this CodeAtlas preview. The local historical README is preserved but is not part of the proposed minimal upload.

Dependencies, bundled media tooling, fonts, logos, and copied repository test fixtures have their own licenses. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for verified notices and assets still awaiting manual clearance. Do not distribute a public release or container image while its applicable license gates remain unresolved; this repository's MIT notice is not a replacement for third-party notices.
