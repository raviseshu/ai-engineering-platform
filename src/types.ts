/**
 * Shared types used across all AI engineering discipline modules.
 */

/** The 16 disciplines defined in the engineering types sheet. */
export type DisciplineName =
  | "Prompt Engineering"
  | "Context Engineering"
  | "Structured Output"
  | "RAG / Retrieval"
  | "Memory Engineering"
  | "Knowledge Graph"
  | "Harness Engineering"
  | "Loop / Orchestration"
  | "Tool & Protocol"
  | "Multi-Agent Systems"
  | "Evals Engineering"
  | "LLMOps & Observability"
  | "Guardrails & Security"
  | "Routing & Cascades"
  | "Voice & Multimodal"
  | "AI UX / GenUI";

export interface DisciplineSpec {
  name: DisciplineName;
  /** Core Unit of Work (column B). */
  coreUnitOfWork: string;
  /** Primary Question It Solves (column C). */
  primaryQuestion: string;
}

/** Simulated LLM response. */
export interface LLMResponse {
  text: string;
  model: string;
  tokensIn: number;
  tokensOut: number;
  latencyMs: number;
  costUsd: number;
}

/** A typed tool call result. */
export interface ToolResult {
  name: string;
  ok: boolean;
  data: unknown;
  error?: string;
}

/** A trace span emitted by LLMOps & Observability. */
export interface TraceSpan {
  id: string;
  name: string;
  startTime: number;
  endTime?: number;
  latencyMs?: number;
  attributes: Record<string, unknown>;
  parentId?: string;
}

/** Complete knowledge profile for a discipline. */
export interface DisciplineKnowledge {
  discipline: DisciplineName;
  /** Why this discipline exists — the reasoning chain from problem to design. */
  rationale: string;
  /** Ordered architectural components. */
  architecture: string[];
  /** Trade-offs a practitioner must weigh. */
  tradeoffs: string[];
  /** Common failure modes and how they manifest. */
  failureModes: string[];
  /** Metrics that prove the discipline is working. */
  metrics: string[];
  /** Disciplines this one depends on. */
  dependsOn: DisciplineName[];
  /** Disciplines that depend on this one. */
  enables: DisciplineName[];
  /** Maturity ladder: beginner → advanced practices. */
  maturity: string[];
}

/** Result of running a single discipline demo. */
export interface DisciplineDemoResult {
  discipline: DisciplineName;
  question: string;
  answer: string;
  /** Step-by-step reasoning behind the answer. */
  reasoning?: string[];
  /** Full knowledge profile attached by the orchestrator. */
  knowledge?: DisciplineKnowledge;
  evidence: unknown;
  ok: boolean;
}
