/**
 * Runnable demo: every discipline's project example, every methodology.
 *
 *   npm run demo:projects            # status per methodology
 *   npm run demo:projects -- --verbose   # plus the evidence each one produced
 *
 * Exits non-zero if a project fails, if a declared methodology produced no
 * evidence, or if any of the 16 disciplines is missing from the suite.
 */

import { PROJECT_EXAMPLES } from "../projects";
import { runProjectExamples, summarizeCoverage } from "../projects/registry";
import type { DisciplineName } from "../types";

const EXPECTED_DISCIPLINES: DisciplineName[] = [
  "Prompt Engineering",
  "Context Engineering",
  "Structured Output",
  "RAG / Retrieval",
  "Memory Engineering",
  "Knowledge Graph",
  "Harness Engineering",
  "Loop / Orchestration",
  "Tool & Protocol",
  "Multi-Agent Systems",
  "Evals Engineering",
  "LLMOps & Observability",
  "Guardrails & Security",
  "Routing & Cascades",
  "Voice & Multimodal",
  "AI UX / GenUI",
];

async function main(): Promise<void> {
  const verbose = process.argv.includes("--verbose") || process.argv.includes("-v");
  const results = await runProjectExamples(PROJECT_EXAMPLES);
  const coverage = summarizeCoverage(results);

  console.log("================================================================");
  console.log(" PROJECT EXAMPLES — 16 DISCIPLINES, EVERY METHODOLOGY");
  console.log("================================================================");

  results.forEach((result, index) => {
    const project = PROJECT_EXAMPLES[index];
    const status = result.ok ? "PASS" : "FAIL";
    console.log(`\n${index + 1}. [${status}] ${result.discipline} — ${result.title}`);
    console.log(`   Brief: ${project.brief}`);
    console.log(`   Deliverables: ${project.deliverables.length}`);

    for (const methodology of project.methodologies) {
      const outcome = result.outcomes.find((entry) => entry.methodologyId === methodology.id);
      const mark = outcome?.ok ? "PASS" : "FAIL";
      console.log(`     [${mark}] ${methodology.id.padEnd(22)} ${methodology.name}`);
      if (verbose && outcome) {
        console.log(`            evidence: ${JSON.stringify(outcome.evidence)}`);
      }
    }

    if (result.missing.length > 0) console.log(`   Missing evidence for: ${result.missing.join(", ")}`);
    if (result.unknown.length > 0) console.log(`   Undeclared outcomes: ${result.unknown.join(", ")}`);
  });

  const covered = new Set(results.map((result) => result.discipline));
  const missingDisciplines = EXPECTED_DISCIPLINES.filter((discipline) => !covered.has(discipline));

  console.log("\n================================================================");
  console.log(` Projects:        ${coverage.projects}`);
  console.log(` Disciplines:     ${coverage.disciplines}/16`);
  console.log(` Methodologies:   ${coverage.methodologies}`);
  console.log(` Outcomes:        ${coverage.outcomes} (${coverage.passed} passed, ${coverage.failed} failed)`);
  console.log(` Projects OK:     ${coverage.projectsOk}/${coverage.projects}`);
  if (missingDisciplines.length > 0) {
    console.log(` Missing:         ${missingDisciplines.join(", ")}`);
  }
  console.log("================================================================");

  const allOk = results.every((result) => result.ok) && missingDisciplines.length === 0;
  console.log(allOk ? " RESULT: ALL 16 PROJECTS AND ALL METHODOLOGIES PASS" : " RESULT: INCOMPLETE OR FAILING");
  process.exit(allOk ? 0 : 1);
}

main().catch((error) => {
  console.error("Project examples demo failed:", error);
  process.exit(1);
});
