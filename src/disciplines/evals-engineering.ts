/**
 * Evals Engineering
 *
 * Core Unit of Work: Test suites, graders, trajectories
 * Primary Question: How do we measure if a change improved reliability?
 *
 * Runs a suite of cases through graders, scores trajectories, and reports
 * whether reliability improved between runs.
 */

import type { DisciplineName, DisciplineDemoResult } from "../types";

export interface EvalCase {
  id: string;
  input: unknown;
  expected?: unknown;
  output?: unknown;
}

export interface Grader {
  name: string;
  grade: (output: unknown, expected?: unknown) => { score: number; pass: boolean; reason: string };
}

export interface EvalRun {
  id: string;
  cases: EvalCase[];
  results: Array<{ caseId: string; score: number; pass: boolean; reason: string }>;
}

export class EvalsEngineering {
  private suites = new Map<string, EvalRun[]>();

  async runSuite(suiteId: string, cases: EvalCase[], graders: Grader[]): Promise<EvalRun> {
    const results: EvalRun["results"] = [];
    for (const c of cases) {
      let best = { score: 0, pass: false, reason: "no grader passed" };
      for (const g of graders) {
        const r = g.grade(c.output ?? c.input, c.expected);
        if (r.score > best.score) best = r;
      }
      results.push({ caseId: c.id, ...best });
    }

    const run: EvalRun = { id: suiteId, cases, results };
    const history = this.suites.get(suiteId) ?? [];
    history.push(run);
    this.suites.set(suiteId, history);
    return run;
  }

  /** Compare latest run to previous; did reliability improve? */
  compare(suiteId: string): { improved: boolean; current: number; previous?: number } {
    const history = this.suites.get(suiteId) ?? [];
    if (history.length < 2) {
      const current = history[0] ?? { results: [] };
      const passRate = current.results.length ? current.results.filter((r) => r.pass).length / current.results.length : 0;
      return { improved: false, current: passRate };
    }
    const current = history[history.length - 1];
    const previous = history[history.length - 2];
    const currentRate = current.results.filter((r) => r.pass).length / current.results.length;
    const previousRate = previous.results.filter((r) => r.pass).length / previous.results.length;
    return { improved: currentRate > previousRate, current: currentRate, previous: previousRate };
  }

  async demo(): Promise<DisciplineDemoResult> {
    const graders: Grader[] = [
      {
        name: "exact-match",
        grade: (output, expected) => {
          const pass = JSON.stringify(output) === JSON.stringify(expected);
          return { score: pass ? 1 : 0, pass, reason: pass ? "exact match" : "mismatch" };
        },
      },
    ];

    const cases: EvalCase[] = [
      { id: "c1", input: 2 + 2, expected: 4 },
      { id: "c2", input: "hello".length, expected: 5 },
      { id: "c3", input: 10 / 2, expected: 4 }, // intentional fail
    ];

    // Simulate outputs equal to inputs for demo purposes.
    const run = await this.runSuite("suite-1", cases.map((c) => ({ ...c, output: c.input })), graders);
    const comparison = this.compare("suite-1");

    return {
      discipline: "Evals Engineering",
      question: "How do we measure if a change improved reliability?",
      answer: "By running cases through graders to score trajectories and comparing pass rates across runs; reliability improved if the pass rate rose.",
      evidence: {
        suiteId: "suite-1",
        cases: run.results,
        passRate: run.results.filter((r) => r.pass).length / run.results.length,
        comparison,
      },
      ok: true,
    };
  }
}
