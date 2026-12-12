# Complete Knowledge Base — 16 AI Engineering Disciplines

> Full machine-readable knowledge lives in `src/knowledge/discipline-knowledge.ts`
> (rationale, architecture, trade-offs, failure modes, metrics, dependencies,
> maturity ladder per discipline) and is attached to every demo result.

## How to read this

Each discipline: **why** (rationale) → **how** (architecture) → **trade-off** →
**failure mode** → **proof** (metrics). Dependencies show build order.

| # | Discipline | Phase | Depends on | Enables |
|---|---|---|---|---|
| 1 | Prompt Engineering | 1 Foundation | — | Context, Structured Output, Evals |
| 2 | Context Engineering | 1 Foundation | Prompt, RAG, Memory | Loop, Multi-Agent, AI UX |
| 3 | Structured Output | 1 Foundation | Prompt | Tools, Loop, Evals |
| 4 | RAG / Retrieval | 2 Knowledge | Context | Context, Knowledge Graph |
| 5 | Memory Engineering | 2 Knowledge | — | Context |
| 6 | Knowledge Graph | 2 Knowledge | RAG, Structured Output | RAG, Multi-Agent |
| 7 | Harness Engineering | 3 Control | Tools, Guardrails | Loop, Multi-Agent |
| 8 | Loop / Orchestration | 3 Control | Structured Output, Harness | Multi-Agent |
| 9 | Tool & Protocol | 3 Control | Structured Output | Harness, Multi-Agent |
| 10 | Multi-Agent Systems | 3 Control | Loop, Tools, Harness | Evals |
| 11 | Evals Engineering | 4 Quality & Ops | Structured Output | LLMOps |
| 12 | LLMOps & Observability | 4 Quality & Ops | Evals | Routing |
| 13 | Guardrails & Security | 4 Quality & Ops | — | Harness |
| 14 | Routing & Cascades | 4 Quality & Ops | LLMOps | — |
| 15 | Voice & Multimodal | 5 Experience | Context | AI UX |
| 16 | AI UX / GenUI | 5 Experience | Structured Output, Guardrails | — |

## Roadmap

1. **Foundation** — versioned prompts, budgeted context, Zod-validated outputs.
2. **Knowledge** — hybrid RAG + reranking, gated memory with TTL, ontology-constrained graphs.
3. **Control** — MCP tools behind a harness, checkpointed loops, supervised multi-agent handoffs.
4. **Quality & Ops** — grader suites gating CI, span tracing with cost attribution, guardrails, confidence cascades.
5. **Experience** — VAD turn-taking with barge-in, generative UI with approval cards and undo.

## Worked projects

`src/projects/` runs every methodology of every discipline (`npm run demo:projects`);
the runner fails on any missing evidence, so coverage is checked, not claimed.
