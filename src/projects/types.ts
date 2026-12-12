/**
 * Project example layer.
 *
 * The disciplines in `src/disciplines/` answer "what is this discipline?".
 * The projects here answer "how does a real project apply every methodology of
 * that discipline?". Each project is a small but runnable example: a brief a
 * team would actually be handed, the methodologies a practitioner would choose
 * between, and a `run()` that executes every one of them and reports evidence.
 */

import type { DisciplineName } from "../types";

/**
 * One methodology (a way of doing the work) inside a discipline.
 *
 * A discipline is not a single technique; it is a family of them. Projects pick
 * between them, so each entry carries the trade-off that drives the choice.
 */
export interface Methodology {
  id: string;
  name: string;
  /** What this methodology actually does, in one or two sentences. */
  summary: string;
  /** The situation that makes it the right choice. */
  whenToUse: string;
  /** What it costs, so the choice is a trade-off and not a slogan. */
  tradeoff: string;
}

/** The result of executing one methodology against the project's fixtures. */
export interface MethodologyOutcome {
  methodologyId: string;
  ok: boolean;
  /** Concrete artefact the methodology produced — never a restatement of the summary. */
  evidence: unknown;
  note?: string;
}

/** A worked project example for one discipline. */
export interface ProjectExample {
  id: string;
  discipline: DisciplineName;
  title: string;
  /** The brief: what the team was asked to build. */
  brief: string;
  /** What the worked example actually ships. */
  deliverables: string[];
  methodologies: Methodology[];
  /** Exercises every methodology and returns one outcome per methodology id. */
  run(): MethodologyOutcome[] | Promise<MethodologyOutcome[]>;
}

/** A project example after its methodologies have been run and cross-checked. */
export interface ProjectExampleResult {
  projectId: string;
  discipline: DisciplineName;
  title: string;
  ok: boolean;
  outcomes: MethodologyOutcome[];
  /** Declared methodologies that `run()` never produced evidence for. */
  missing: string[];
  /** Outcomes reported for methodologies the project never declared. */
  unknown: string[];
}

/** Declare a methodology. Keeps the 16 project files readable. */
export function methodology(
  id: string,
  name: string,
  summary: string,
  whenToUse: string,
  tradeoff: string,
): Methodology {
  return { id, name, summary, whenToUse, tradeoff };
}

/** Report a methodology whose outcome is a real assertion about the fixture. */

/** Report a methodology whose outcome is a real assertion about the fixture. */
export function check(
  methodologyId: string,
  condition: boolean,
  evidence: unknown,
  note?: string,
): MethodologyOutcome {
  return { methodologyId, ok: condition, evidence, note };
}

/** ~4 characters per token, matching the mock provider's own estimate. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}
