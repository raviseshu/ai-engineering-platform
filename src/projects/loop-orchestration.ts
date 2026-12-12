/**
 * Project example — Loop / Orchestration
 *
 * Project: "Nightly data-repair pipeline"
 * Brief: every night, extract yesterday's rows, repair what is broken, and load
 *        the result — and be explicit about when the pipeline retries,
 *        re-plans, resumes, escalates, or gives up.
 *
 * Backoff delays are computed and recorded, not slept, so the demo stays fast.
 * The recorded delays are exactly what the scheduler would use.
 */

import {
  check,
  methodology,
  type Methodology,
  type MethodologyOutcome,
  type ProjectExample,
} from "./types";

type State = "completed" | "escalated" | "aborted";

interface StepResult {
  ok: boolean;
  output?: unknown;
  error?: string;
}

interface Step {
  id: string;
  run: (attempt: number, context: Record<string, unknown>) => StepResult;
}

interface HistoryEntry {
  step: string;
  attempt: number;
  ok: boolean;
  delayMs: number;
  error?: string;
}

interface RunResult {
  state: State;
  executed: string[];
  skipped: string[];
  history: HistoryEntry[];
  context: Record<string, unknown>;
}

const MAX_RETRIES = 2;
const BASE_DELAY_MS = 100;

function execute(steps: Step[], startAt?: string): RunResult {
  const context: Record<string, unknown> = {};
  const history: HistoryEntry[] = [];
  const executed: string[] = [];
  let skipped: string[] = [];
  let state: State = "completed";

  const startIndex = startAt ? Math.max(0, steps.findIndex((step) => step.id === startAt)) : 0;

  for (let i = startIndex; i < steps.length; i++) {
    const step = steps[i];
    executed.push(step.id);
    let result: StepResult = { ok: false, error: "not attempted" };

    for (let attempt = 1; attempt <= MAX_RETRIES + 1; attempt++) {
      result = step.run(attempt, context);
      history.push({
        step: step.id,
        attempt,
        ok: result.ok,
        delayMs: result.ok ? 0 : BASE_DELAY_MS * 2 ** (attempt - 1),
        error: result.error,
      });
      if (result.ok) break;
    }

    if (!result.ok) {
      state = "escalated";
      skipped = steps.slice(i + 1).map((next) => next.id);
      break;
    }
    context[step.id] = result.output;
  }

  return { state, executed, skipped, history, context };
}

function fanOut(workers: Array<() => StepResult>, quorum: number): {
  completed: number;
  total: number;
  quorumMet: boolean;
  merged: unknown[];
  failed: string[];
} {
  const results = workers.map((worker, index) => ({ index, ...worker() }));
  const succeeded = results.filter((result) => result.ok);
  return {
    completed: succeeded.length,
    total: results.length,
    quorumMet: succeeded.length >= quorum,
    merged: succeeded.map((result) => result.output),
    failed: results.filter((result) => !result.ok).map((result) => `worker-${result.index}`),
  };
}

function run(): MethodologyOutcome[] {
  const outcomes: MethodologyOutcome[] = [];

  // 1. Sequential pipeline: each step consumes the previous step's output.
  const pipeline: Step[] = [
    { id: "extract", run: () => ({ ok: true, output: { rows: 120 } }) },
    {
      id: "dedupe",
      run: (_attempt, context) => {
        const rows = (context.extract as { rows: number }).rows;
        return { ok: true, output: { rows: rows - 2 } };
      },
    },
    {
      id: "load",
      run: (_attempt, context) => {
        const rows = (context.dedupe as { rows: number }).rows;
        return { ok: true, output: { written: rows } };
      },
    },
  ];
  const sequential = execute(pipeline);
  outcomes.push(
    check(
      "sequential-pipeline",
      sequential.state === "completed" &&
        sequential.executed.join(">") === "extract>dedupe>load" &&
        (sequential.context.load as { written: number }).written === 118,
      {
        order: sequential.executed,
        rowsExtracted: (sequential.context.extract as { rows: number }).rows,
        rowsWritten: (sequential.context.load as { written: number }).written,
      },
      "Control flow is data: each step reads the previous step's output, so a skipped step is a visible failure rather than a silent one.",
    ),
  );

  // 2. Retry with exponential backoff.
  let transientFailures = 0;
  const flaky = execute([
    {
      id: "fetch-warehouse",
      run: () => {
        transientFailures++;
        return transientFailures < 3
          ? { ok: false, error: "connection reset" }
          : { ok: true, output: { rows: 120 } };
      },
    },
  ]);
  const delays = flaky.history.filter((entry) => !entry.ok).map((entry) => entry.delayMs);
  outcomes.push(
    check(
      "retry-backoff",
      flaky.state === "completed" && flaky.history.length === 3 && delays.join(",") === "100,200",
      {
        attempts: flaky.history.map((entry) => ({ attempt: entry.attempt, ok: entry.ok, delayMs: entry.delayMs })),
        scheduledDelaysMs: delays,
        baseDelayMs: BASE_DELAY_MS,
        maxRetries: MAX_RETRIES,
      },
      "Two transient failures are absorbed by doubling delays; the third attempt succeeds and the run never escalates.",
    ),
  );

  // 3. Plan, execute, verify — and re-plan when verification fails.
  const verify = (output: Record<string, unknown> | undefined): { ok: boolean; reason: string } => {
    if (!output) return { ok: false, reason: "no output" };
    if (typeof output.currency !== "string") return { ok: false, reason: "currency missing" };
    if (typeof output.rows !== "number") return { ok: false, reason: "rows missing" };
    return { ok: true, reason: "schema satisfied" };
  };
  const plans = [
    { id: "plan-v1", steps: ["extract", "load"], output: { rows: 120 } },
    { id: "plan-v2", steps: ["extract", "normalize", "load"], output: { rows: 120, currency: "USD" } },
  ];
  const planAttempts = plans.map((plan) => ({ plan: plan.id, steps: plan.steps, verify: verify(plan.output) }));
  const accepted = planAttempts.find((attempt) => attempt.verify.ok);
  outcomes.push(
    check(
      "plan-execute-verify",
      planAttempts.length === 2 && !planAttempts[0].verify.ok && accepted?.plan === "plan-v2",
      {
        attempts: planAttempts,
        replans: planAttempts.length - 1,
        accepted: accepted?.plan,
      },
      "Verification is a separate step with its own criteria; without it the pipeline loads rows with no currency and calls that success.",
    ),
  );

  // 4. Checkpoint and resume.
  const resumable: Step[] = [
    { id: "extract", run: () => ({ ok: true, output: { rows: 120 } }) },
    { id: "dedupe", run: () => ({ ok: true, output: { rows: 118 } }) },
    { id: "load", run: () => ({ ok: false, error: "warehouse locked" }) },
    { id: "notify", run: () => ({ ok: true, output: { sent: true } }) },
  ];
  const firstRun = execute(resumable);
  const checkpoint = firstRun.executed.filter(
    (id) => firstRun.history.some((entry) => entry.step === id && entry.ok),
  );
  const repaired: Step[] = resumable.map((step) =>
    step.id === "load" ? { id: "load", run: () => ({ ok: true, output: { written: 118 } }) } : step,
  );
  const resumed = execute(repaired, "load");
  outcomes.push(
    check(
      "checkpoint-resume",
      firstRun.state === "escalated" &&
        checkpoint.join(",") === "extract,dedupe" &&
        resumed.executed.join(",") === "load,notify" &&
        resumed.state === "completed",
      {
        firstRun: { state: firstRun.state, executed: firstRun.executed, skipped: firstRun.skipped },
        checkpoint,
        resumed: { state: resumed.state, executed: resumed.executed },
        stepsNotReRun: checkpoint,
      },
      "Resume starts at the failed step, so the expensive extract does not run twice and the run is idempotent in cost.",
    ),
  );

  // 5. Escalation and stop conditions.
  const doomed = execute([
    { id: "extract", run: () => ({ ok: true, output: { rows: 120 } }) },
    { id: "repair", run: () => ({ ok: false, error: "schema conflict" }) },
    { id: "load", run: () => ({ ok: true, output: { written: 0 } }) },
    { id: "notify", run: () => ({ ok: true, output: { sent: true } }) },
  ]);
  outcomes.push(
    check(
      "escalation-stop",
      doomed.state === "escalated" &&
        doomed.skipped.join(",") === "load,notify" &&
        doomed.history.filter((entry) => entry.step === "repair").length === MAX_RETRIES + 1,
      {
        state: doomed.state,
        attemptsOnFailingStep: doomed.history.filter((entry) => entry.step === "repair").length,
        skipped: doomed.skipped,
        escalatedTo: "on-call data engineer",
      },
      "After the retry budget is spent the loop stops instead of retrying forever, and the untouched steps are reported rather than assumed.",
    ),
  );

  // 6. Parallel fan-out with a quorum.
  const workers = (pattern: boolean[]): Array<() => StepResult> =>
    pattern.map((ok, index) => () =>
      ok ? { ok: true, output: `batch-${index}` } : { ok: false, error: `batch-${index} failed` },
    );
  const healthy = fanOut(workers([true, true, false, true, false]), 3);
  const degraded = fanOut(workers([true, false, false, true, false]), 3);
  outcomes.push(
    check(
      "parallel-quorum",
      healthy.quorumMet && healthy.completed === 3 && !degraded.quorumMet && degraded.completed === 2,
      {
        quorum: 3,
        healthy: { completed: healthy.completed, total: healthy.total, quorumMet: healthy.quorumMet, merged: healthy.merged },
        degraded: { completed: degraded.completed, total: degraded.total, quorumMet: degraded.quorumMet, failed: degraded.failed },
      },
      "Fan-out is only safe with an explicit quorum: three of five batches is a decision, not an accident of scheduling.",
    ),
  );

  return outcomes;
}

export const loopOrchestrationProject: ProjectExample = {
  id: "nightly-data-repair",
  discipline: "Loop / Orchestration",
  title: "Nightly data-repair pipeline",
  brief:
    "Every night, extract yesterday's rows, repair what is broken and load the result, with explicit retry, re-plan, resume, escalation and stop conditions.",
  deliverables: [
    "A step engine that threads context and records every attempt",
    "Exponential backoff, plan-execute-verify with one re-plan, and checkpoint resume",
    "An escalation path with a retry budget and a quorum-gated parallel fan-out",
  ],
  methodologies: [
    methodology(
      "sequential-pipeline",
      "Sequential pipeline",
      "Fixed ordered steps where each step reads the previous step's output.",
      "Well-understood, repeatable jobs such as nightly ETL.",
      "One slow or failing step blocks everything behind it.",
    ),
    methodology(
      "retry-backoff",
      "Retry with exponential backoff",
      "Retry transient failures a bounded number of times with doubling delays.",
      "Network, rate-limit and lock failures.",
      "Retrying a deterministic error just burns the budget and delays the escalation.",
    ),
    methodology(
      "plan-execute-verify",
      "Plan, execute, verify",
      "Separate planning from execution and gate the result behind explicit verification.",
      "Steps where a wrong-but-well-formed result is possible.",
      "Verification needs its own criteria, and a weak verifier is worse than none.",
    ),
    methodology(
      "checkpoint-resume",
      "Checkpoint and resume",
      "Persist the last successful step and restart from the failure point.",
      "Long or expensive pipelines that fail partway.",
      "Resume is only safe if steps are idempotent or can detect prior work.",
    ),
    methodology(
      "escalation-stop",
      "Escalation and stop conditions",
      "Define what counts as unrecoverable, stop the loop, and hand over with context.",
      "Any loop that could otherwise retry forever.",
      "Escalating too early pages a human for something a retry would have fixed.",
    ),
    methodology(
      "parallel-quorum",
      "Parallel fan-out with quorum",
      "Run independent work concurrently and proceed only when a defined quorum succeeds.",
      "Batch jobs and multi-source fetches.",
      "Quorum logic hides partial failure unless the missing work is reported.",
    ),
  ],
  run,
};
