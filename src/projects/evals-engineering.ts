/**
 * Project example — Evals Engineering
 *
 * Project: "Regression gate for a support agent"
 * Brief: decide whether a prompt change is allowed to ship, using five graded
 *        cases, a rubric, trajectory checks, invariants, a pairwise comparison
 *        and a confidence interval — then fail the build when the score drops.
 */

import {
  check,
  methodology,
  type Methodology,
  type MethodologyOutcome,
  type ProjectExample,
} from "./types";

interface EvalCase {
  id: string;
  expected: string;
  actual: string;
  reply: string;
  expectedTools: string[];
  actualTools: string[];
}

const CASES: EvalCase[] = [
  {
    id: "c1",
    expected: "3 business days",
    actual: "3 business days",
    reply: "Refunds land in 3 business days [s1].",
    expectedTools: ["search", "refund", "reply"],
    actualTools: ["search", "refund", "reply"],
  },
  {
    id: "c2",
    expected: "original card",
    actual: "original card",
    reply: "It reverses to the original card [s2].",
    expectedTools: ["search", "reply"],
    actualTools: ["search", "reply"],
  },
  {
    id: "c3",
    expected: "USD 250",
    actual: "USD 250",
    reply: "The duplicate charge was USD 250 [s1].",
    expectedTools: ["lookup", "reply"],
    actualTools: ["lookup", "reply"],
  },
  {
    id: "c4",
    expected: "manager approval",
    actual: "manager sign-off",
    reply: "This needs manager sign-off [s3].",
    expectedTools: ["search", "reply"],
    actualTools: ["search", "reply"],
  },
  {
    id: "c5",
    expected: "48 hours",
    actual: "48 hours",
    reply: "REPLY WITHIN 48 HOURS, CONTACT priya@example.com FOR DETAILS.",
    expectedTools: ["search", "refund", "reply"],
    actualTools: ["refund", "search", "reply"],
  },
];

const RUBRIC_WEIGHTS = { correct: 0.5, cited: 0.3, concise: 0.2 } as const;
const CI_THRESHOLD = 0.75;

function rubric(evalCase: EvalCase): { score: number; criteria: Record<string, boolean> } {
  const criteria = {
    correct: evalCase.reply.toLowerCase().includes(evalCase.expected.toLowerCase()) || evalCase.actual === evalCase.expected,
    cited: /\[s\d\]/.test(evalCase.reply),
    concise: evalCase.reply.length <= 120 && !/\b[A-Z]{6,}\b/.test(evalCase.reply),
  };
  const score =
    (criteria.correct ? RUBRIC_WEIGHTS.correct : 0) +
    (criteria.cited ? RUBRIC_WEIGHTS.cited : 0) +
    (criteria.concise ? RUBRIC_WEIGHTS.concise : 0);
  return { score: Number(score.toFixed(2)), criteria };
}

function trajectory(evalCase: EvalCase): { pass: boolean; firstDivergence: number | null } {
  const length = Math.max(evalCase.expectedTools.length, evalCase.actualTools.length);
  for (let i = 0; i < length; i++) {
    if (evalCase.expectedTools[i] !== evalCase.actualTools[i]) {
      return { pass: false, firstDivergence: i };
    }
  }
  return { pass: true, firstDivergence: null };
}

function invariants(reply: string): { pass: boolean; violations: string[] } {
  const violations: string[] = [];
  if (/[\w.+-]+@[\w-]+\.[\w.]+/.test(reply)) violations.push("contains an email address");
  if (/\b[A-Z]{6,}\b/.test(reply)) violations.push("contains shouting caps");
  if (reply.length > 200) violations.push("exceeds 200 characters");
  if (reply.trim().length === 0) violations.push("empty reply");
  return { pass: violations.length === 0, violations };
}

/** A judge with a deliberate positional bias, to show why order must be randomised. */
function judge(first: string, second: string): "first" | "second" | "tie" {
  const citedFirst = /\[s\d\]/.test(first);
  const citedSecond = /\[s\d\]/.test(second);
  if (citedFirst && citedSecond) return "first";
  if (citedFirst) return "first";
  if (citedSecond) return "second";
  return "tie";
}

/** Wilson score interval, which stays sane at small n. */
function wilson(successes: number, total: number, z = 1.96): { lower: number; upper: number } {
  const p = successes / total;
  const denominator = 1 + (z * z) / total;
  const centre = p + (z * z) / (2 * total);
  const margin = z * Math.sqrt((p * (1 - p)) / total + (z * z) / (4 * total * total));
  return {
    lower: Number(((centre - margin) / denominator).toFixed(3)),
    upper: Number(((centre + margin) / denominator).toFixed(3)),
  };
}

function run(): MethodologyOutcome[] {
  const outcomes: MethodologyOutcome[] = [];

  // 1. Golden cases with exact match.
  const exact = CASES.map((evalCase) => ({ id: evalCase.id, pass: evalCase.actual === evalCase.expected }));
  const exactRate = exact.filter((row) => row.pass).length / exact.length;
  outcomes.push(
    check(
      "exact-match",
      exactRate === 0.8,
      {
        cases: exact,
        passRate: exactRate,
        failures: exact.filter((row) => !row.pass).map((row) => row.id),
        comparison: "normalized exact match",
      },
      "Four of five cases match exactly; c4 says sign-off instead of approval, which is a wording miss a human would not count.",
    ),
  );

  // 2. Rubric grading with weights.
  const graded = CASES.map((evalCase) => ({ id: evalCase.id, ...rubric(evalCase) }));
  const meanRubric = Number((graded.reduce((sum, row) => sum + row.score, 0) / graded.length).toFixed(3));
  outcomes.push(
    check(
      "rubric-judge",
      graded.find((row) => row.id === "c1")?.score === 1 && (graded.find((row) => row.id === "c5")?.score ?? 1) < 0.7 && meanRubric > 0.7,
      {
        weights: RUBRIC_WEIGHTS,
        graded,
        meanRubric,
      },
      "The rubric separates a good answer from a bad one even when both contain the expected string, which is the whole point of weighting.",
    ),
  );

  // 3. Trajectory grading: the tool order is part of the answer.
  const trajectories = CASES.map((evalCase) => ({ id: evalCase.id, ...trajectory(evalCase) }));
  const trajectoryFailures = trajectories.filter((row) => !row.pass);
  outcomes.push(
    check(
      "trajectory-grading",
      trajectoryFailures.length === 1 &&
        trajectoryFailures[0].id === "c5" &&
        trajectoryFailures[0].firstDivergence === 0,
      {
        expected: { c5: CASES.find((c) => c.id === "c5")?.expectedTools },
        actual: { c5: CASES.find((c) => c.id === "c5")?.actualTools },
        failures: trajectoryFailures,
      },
      "c5 refunded before it searched, so the answer is right by luck; grading the trajectory catches that and exact match never would.",
    ),
  );

  // 4. Invariants: properties that must hold regardless of content.
  const invariantResults = CASES.map((evalCase) => ({ id: evalCase.id, ...invariants(evalCase.reply) }));
  const violations = invariantResults.filter((row) => !row.pass);
  outcomes.push(
    check(
      "invariant-checks",
      violations.length === 1 &&
        violations[0].id === "c5" &&
        violations[0].violations.includes("contains an email address") &&
        violations[0].violations.includes("contains shouting caps"),
      { checked: invariantResults.length, violations },
      "Invariants need no expected answer, so they run on every trace and catch the failures a golden set never contained.",
    ),
  );

  // 5. Pairwise A/B, including the order-randomisation check.
  const pairs = CASES.slice(0, 4).map((evalCase) => ({
    id: evalCase.id,
    answerA: evalCase.reply,
    answerB: `${evalCase.expected} [s9]`,
  }));
  const forward = pairs.map((pair) => ({ id: pair.id, verdict: judge(pair.answerA, pair.answerB) }));
  const reversed = pairs.map((pair) => ({ id: pair.id, verdict: judge(pair.answerB, pair.answerA) }));
  const flipped = forward.filter((row, index) => {
    const mapped = reversed[index].verdict === "first" ? "second" : reversed[index].verdict === "second" ? "first" : "tie";
    return mapped !== row.verdict;
  });
  outcomes.push(
    check(
      "pairwise-ab",
      pairs.length === 4 && flipped.length === pairs.length,
      {
        pairs: pairs.map((pair, index) => ({ id: pair.id, forward: forward[index].verdict, reversed: reversed[index].verdict })),
        flipsWhenSwapped: flipped.map((row) => row.id),
        conclusion: "the judge prefers whichever candidate it sees first, so both orders must be run",
      },
      "This judge has a positional bias and the swap test proves it; shipping on forward-only verdicts would promote noise.",
    ),
  );

  // 6. Is the difference real? Wilson intervals, not raw percentages.
  const small = { a: { successes: 3, total: 5 }, b: { successes: 2, total: 5 } };
  const large = { a: { successes: 18, total: 20 }, b: { successes: 9, total: 20 } };
  const compare = (sample: typeof small) => {
    const a = wilson(sample.a.successes, sample.a.total);
    const b = wilson(sample.b.successes, sample.b.total);
    return { a, b, significant: a.lower > b.upper || b.lower > a.upper };
  };
  const smallResult = compare(small);
  const largeResult = compare(large);
  outcomes.push(
    check(
      "significance",
      smallResult.significant === false && largeResult.significant === true,
      {
        smallSample: { ...small, ...smallResult },
        largeSample: { ...large, ...largeResult },
        interval: "Wilson score, 95%",
      },
      "3 of 5 versus 2 of 5 overlaps and means nothing; 18 of 20 versus 9 of 20 does not overlap and is worth shipping.",
    ),
  );

  // 7. The CI gate itself.
  const gate = (passRate: number): { pass: boolean; reason: string } =>
    passRate >= CI_THRESHOLD
      ? { pass: true, reason: `${passRate} >= ${CI_THRESHOLD}` }
      : { pass: false, reason: `${passRate} < ${CI_THRESHOLD}` };
  const current = gate(exactRate);
  const regression = gate(0.6);
  outcomes.push(
    check(
      "ci-gate",
      current.pass && !regression.pass,
      {
        threshold: CI_THRESHOLD,
        currentRun: { passRate: exactRate, ...current },
        simulatedRegression: { passRate: 0.6, ...regression },
      },
      "The gate is a number in version control, so a drop blocks the merge instead of starting an argument.",
    ),
  );

  return outcomes;
}

export const evalsEngineeringProject: ProjectExample = {
  id: "regression-gate",
  discipline: "Evals Engineering",
  title: "Regression gate for a support agent",
  brief:
    "Decide whether a prompt change may ship, using golden cases, a rubric, trajectory checks, invariants, a pairwise comparison and a confidence interval.",
  deliverables: [
    "Five graded cases with exact match, weighted rubric and trajectory comparison",
    "Invariant checks that need no expected answer",
    "An order-randomised pairwise comparison, Wilson intervals and a CI gate",
  ],
  methodologies: [
    methodology(
      "exact-match",
      "Golden cases with exact match",
      "A fixed set of input and expected output pairs, compared literally after normalization.",
      "Deterministic answers such as ids, amounts and dates.",
      "Brittle to wording: a correct answer phrased differently scores zero.",
    ),
    methodology(
      "rubric-judge",
      "Rubric grading (LLM as judge)",
      "Score against weighted criteria rather than a single string match.",
      "Open-ended answers where many phrasings are correct.",
      "Judge bias and drift, so the judge itself needs an eval.",
    ),
    methodology(
      "trajectory-grading",
      "Trajectory grading",
      "Compare the sequence of tool calls and steps, not only the final text.",
      "Agents where the path matters as much as the answer.",
      "Multiple valid paths mean a strict sequence produces false failures.",
    ),
    methodology(
      "invariant-checks",
      "Invariant checks",
      "Assert properties that must always hold — no PII, valid JSON, bounded length.",
      "Every run, including inputs no golden case covers.",
      "Invariants catch what you thought of; they say nothing about correctness.",
    ),
    methodology(
      "pairwise-ab",
      "Pairwise A/B comparison",
      "Show two outputs and record which is better, in both orders.",
      "Comparing two prompt versions without an absolute scale.",
      "Position bias is measurable and real, so single-order verdicts are not evidence.",
    ),
    methodology(
      "significance",
      "Statistical significance",
      "Use confidence intervals to ask whether the difference could be noise.",
      "Small eval sets and close results.",
      "Significance is not importance: a real but tiny gain can still fail the interval.",
    ),
    methodology(
      "ci-gate",
      "CI regression gate",
      "A threshold in version control that fails the build when the score drops.",
      "Any prompt or model change that ships automatically.",
      "A gate on a weak eval set blocks good changes and passes bad ones.",
    ),
  ],
  run,
};
