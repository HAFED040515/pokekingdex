# PokeKingDex · Comprehensive Project Documentation

> **Document type:** Project / Product / Technical Specification  
> **Baseline:** v1.5.7  
> **Repository:** `HAFED040515/pokekingdex`  
> **Last reviewed:** 2026-08-25  
> **Status:** Living document

## 1. Project Overview

### 1.1 Background

PokeKingDex is a Pokémon reference and Elite Four / Gym Leader strategy application. It combines a Pokédex, battle-preparation strategies, a local knowledge base, a knowledge graph, utility guides, and offline-capable delivery in one front end.

### 1.2 Problem

Players need a single place to answer three classes of questions: **what is this Pokémon**, **how should I prepare for this trainer**, and **what does the broader Pokémon knowledge base say**. The project also needs to work with limited connectivity and preserve user data locally.

### 1.3 Motivation

The project reduces fragmented lookup, turns trainer strategies into structured data, and makes a large Pokémon knowledge base searchable and visualizable.

### 1.4 Vision

Provide a maintainable, offline-first Pokémon reference system whose structured data, strategies, search, graph, and desktop/web delivery can evolve independently.

### 1.5 Goals

- Provide fast Pokémon lookup and collection tracking.
- Provide trainer strategy data for five regions.
- Provide local full-text retrieval and optional LLM-assisted answers.
- Provide graph-based exploration of Pokémon knowledge.
- Support both Electron desktop and PWA web delivery.
- Keep core reference data available offline.

### 1.6 Scope

**In scope:** Pokédex, evolution data, trainer strategy data, utilities/guides, knowledge base, knowledge graph, local persistence, IPC, PWA caching, Electron packaging, online trainer-data update, documentation rendering.

**Non-goals:** The project is not a general-purpose Pokémon game engine, battle simulator, or authoritative replacement for external game servers.

### 1.7 Target Users

- End users seeking Pokémon information.
- Players preparing for Elite Four / Gym Leader encounters.
- Data maintainers updating Pokémon and trainer datasets.
- Developers extending UI, knowledge retrieval, or graph rendering.

### 1.8 Use Cases

1. Search a Pokémon by name, type, region, or location.
2. Mark and export collection progress.
3. Browse a region and trainer, then inspect team and strategy branches.
4. Search the knowledge base and open source documents.
5. Ask a knowledge-base question and receive retrieved references.
6. Explore graph relationships.
7. Update trainer strategy data using an invitation code in desktop mode.
8. Use the core application offline as a PWA.

### 1.9 Success Criteria

- Core lookup works without a network connection.
- Data updates are reproducible from source data.
- Major interfaces have explicit contracts.
- Search results expose traceable source references.
- Releases document behavior and compatibility changes.

---

## 2. Requirements

### 2.1 Functional Requirements

- **FR-001:** Render the initial Pokédex and full Pokédex.
- **FR-002:** Support Pokémon search, filtering, capture state, reset, and export.
- **FR-003:** Render five regions and 25 trainer records.
- **FR-004:** Render trainer teams, Pokémon details, and progressive strategy trees.
- **FR-005:** Support desktop-only online trainer-data update with cached fallback.
- **FR-006:** Provide local BM25 full-text retrieval.
- **FR-007:** Provide knowledge-base QA with references when a DeepSeek key is configured.
- **FR-008:** Provide knowledge graph retrieval, rendering, filtering, and governance.
- **FR-009:** Provide PWA offline caching.
- **FR-010:** Expose project documentation inside the application where supported.

### 2.2 Non-Functional Requirements

- **Performance:** avoid blocking the first screen with large indexes.
- **Availability:** core reference data remains usable offline.
- **Security:** renderer has no direct Node.js integration.
- **Maintainability:** generated datasets have identifiable source and rebuild paths.
- **Reproducibility:** data pipelines should be rebuildable from their source files.
- **Portability:** the same front end can operate as Electron or PWA.

### 2.3 Constraints

- The UI is intentionally built with native HTML/CSS/JavaScript rather than a front-end framework.
- `app.js` is a large single renderer module.
- Browser/PWA mode cannot use Electron main-process capabilities.
- Large knowledge-base assets are kept outside the Electron ASAR package.

### 2.4 Assumptions

- Source datasets are the source of truth for generated files.
- User runtime data is distinct from repository data.
- External online services can fail and therefore require graceful fallback.

### 2.5 Dependencies

Primary dependencies include Electron, electron-builder, Node.js runtime facilities, Service Worker APIs, and the optional DeepSeek service. Knowledge-base and trainer-data generation also depends on project scripts and source datasets.

### 2.6 Acceptance Criteria

A feature is accepted when its expected behavior is implemented, the relevant data path is documented, the applicable build/runtime path works, and regression checks cover the affected behavior.

---

## 3. Architecture

### 3.1 System Overview

```text
                    PokeKingDex
                         |
          +--------------+--------------+
          |                             |
     Electron Desktop                 PWA
          |                             |
    +-----+------+                 Browser
    | Main       |                    |
    | Process    |                 Service Worker
    +-----+------+                    |
          |                             |
       preload                       app.js
          |
       app.js / UI
          |
   +------+------+------------------+
   |             |                  |
 Pokédex      Kings             Knowledge Base
                                 |
                         BM25 / Graph / QA
```

### 3.2 Components and Modules

- **Renderer:** `index.html`, `styles.css`, `app.js`.
- **Electron main:** `electron-main.js`.
- **Bridge:** `preload.js`.
- **Knowledge base:** `kb.js` plus `kb/` assets.
- **Offline:** `sw.js` and `manifest.json`.
- **Pokédex data:** `pokemon-data.js`, `all-pokemon-data.js`, `evolution-data.js`.
- **Trainer data:** `king-data.js`, `king-npcs.json`, generated from `python/PokeKING/pokeking_kings.json` through the build script.
- **Tools:** `tools-data.js` and guide-fetching utilities.

### 3.3 Interfaces

The Electron renderer communicates through the `contextBridge` namespaces `dexAPI`, `kingAPI`, `kbAPI`, and `docAPI`. Representative IPC contracts include `dex:read-data`, `dex:write-data`, `king:update`, `kb:qa`, `kb:search`, `kb:graph`, and `app:read-doc`.

### 3.4 Data Flow

```text
Source data
   -> generation / sync scripts
   -> static datasets / indexes
   -> runtime load
   -> renderer state
   -> UI

User input
   -> renderer
   -> preload contract
   -> main-process handler
   -> persistence / retrieval / network
   -> renderer response
```

### 3.5 Control Flow

The renderer bootstraps the application, detects available APIs, loads local data, initializes the selected view, and attaches event handlers. Desktop-only operations are routed to the main process; PWA mode uses graceful feature detection.

### 3.6 State Management

State is distributed between in-memory renderer state, `localStorage` overrides, and user-data-directory files such as `pokemon-data.json`, `king-cache.json`, and graph overrides. Generated repository datasets remain separate from mutable user state.

### 3.7 Security Boundary

Electron uses `contextIsolation: true` and `nodeIntegration: false`. Sensitive operations are exposed through a narrow preload bridge instead of granting the renderer direct Node.js access. API keys are stored outside the repository.

### 3.8 Scalability

The main scalability pressure is knowledge-base size and graph rendering. Large indexes are processed in the main process, warmed after initial UI display, and graph edges are spatially bucketed for viewport culling.

### 3.9 Failure Tolerance

- Missing online trainer update -> use cached or built-in trainer data.
- Missing DeepSeek key -> answer from local retrieved move/ability information where possible.
- Missing image -> use fallback image or placeholder.
- PWA without Electron APIs -> disable or degrade desktop-only capabilities.

---

## 4. Design Decisions

### 4.1 Design Principles

1. Offline-first for core reference data.
2. Explicit process boundaries.
3. Data-driven rendering.
4. Generated data should be rebuilt from source rather than manually patched.
5. User overrides must not mutate repository source data.
6. Retrieval results should remain traceable to documents.

### 4.2 Design Decisions and Rationale

**Native HTML/CSS/JS:** reduces front-end build complexity and supports direct PWA deployment.

**Electron main-process ownership of large KB work:** prevents large indexes and external API calls from blocking the renderer.

**Preload bridge:** preserves a security boundary between UI code and Node.js capabilities.

**Local BM25:** gives useful search without requiring an LLM or network connection.

**Optional DeepSeek generation:** adds natural-language QA without making the LLM a hard dependency for basic retrieval.

**Generated `king-data.js`:** keeps the structured runtime dataset reproducible from `pokeking_kings.json`.

### 4.3 Trade-offs

- Single-file renderer improves deployment simplicity but increases coupling and makes future modularization desirable.
- Native implementation avoids framework overhead but places more responsibility on project-level conventions.
- Local indexes improve offline performance but increase repository/runtime asset size.
- Online updates improve freshness but require cache, fingerprint, cancellation, and failure handling.

### 4.4 Alternatives Considered

Potential future alternatives include modularizing `app.js`, introducing a typed schema layer, moving to a component framework, or replacing the local BM25 implementation with a dedicated search engine. Such changes should be evaluated against bundle size, offline support, complexity, and migration cost.

### 4.5 Invariants

- Pokémon IDs use three-digit string identifiers in the core datasets.
- Generated trainer data is derived from its source dataset.
- User data is not treated as repository source data.
- Renderer code must not require direct Node.js integration.
- Knowledge-base citations must map back to document identifiers.

---

## 5. Core Systems

### 5.1 Pokédex System

The project maintains an initial capture-oriented dataset and a broader 602-entry dataset. Evolution chains cover generations 1–5. Runtime overrides can add, modify, or remove entries without editing the built-in dataset.

### 5.2 Trainer Strategy System

Trainer data covers five regions, 25 trainers, and hundreds of structured Pokémon strategy records. Each strategy may contain team information and a progressive decision/strategy tree. Generated `king-data.js` is derived from `python/PokeKING/pokeking_kings.json` and should be regenerated rather than hand-edited.

### 5.3 Knowledge Base

The knowledge base contains thousands of documents and sections, a BM25 index, aliases, images, type-chart data, and a graph. QA follows a retrieval-first pipeline: question cleaning -> entity normalization -> BM25 retrieval -> effect-section injection -> subgraph extraction -> optional DeepSeek generation.

### 5.4 Knowledge Graph

Graph nodes represent entities such as Pokémon, moves, abilities, items, places, and berries. Edges encode relations such as type, ability, evolution, berry property, relatedness, and move relations. Graph rendering uses partitioning, force-directed layout, 3D view, viewport culling, and spatial edge buckets.

### 5.5 PWA / Offline System

Service Worker caching provides offline delivery of built-in application resources. Network-dependent features are explicitly degraded rather than assumed to exist.

---

## 6. Data Model

### 6.1 Pokémon Entity

```text
Pokemon {
  id: string
  name: string
  region: string
  location: string
  obtain: string
  types?: string[]
}
```

### 6.2 Trainer Entity

```text
Trainer {
  id: number
  name: string
  areaCode: string
  areaName: string
  teams: Team[]
  pokemon: Strategy[]
}
```

### 6.3 Graph Entity

```text
Node { id, name, type, ... }
Edge { source, target, rel }
```

### 6.4 User Runtime Data

- `pokemon-data.json`: capture progress.
- `king-cache.json`: online trainer update cache and fingerprint.
- user `graph.json`: graph governance overrides.
- `kb-config.json`: local DeepSeek configuration.

### 6.5 Data Lineage

```text
pokeking_kings.json -> build-king-data.js -> king-data.js
kb/raw/*.md -> sync-kb.js -> kb-index.json + graph.json + img_map.json
Pokédex source files -> runtime datasets
online king update -> user king-cache.json
```

Data lineage is a first-class maintenance concern: generated files should identify their source and rebuild path.

---

## 7. API / Protocol Specification

### 7.1 IPC Contract

| Channel | Purpose |
|---|---|
| `dex:read-data` | Read merged Pokédex data |
| `dex:write-data` | Persist capture data |
| `king:read-cache` | Read trainer update cache |
| `king:update` | Start trainer-data update |
| `king:cancel` | Cancel trainer update |
| `king:progress` / `king:done` | Update renderer about progress |
| `kb:qa` | Retrieve and optionally generate an answer |
| `kb:search` | Local full-text search |
| `kb:graph` | Load graph data |
| `kb:save-graph` | Persist graph governance |
| `kb:doc` | Read a knowledge-base document |
| `app:read-doc` | Read project documentation |

### 7.2 Interface Contract

Each IPC operation should define: caller, input shape, return shape, failure behavior, persistence side effects, and whether it is available in Electron only or in both Electron and PWA modes.

### 7.3 External Protocols

The project has two main external integrations: trainer-data update and optional DeepSeek generation. External URLs and credentials are runtime concerns and must not be hard-coded into committed secrets.

---

## 8. Implementation Guide

### 8.1 Directory Structure

```text
.github/                 CI / repository automation
backup/                   backup assets
docs/                     project documentation
images/                   application images
kb/                      knowledge-base data
python/PokeKING/          trainer source data
server/                   local/static server assets where applicable
scripts/ / tools/         generation and maintenance scripts
app.js                    renderer application logic
electron-main.js          Electron main process
preload.js                secure bridge
sw.js                     PWA service worker
```

### 8.2 Configuration

Development and runtime configuration must distinguish repository configuration from user secrets. `DEEPSEEK_API_KEY` or the user data `kb-config.json` may provide the DeepSeek key; credentials must not be committed.

### 8.3 Build

The project supports local development through npm scripts and Electron packaging through electron-builder. Generated knowledge-base and trainer assets must be rebuilt using the documented scripts when their source data changes.

### 8.4 Extension Points

Likely extension points include new renderer views, new trainer-data schemas, additional knowledge-base relations, new graph layouts, additional IPC handlers, and future modularization of the monolithic renderer.

---

## 9. Testing & Validation

### 9.1 Test Strategy

Testing should cover four layers:

1. **Data validation:** schema, identifiers, duplicates, missing assets, generated-output consistency.
2. **Unit behavior:** parsing, normalization, scoring, filtering, graph operations.
3. **Integration:** renderer ↔ preload ↔ main process, search/index loading, persistence.
4. **End-to-end:** launch, lookup, trainer browsing, update flow, offline mode, packaged application.

### 9.2 Test Cases

- Search by Chinese name and alias.
- Filter by type and region.
- Save and reload capture progress.
- Add/modify/remove a Pokédex override.
- Open all five trainer regions.
- Render trainer strategy branches.
- Update trainer data and verify fingerprint/cache behavior.
- Search a known knowledge-base document.
- Ask a question with and without DeepSeek configuration.
- Open a graph and verify filtering/culling.
- Run the PWA without network access.

### 9.3 Regression Tests

Every release should at minimum verify startup, Pokédex loading, trainer data loading, search, document rendering, graph initialization, local persistence, and the desktop/PWA capability split.

### 9.4 Benchmark

Performance tracking should record startup time, first meaningful render, knowledge-base index load/warm time, search latency, graph frame/render cost, memory usage, and packaged application size.

### 9.5 Verification vs Validation

- **Verification:** does the implementation conform to the documented contract?
- **Validation:** does the feature solve the intended user problem?

Both should be recorded for major changes.

---

## 10. Evidence & Traceability

### 10.1 Source of Truth

For implementation claims, the current source code is authoritative. For generated data, the documented source dataset and generation script are authoritative. For runtime behavior, executable tests and reproducible observations are authoritative.

### 10.2 Evidence Model

Major technical claims should be written as:

```text
Claim
  -> Source / code location
  -> Expected behavior
  -> Test or experiment
  -> Observed behavior
  -> Conclusion
```

### 10.3 Traceability Matrix

| Requirement | Design | Implementation | Verification |
|---|---|---|---|
| FR-001 Pokédex | Pokédex data model | `app.js` + data files | startup/search tests |
| FR-004 Trainer strategies | Trainer strategy system | `king-data.js` + renderer | five-region traversal |
| FR-006 Local search | BM25 subsystem | `kb.js` + index | known-query benchmark |
| FR-007 QA | retrieval-first QA pipeline | `kb.js` | configured/unconfigured tests |
| FR-009 Offline | PWA caching design | `sw.js` | offline launch test |

### 10.4 Reproducibility

Data changes should be reproducible from source inputs and scripts. A generated artifact without a documented source and rebuild command is considered incomplete documentation.

---

## 11. Security

### 11.1 Threat Model

Relevant risks include renderer compromise, malicious external content, leaked API credentials, unsafe external URLs, corrupted user data, and untrusted online update payloads.

### 11.2 Controls

- `contextIsolation: true`.
- `nodeIntegration: false`.
- Explicit preload API surface.
- Secrets stored outside Git.
- External links opened through controlled main-process operations.
- Cached trainer updates separated from built-in data.

### 11.3 Security Invariants

No committed secret; no direct renderer Node.js access; no implicit trust of external update content; failures should degrade without exposing credentials.

---

## 12. Deployment & Operations

### 12.1 Installation

Desktop users use the packaged Electron application. Web users use the PWA/static deployment. Development users follow `DEVELOPMENT.md` for the supported Node/npm workflow.

### 12.2 Deployment Modes

- **Electron:** packaged desktop application with main-process capabilities.
- **PWA:** static web deployment with Service Worker caching.

### 12.3 Monitoring

For production-quality releases, monitor launch failures, update failures, search latency, graph rendering cost, and unexpected data-load errors.

### 12.4 Logging

Logs should identify operation, failure stage, and recoverability without exposing secrets or unnecessary personal data.

### 12.5 Troubleshooting

Troubleshooting should first identify the runtime mode, data-directory state, generated-data freshness, network availability, and whether the failure is renderer, main process, preload, or data related.

### 12.6 Recovery

Built-in datasets provide a recovery baseline for trainer updates and reference data. User overrides and caches should be removable or replaceable without modifying repository source data.

---

## 13. Versioning, Release & Evolution

### 13.1 Versioning

The documentation baseline follows the project release baseline. Behavior-affecting changes should update the relevant specification and release notes together.

### 13.2 Changelog

`RELEASE-NOTES.md` is the release-history source. New releases should document feature changes, performance changes, data-scale changes, migration notes, and test recommendations.

### 13.3 Roadmap Candidates

- Split `app.js` into domain modules.
- Add machine-readable schemas for major datasets.
- Add automated data integrity tests.
- Add automated IPC contract tests.
- Improve graph performance instrumentation.
- Introduce formal strategy-data validation.
- Add CI checks for generated-data drift.
- Add stronger documentation-to-code traceability.

### 13.4 Deprecation

Deprecated APIs, data fields, or generated formats should have a migration period and a documented replacement. Avoid silent schema changes.

---

## 14. RFC / ADR Process

Major architectural changes should use an RFC or ADR when they affect process boundaries, data schemas, public interfaces, security boundaries, or build/deployment strategy.

### ADR Template

```text
# ADR-NNN: Decision title

Status: Proposed | Accepted | Deprecated | Superseded

Context:
Decision:
Alternatives:
Rationale:
Trade-offs:
Consequences:
Migration:
Verification:
```

### RFC Template

```text
# RFC-NNN: Proposal title

Problem:
Goals:
Non-Goals:
Requirements:
Proposed Design:
Alternatives:
Compatibility:
Performance:
Security:
Testing:
Rollout:
Rollback:
Open Questions:
```

---

## 15. Documentation Quality Standard

A document is considered complete when it answers:

- **Why** does this exist?
- **What** does it guarantee?
- **Who** uses or owns it?
- **Where** is it implemented?
- **How** does it work?
- **Why** was this design chosen?
- **What** are the trade-offs and alternatives?
- **How** is it configured and deployed?
- **How** is it tested and measured?
- **What evidence** supports important claims?
- **How can another developer reproduce the result?**
- **How does the design evolve without breaking consumers?**

The project should prefer documentation that is **specific, traceable, reproducible, and synchronized with code** over documentation that merely describes intentions.

---

## 16. Canonical Project Documentation Map

| Document | Role |
|---|---|
| `README.md` | User-facing overview and quick start |
| `docs/INDEX.md` | Documentation hub and reading paths |
| `docs/PROJECT-DOCUMENTATION.md` | Comprehensive project/product/technical specification |
| `docs/ARCHITECTURE.md` | Current system architecture and IPC/module design |
| `docs/DATA-MODEL.md` | Data structures, generated assets, and data lineage |
| `docs/DEVELOPMENT.md` | Development, build, synchronization, debugging, and release workflow |
| `docs/知识图谱引擎.md` | Knowledge graph rendering specialization |
| `RELEASE-NOTES.md` | Release history and upgrade information |

---

## 17. Maintenance Rules

1. Update architecture documentation when process boundaries, modules, IPC, or major data flows change.
2. Update data documentation when schemas, source files, generated files, or data counts change.
3. Update development documentation when build, sync, packaging, or debugging procedures change.
4. Update release notes for user-visible or operationally significant changes.
5. Add new documents to `docs/INDEX.md`.
6. Prefer linking claims to source code, generated-data sources, tests, or reproducible observations.
7. Never document a generated artifact as manually authoritative when a source-of-truth dataset exists.
