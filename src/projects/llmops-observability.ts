/**
 * Project example — LLMOps & Observability
 *
 * Project: "Production tracing and cost control"
 * Brief: for a live assistant, answer "where did latency, cost or error spike?"
 *        from traces rather than from intuition, and replay a recorded request
 *        against a new prompt version before it ships.
 */

import {
  check,
  methodology,
  type Methodology,
  type MethodologyOutcome,
  type ProjectExample,
} from "./types";

interface Span {
  id: string;
  name: string;
  parentId?: string;
  start: number;
  end: number;
  attributes?: Record<string, unknown>;
}

const TRACE: Span[] = [
  { id: "turn", name: "agent.turn", start: 0, end: 1250 },
  { id: "retrieve", name: "retrieval.search", parentId: "turn", start: 0, end: 180 },
  {
    id: "llm",
    name: "llm.complete",
    parentId: "turn",
    start: 180,
    end: 1100,
    attributes: { model: "gpt-4o", tokensIn: 900, tokensOut: 300 },
  },
  { id: "tool", name: "tool.ticket.get", parentId: "llm", start: 400, end: 560 },
  { id: "format", name: "response.format", parentId: "turn", start: 1100, end: 1250 },
];

interface CallRecord {
  feature: string;
  model: "small" | "medium";
  tokensIn: number;
  tokensOut: number;
}

const CALLS: CallRecord[] = [
  { feature: "support-bot", model: "small", tokensIn: 900, tokensOut: 300 },
  { feature: "support-bot", model: "medium", tokensIn: 1200, tokensOut: 400 },
  { feature: "summarizer", model: "small", tokensIn: 5000, tokensOut: 500 },
  { feature: "summarizer", model: "small", tokensIn: 4000, tokensOut: 400 },
];

/** USD per one million tokens. */
const PRICES: Record<CallRecord["model"], { in: number; out: number }> = {
  small: { in: 0.15, out: 0.6 },
  medium: { in: 2.5, out: 10 },
};

const LATENCIES_MS = [120, 180, 200, 240, 300, 450, 700, 900, 1200, 1800];
const LATENCY_SLO_MS = 1000;

function duration(span: Span): number {
  return span.end - span.start;
}

function childrenOf(spans: Span[], id: string): Span[] {
  return spans.filter((span) => span.parentId === id);
}

function selfTime(spans: Span[], span: Span): number {
  return duration(span) - childrenOf(spans, span.id).reduce((sum, child) => sum + duration(child), 0);
}

function depthOf(spans: Span[], id: string): number {
  let depth = 1;
  let current = spans.find((span) => span.id === id);
  while (current?.parentId) {
    depth++;
    current = spans.find((span) => span.id === current!.parentId);
  }
  return depth;
}

function nearestRank(sorted: number[], percentile: number): number {
  const rank = Math.ceil((percentile / 100) * sorted.length);
  return sorted[Math.min(sorted.length - 1, Math.max(0, rank - 1))];
}

function costOf(call: CallRecord): number {
  const price = PRICES[call.model];
  return (call.tokensIn * price.in + call.tokensOut * price.out) / 1_000_000;
}

function run(): MethodologyOutcome[] {
  const outcomes: MethodologyOutcome[] = [];

  // 1. Span tree with parent and child timings.
  const root = TRACE.find((span) => span.parentId === undefined)!;
  const orphaned = TRACE.filter(
    (span) => span.parentId !== undefined && !TRACE.some((candidate) => candidate.id === span.parentId),
  );
  const rootSelf = selfTime(TRACE, root);
  const llm = TRACE.find((span) => span.id === "llm")!;
  outcomes.push(
    check(
      "span-tracing",
      root.id === "turn" &&
        orphaned.length === 0 &&
        duration(root) === 1250 &&
        rootSelf === 0 &&
        selfTime(TRACE, llm) === 760 &&
        depthOf(TRACE, "tool") === 3,
      {
        spans: TRACE.map((span) => ({ id: span.id, durationMs: duration(span), selfMs: selfTime(TRACE, span) })),
        orphaned: orphaned.map((span) => span.id),
        deepestChain: ["agent.turn", "llm.complete", "tool.ticket.get"],
        rootSelfMs: rootSelf,
        llmSelfMs: selfTime(TRACE, llm),
      },
      "Self time is what points at the culprit: the model call holds 760ms of its own, so the retrieval is not the problem.",
    ),
  );

  // 2. Cost attribution per feature.
  const byFeature = new Map<string, { cost: number; calls: number }>();
  for (const call of CALLS) {
    const entry = byFeature.get(call.feature) ?? { cost: 0, calls: 0 };
    entry.cost += costOf(call);
    entry.calls += 1;
    byFeature.set(call.feature, entry);
  }
  const attribution = [...byFeature.entries()]
    .map(([feature, entry]) => ({ feature, calls: entry.calls, costUsd: Number(entry.cost.toFixed(6)) }))
    .sort((a, b) => b.costUsd - a.costUsd);
  const totalCost = Number(attribution.reduce((sum, row) => sum + row.costUsd, 0).toFixed(6));
  outcomes.push(
    check(
      "cost-attribution",
      attribution[0].feature === "support-bot" &&
        totalCost === Number(attribution.reduce((sum, row) => sum + row.costUsd, 0).toFixed(6)) &&
        totalCost > 0,
      {
        pricesPerMillion: PRICES,
        attribution,
        totalCostUsd: totalCost,
        topSpender: attribution[0].feature,
        note: "The medium-model call costs more than all four small-model calls together.",
      },
      "Attribution by feature is what makes the number actionable; a total alone tells you to cut spending but not where.",
    ),
  );

  // 3. Latency percentiles against an SLO.
  const sorted = [...LATENCIES_MS].sort((a, b) => a - b);
  const p50 = nearestRank(sorted, 50);
  const p95 = nearestRank(sorted, 95);
  const mean = Number((sorted.reduce((sum, value) => sum + value, 0) / sorted.length).toFixed(1));
  outcomes.push(
    check(
      "latency-percentiles",
      p50 === 300 && p95 === 1800 && p95 > LATENCY_SLO_MS && p95 > p50 * 3,
      {
        samples: sorted.length,
        p50,
        p95,
        mean,
        sloMs: LATENCY_SLO_MS,
        sloBreaches: sorted.filter((value) => value > LATENCY_SLO_MS).length,
        method: "nearest-rank",
      },
      "The mean hides the problem: p50 is 300ms and p95 is 1800ms, so one user in twenty waits six times the median.",
    ),
  );

  // 4. Tail sampling: keep every error, sample the boring successes.
  const successes = Array.from({ length: 20 }, (_, index) => `ok-${index + 1}`);
  const errors = ["err-1", "err-2"];
  const keptSuccesses = successes.filter((_id, index) => index % 10 === 0);
  const sampled = [...errors, ...keptSuccesses];
  outcomes.push(
    check(
      "tail-sampling",
      sampled.length === 4 &&
        errors.every((id) => sampled.includes(id)) &&
        keptSuccesses.length === 2,
      {
        totalSpans: successes.length + errors.length,
        kept: sampled,
        policy: "keep 100% of errors, 10% of successes",
        storageSavedPct: Number((((successes.length + errors.length - sampled.length) / (successes.length + errors.length)) * 100).toFixed(1)),
      },
      "Tail sampling keeps the traces that explain failures and discards the ones that only prove the system worked.",
    ),
  );

  // 5. Anomaly detection against a baseline.
  const baseline = { meanMs: 700, stdDevMs: 80 };
  const zScore = (value: number): number => Number(((value - baseline.meanMs) / baseline.stdDevMs).toFixed(2));
  const current = 980;
  const normal = 730;
  const threshold = 3;
  outcomes.push(
    check(
      "anomaly-detection",
      zScore(current) > threshold && zScore(normal) <= threshold,
      {
        baseline,
        observations: [
          { value: current, z: zScore(current), alert: zScore(current) > threshold },
          { value: normal, z: zScore(normal), alert: zScore(normal) > threshold },
        ],
        threshold,
      },
      "A z-score against a rolling baseline pages on the 980ms outlier and stays quiet on a 730ms blip.",
    ),
  );

  // 6. Version tagging and replay.
  const recorded = {
    requestId: "req-9",
    input: "why was I charged twice?",
    promptVersion: "v1",
    output: "Refund in 3 business days.",
  };
  const replay = {
    ...recorded,
    promptVersion: "v2",
    output: "Refund in 3 business days; case CASE-8812 attached.",
  };
  const outputChanged = replay.output !== recorded.output;
  outcomes.push(
    check(
      "version-replay",
      replay.input === recorded.input && replay.promptVersion !== recorded.promptVersion && outputChanged,
      {
        recorded: { requestId: recorded.requestId, promptVersion: recorded.promptVersion, output: recorded.output },
        replay: { promptVersion: replay.promptVersion, output: replay.output },
        sameInput: replay.input === recorded.input,
        outputChanged,
        action: "queue for human review before rollout",
      },
      "Tagging every call with its prompt version is what makes a recorded production request replayable at all.",
    ),
  );

  return outcomes;
}

export const llmopsObservabilityProject: ProjectExample = {
  id: "production-tracing",
  discipline: "LLMOps & Observability",
  title: "Production tracing and cost control",
  brief:
    "Answer where latency, cost or error spiked from traces rather than intuition, and replay a recorded request against a new prompt version.",
  deliverables: [
    "A five-span trace with parent/child timing and computed self time",
    "Cost attribution per feature, nearest-rank latency percentiles against an SLO",
    "Tail sampling, z-score anomaly detection and version-tagged replay",
  ],
  methodologies: [
    methodology(
      "span-tracing",
      "Span tracing",
      "Emit a span per step with a parent, start and end, and compute self time.",
      "Any multi-step agent or pipeline.",
      "Tracing every step is cheap until the trace volume itself becomes the bill.",
    ),
    methodology(
      "cost-attribution",
      "Cost attribution",
      "Price token usage per call and roll it up by feature, tenant or route.",
      "Products with several LLM-powered features sharing a budget.",
      "Prices change under you, so a hard-coded table silently goes stale.",
    ),
    methodology(
      "latency-percentiles",
      "Latency percentiles",
      "Report p50 and p95 against an SLO instead of an average.",
      "Anything a user waits on.",
      "Percentiles need enough samples to be meaningful on low-traffic paths.",
    ),
    methodology(
      "tail-sampling",
      "Tail sampling",
      "Keep all failures and a small deterministic share of successes.",
      "High-volume tracing where storing everything is unaffordable.",
      "Sampled traces make rare-but-real regressions harder to find.",
    ),
    methodology(
      "anomaly-detection",
      "Anomaly detection",
      "Compare a live value to a rolling baseline with a z-score or band.",
      "Cost and latency monitoring in production.",
      "A baseline that drifts with normal growth produces a permanent false alarm.",
    ),
    methodology(
      "version-replay",
      "Version tagging and replay",
      "Tag every call with the prompt and model version, then replay recorded inputs on a new version.",
      "Before promoting any prompt or model change.",
      "Replay is not production: live context, tools and traffic patterns differ.",
    ),
  ],
  run,
};
