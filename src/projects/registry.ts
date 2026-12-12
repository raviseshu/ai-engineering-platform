/**
 * Project example runner.
 *
 * Runs a project's methodologies and cross-checks the result against the
 * methodologies the project declared. A project is only `ok` when every
 * declared methodology produced evidence, no evidence was reported for an
 * undeclared methodology, and every methodology's own assertion passed. That
 * makes "all methodologies are covered" a checked claim rather than a comment.
 */

import type { ProjectExample, ProjectExampleResult } from "./types";

export async function runProjectExample(project: ProjectExample): Promise<ProjectExampleResult> {
  const outcomes = await project.run();

  const declared = project.methodologies.map((m) => m.id);
  const declaredSet = new Set(declared);
  const reported = outcomes.map((o) => o.methodologyId);
  const reportedSet = new Set(reported);

  const missing = declared.filter((id) => !reportedSet.has(id));
  const unknown = reported.filter((id) => !declaredSet.has(id));
  const failed = outcomes.filter((o) => !o.ok).map((o) => o.methodologyId);

  return {
    projectId: project.id,
    discipline: project.discipline,
    title: project.title,
    ok: missing.length === 0 && unknown.length === 0 && failed.length === 0,
    outcomes,
    missing,
    unknown,
  };
}

export async function runProjectExamples(
  projects: ProjectExample[],
): Promise<ProjectExampleResult[]> {
  const results: ProjectExampleResult[] = [];
  for (const project of projects) {
    results.push(await runProjectExample(project));
  }
  return results;
}

export interface CoverageSummary {
  projects: number;
  disciplines: number;
  methodologies: number;
  outcomes: number;
  passed: number;
  failed: number;
  projectsOk: number;
  projectsFailed: number;
}

/** Totals used by the demo entry point's final report. */
export function summarizeCoverage(results: ProjectExampleResult[]): CoverageSummary {
  let methodologies = 0;
  let outcomes = 0;
  let passed = 0;
  let failed = 0;
  let projectsOk = 0;

  for (const result of results) {
    methodologies += result.outcomes.length + result.missing.length;
    outcomes += result.outcomes.length;
    passed += result.outcomes.filter((o) => o.ok).length;
    failed += result.outcomes.filter((o) => !o.ok).length;
    if (result.ok) projectsOk++;
  }

  return {
    projects: results.length,
    disciplines: new Set(results.map((r) => r.discipline)).size,
    methodologies,
    outcomes,
    passed,
    failed,
    projectsOk,
    projectsFailed: results.length - projectsOk,
  };
}
