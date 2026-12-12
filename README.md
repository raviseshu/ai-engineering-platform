# AI Engineering Platform

A project covering all **16 AI engineering disciplines** defined in the engineering types sheet.

## Disciplines covered

| # | Discipline | Core Unit of Work | Primary Question It Solves |
|---|---|---|---|
| 1 | Prompt Engineering | Single instruction string | How should this step be phrased? |
| 2 | Context Engineering | Active token window per turn | What information should the model see right now? |
| 3 | Structured Output | Grammar & type constraints | How do we guarantee parseable, valid outputs? |
| 4 | RAG / Retrieval | External document & data index | Which external facts belong in this turn? |
| 5 | Memory Engineering | Cross-turn & cross-session store | What state should persist and when does it expire? |
| 6 | Knowledge Graph | Entity-relation graph | How do structured entities relate across sources? |
| 7 | Harness Engineering | Tools, sandbox, MCP, constraints | What can the model do, and how safely? |
| 8 | Loop / Orchestration | State machine & control flow | When does the system act, retry, escalate, or stop? |
| 9 | Tool & Protocol | APIs, MCP servers, tool registries | How are capabilities exposed without bloating context? |
| 10 | Multi-Agent Systems | Agent roles & handoff topology | How do multiple specialized agents collaborate? |
| 11 | Evals Engineering | Test suites, graders, trajectories | How do we measure if a change improved reliability? |
| 12 | LLMOps & Observability | Traces, spans, token telemetry | Where in the chain did latency, cost, or error spike? |
| 13 | Guardrails & Security | Policies, classifiers, permissions | How do we block prompt injection and unsafe actions? |
| 14 | Routing & Cascades | Model-selection policies | Which model size gives the best quality-per-dollar here? |
| 15 | Voice & Multimodal | Real-time A/V streams & turn state | How do we handle live speech, vision, and interruptions? |
| 16 | AI UX / GenUI | Interactive human-agent surfaces | How does the user inspect, steer, and verify work? |

Each discipline is a self-contained TypeScript module under `src/disciplines/` that
implements its core unit of work and answers its primary question through a
`demo()` method. The orchestrator in `src/orchestrator/platform.ts` ties them all
together and runs every discipline's demo.

## Project examples — all 16 disciplines, every methodology

`src/projects/` holds one worked project per discipline. Each project is a brief a
team would actually be handed, the methodologies a practitioner chooses between,
and a `run()` that executes every one of them against fixed fixtures and reports
real evidence. The runner fails when a declared methodology produces no evidence,
so "every methodology is covered" is checked rather than claimed.

| # | Discipline | Project example | Methodologies exercised |
|---|---|---|---|
| 1 | Prompt Engineering | Support reply drafter | Zero-shot · Few-shot · Chain-of-thought · Role + output contract · Versioned A/B |
| 2 | Context Engineering | On-call assistant turn assembler | Token budget · Priority ordering · Compression · Deduplication · Just-in-time retrieval · Checkpoint/reset |
| 3 | Structured Output | Invoice extractor | Schema validation · Constrained decoding · Tool-call envelope · Repair loop · Coercion · Discriminated unions |
| 4 | RAG / Retrieval | Policy Q&A over the handbook | BM25 · Dense embeddings · Hybrid RRF · Metadata filtering · Reranking · Chunking · Query rewriting |
| 5 | Memory Engineering | Long-running support assistant | Sliding window · Rolling summary · Episodic recall · Semantic profile · TTL and decay · Write policy |
| 6 | Knowledge Graph | Vendor risk graph | Triple extraction · Ontology constraints · Entity resolution · Traversal · Graph + vector hybrid · Community summary |
| 7 | Harness Engineering | Sandboxed code-fix agent | Allowlist · Least privilege · Approval gate · Call and token budgets · Sandbox with dry run · Audit log and kill switch |
| 8 | Loop / Orchestration | Nightly data-repair pipeline | Sequential pipeline · Retry with backoff · Plan-execute-verify · Checkpoint resume · Escalation stop · Quorum fan-out |
| 9 | Tool & Protocol | MCP server for a ticketing system | JSON-Schema descriptors · Tools/resources/prompts · Lazy discovery · Idempotency keys · Pagination and truncation · Typed errors |
| 10 | Multi-Agent Systems | Research, draft, review | Supervisor routing · Sequential handoff · Critic loop · Blackboard · Parallel merge · Termination rule |
| 11 | Evals Engineering | Regression gate for a support agent | Exact match · Rubric judge · Trajectory grading · Invariants · Pairwise A/B · Significance · CI gate |
| 12 | LLMOps & Observability | Production tracing and cost control | Span tracing · Cost attribution · Latency percentiles · Tail sampling · Anomaly detection · Version replay |
| 13 | Guardrails & Security | Untrusted-content assistant | Injection classifier · Spotlighting · PII redaction · Tool gate · Canary token · Egress allowlist |
| 14 | Routing & Cascades | Cost-optimised support bot | Complexity routing · Confidence cascade · Cost/quality table · Failover · A/B split · Semantic cache |
| 15 | Voice & Multimodal | Hands-free field inspection | VAD turn taking · Streaming transcript · Barge-in · Vision grounding · Duplex mode · Confidence fallback |
| 16 | AI UX / GenUI | Agent workspace | Streaming render · Tool inspector · Approval card · Generative UI · Steerable interrupt · Undo/replay |

97 methodologies across the 16 projects. Every one is executed by
`npm run demo:projects`, and the run exits non-zero if a project fails, a
methodology produces no evidence, or a discipline is missing.

## Requirements

- Node.js >= 20
- TypeScript

## Install

```bash
npm install
```

## Run the demo

```bash
# Typecheck
npm run typecheck

# Build
npm run build

# Run demo
npm start
# or via ts-node
npm run demo

# Project examples: every methodology of every discipline
npm run demo:projects

# Same run, with the evidence each methodology produced
npm run demo:projects -- --verbose
```

## Visual Architecture

Open `web/index.html` in any browser to explore the interactive architecture graph,
discipline details, curated links, and roadmap. No build step required.
Serve locally with `node serve.mjs` → http://localhost:8080.

## Complete Knowledge & Roadmap

See `docs/knowledge-base.md` for the dependency graph, phased roadmap, and how
each discipline is reasoned about (why → architecture → trade-off → failure mode → metric).
The same knowledge is attached to every demo result at runtime (`src/knowledge/discipline-knowledge.ts`)
and printed by `npm start`.

## Architecture

- `src/types.ts` — shared types (discipline specs, LLM responses, trace spans, demo results)
- `src/llm/mock-provider.ts` — deterministic offline LLM provider (no API keys required)
- `src/disciplines/*.ts` — one module per discipline, each with a `demo()` method
- `src/knowledge/discipline-knowledge.ts` — complete knowledge per discipline: rationale, architecture, trade-offs, failure modes, metrics, dependencies, maturity ladder
- `src/orchestrator/platform.ts` — `AIEngineeringPlatform` runs all 16 demos and attaches knowledge + reasoning to each result
- `src/demo/index.ts` — runnable entry point printing each discipline's Q & A
- `src/projects/*.ts` — one worked project per discipline, each running every methodology of that discipline
- `src/projects/registry.ts` — runs a project and checks that every declared methodology produced evidence
- `src/demo/projects.ts` — runs all 16 project examples and fails on a gap or a failed methodology

## Design notes

- The platform is fully offline/simulated: the mock LLM provider produces deterministic responses, so no external API keys are needed.
- Every discipline can be swapped for a real provider (OpenAI, Anthropic, Azure, etc.) by implementing the same interfaces.
- Structured Output uses [Zod](https://github.com/colinhacks/zod) for grammar/type constraints.

## Source

Discipline list sourced from the engineering types sheet (columns: Discipline, Core Unit of Work, Primary Question It Solves).
