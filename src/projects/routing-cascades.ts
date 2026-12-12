/**
 * Project example — Routing & Cascades
 *
 * Project: "Cost-optimised support bot"
 * Brief: send every support question to the cheapest model that can answer it,
 *        escalate only when confidence is low, survive a provider outage, and
 *        prove the saving against the always-use-the-big-model baseline.
 */

import {
  check,
  methodology,
  type Methodology,
  type MethodologyOutcome,
  type ProjectExample,
} from "./types";

interface ModelProfile {
  id: "small" | "medium" | "large";
  name: string;
  quality: number;
  /** USD per 1000 output tokens. */
  costPer1kOut: number;
  latencyMs: number;
}

const MODELS: ModelProfile[] = [
  { id: "small", name: "gpt-4o-mini", quality: 0.72, costPer1kOut: 0.0006, latencyMs: 300 },
  { id: "medium", name: "gpt-4o", quality: 0.88, costPer1kOut: 0.006, latencyMs: 700 },
  { id: "large", name: "o3", quality: 0.94, costPer1kOut: 0.03, latencyMs: 1800 },
];

const byId = (id: ModelProfile["id"]): ModelProfile => MODELS.find((model) => model.id === id)!;

const QUESTIONS = [
  "What are your support hours?",
  "Why was I charged twice and how do I compare the two charges?",
  "Design and implement a SQL reconciliation job for duplicate charges; compare the trade-offs.",
];

const CASCADE_CASES = [
  { id: "q1", smallConfidence: 0.62 },
  { id: "q2", smallConfidence: 0.91 },
  { id: "q3", smallConfidence: 0.55 },
];

const CONFIDENCE_FLOOR = 0.8;
const QUALITY_BAR = 0.85;
const OUTPUT_TOKENS = 400;

function complexityScore(query: string): number {
  const tokens = query.split(/\s+/).filter(Boolean).length;
  const signals = [
    /why|compare|trade-?offs?|design/i,
    /code|sql|regex|implement|refactor/i,
    /policy|legal|compliance/i,
  ];
  const hits = signals.filter((pattern) => pattern.test(query)).length;
  return Number(Math.min(1, tokens / 40 + hits * 0.25).toFixed(3));
}

function routeByComplexity(score: number): ModelProfile["id"] {
  if (score < 0.35) return "small";
  if (score < 0.7) return "medium";
  return "large";
}

function similarity(a: string, b: string): number {
  const tokens = (text: string): Set<string> =>
    new Set(
      text
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, "")
        .split(/\s+/)
        .filter(Boolean),
    );
  const left = tokens(a);
  const right = tokens(b);
  const shared = [...left].filter((token) => right.has(token)).length;
  const union = new Set([...left, ...right]).size;
  return Number((shared / union).toFixed(3));
}

function bucketOf(userId: string): "A" | "B" {
  let hash = 0;
  for (let i = 0; i < userId.length; i++) hash = (hash * 31 + userId.charCodeAt(i)) % 1000;
  return hash % 2 === 0 ? "A" : "B";
}

function run(): MethodologyOutcome[] {
  const outcomes: MethodologyOutcome[] = [];

  // 1. Complexity-based routing.
  const routed = QUESTIONS.map((query) => {
    const score = complexityScore(query);
    return { query, score, model: routeByComplexity(score) };
  });
  outcomes.push(
    check(
      "complexity-routing",
      routed.map((row) => row.model).join(",") === "small,medium,large",
      { routes: routed, thresholds: { small: 0.35, medium: 0.7 } },
      "The cheap model takes the hours question; only the query that asks for a design decision reaches the expensive one.",
    ),
  );

  // 2. Confidence cascade: escalate only when the small model is unsure.
  const cascade = CASCADE_CASES.map((testCase) => {
    const escalated = testCase.smallConfidence < CONFIDENCE_FLOOR;
    return {
      id: testCase.id,
      smallConfidence: testCase.smallConfidence,
      escalated,
      servedBy: escalated ? "medium" : "small",
      costUsd: ((escalated ? byId("small").costPer1kOut + byId("medium").costPer1kOut : byId("small").costPer1kOut) * OUTPUT_TOKENS) / 1000,
    };
  });
  const cascadeCost = Number(cascade.reduce((sum, row) => sum + row.costUsd, 0).toFixed(6));
  const alwaysMediumCost = Number(((byId("medium").costPer1kOut * OUTPUT_TOKENS * cascade.length) / 1000).toFixed(6));
  outcomes.push(
    check(
      "confidence-cascade",
      cascade.filter((row) => row.escalated).length === 2 && cascadeCost < alwaysMediumCost,
      {
        confidenceFloor: CONFIDENCE_FLOOR,
        cases: cascade,
        cascadeCostUsd: cascadeCost,
        alwaysMediumCostUsd: alwaysMediumCost,
        savedUsd: Number((alwaysMediumCost - cascadeCost).toFixed(6)),
      },
      "Two of three escalate, and the run still costs less than sending everything to the medium model.",
    ),
  );

  // 3. Cost-per-quality table instead of a hard-coded default.
  const cheapestMeeting = (bar: number): ModelProfile =>
    [...MODELS].filter((model) => model.quality >= bar).sort((a, b) => a.costPer1kOut - b.costPer1kOut)[0];
  const forStandard = cheapestMeeting(QUALITY_BAR);
  const forStrict = cheapestMeeting(0.9);
  outcomes.push(
    check(
      "cost-quality-table",
      forStandard.id === "medium" && forStrict.id === "large",
      {
        table: MODELS.map((model) => ({ id: model.id, quality: model.quality, costPer1kOut: model.costPer1kOut })),
        bar: QUALITY_BAR,
        chosen: forStandard.id,
        strictBar: 0.9,
        chosenForStrict: forStrict.id,
        savingVsLarge: Number((byId("large").costPer1kOut / forStandard.costPer1kOut).toFixed(1)),
      },
      "The model choice falls out of a measured table, so a price or quality change updates the answer without a code change.",
    ),
  );

  // 4. Failover to a secondary provider.
  const providers = [
    { name: "primary", fail: true },
    { name: "secondary", fail: false },
  ];
  const attempts: Array<{ provider: string; ok: boolean }> = [];
  let servedBy: string | undefined;
  for (const provider of providers) {
    const ok = !provider.fail;
    attempts.push({ provider: provider.name, ok });
    if (ok) {
      servedBy = provider.name;
      break;
    }
  }
  outcomes.push(
    check(
      "failover",
      servedBy === "secondary" && attempts.length === 2 && !attempts[0].ok,
      { attempts, servedBy, failedOver: attempts.filter((attempt) => !attempt.ok).length },
      "The user sees one answer; the trace records that the primary failed, which is the only way the outage gets noticed.",
    ),
  );

  // 5. Deterministic A/B traffic split.
  const users = Array.from({ length: 100 }, (_, index) => `user-${index}`);
  const assignment = users.map((user) => ({ user, bucket: bucketOf(user) }));
  const countA = assignment.filter((row) => row.bucket === "A").length;
  const stable = users.every((user) => bucketOf(user) === bucketOf(user));
  outcomes.push(
    check(
      "ab-traffic-split",
      countA >= 40 && countA <= 60 && stable,
      {
        users: users.length,
        bucketA: countA,
        bucketB: users.length - countA,
        stableAssignment: stable,
        method: "hash(userId) % 2",
      },
      "Hashing the user id keeps a user in the same bucket across sessions, which a random split cannot promise.",
    ),
  );

  // 6. Semantic cache before routing at all.
  const cache = [
    { query: "how do I get a refund for a duplicate charge?", answer: "Refunds land in 3 business days." },
  ];
  const CACHE_THRESHOLD = 0.9;
  const lookups = [
    "how do I get a refund for a duplicate charge",
    "what are your support hours?",
  ].map((query) => {
    const best = cache
      .map((entry) => ({ entry, score: similarity(query, entry.query) }))
      .sort((a, b) => b.score - a.score)[0];
    const hit = best.score >= CACHE_THRESHOLD;
    return { query, score: best.score, hit, answer: hit ? best.entry.answer : undefined };
  });
  outcomes.push(
    check(
      "semantic-cache",
      lookups[0].hit && !lookups[1].hit,
      {
        threshold: CACHE_THRESHOLD,
        lookups,
        modelCallsAvoided: lookups.filter((lookup) => lookup.hit).length,
        note: "A cache hit costs no tokens and no routing decision.",
      },
      "The near-duplicate question never reaches a model, so the cheapest call is the one that is not made.",
    ),
  );

  return outcomes;
}

export const routingCascadesProject: ProjectExample = {
  id: "cost-optimised-support-bot",
  discipline: "Routing & Cascades",
  title: "Cost-optimised support bot",
  brief:
    "Send each support question to the cheapest model that can answer it, escalate on low confidence, survive an outage, and prove the saving.",
  deliverables: [
    "A complexity scorer and a three-tier router with published thresholds",
    "A confidence cascade with a measured cost comparison",
    "A cost-per-quality table, provider failover, a stable A/B split and a semantic cache",
  ],
  methodologies: [
    methodology(
      "complexity-routing",
      "Complexity routing",
      "Score the request and send it to a model tier matched to that score.",
      "Mixed traffic where most requests are simple.",
      "The classifier is itself a model call, and its mistakes are invisible in the output.",
    ),
    methodology(
      "confidence-cascade",
      "Confidence cascade",
      "Try the cheap model first and escalate only when its confidence is below a floor.",
      "When a cheap first attempt is usually good enough.",
      "Confidence is often miscalibrated, so the floor needs measuring rather than guessing.",
    ),
    methodology(
      "cost-quality-table",
      "Cost-per-quality table",
      "Measure quality and price per model, then pick the cheapest one above the bar.",
      "Choosing a default model, and revisiting that choice when prices move.",
      "Quality numbers are only as good as the eval set they came from.",
    ),
    methodology(
      "failover",
      "Provider failover",
      "Fall through to a secondary provider or model when the primary fails.",
      "Any production path with an external dependency.",
      "The fallback model behaves differently, so quality changes exactly when load is highest.",
    ),
    methodology(
      "ab-traffic-split",
      "A/B traffic split",
      "Assign traffic by a stable hash of the user or session id.",
      "Rolling out a routing change without a big-bang switch.",
      "Buckets leak across cohorts, and a stable split makes some users permanently unlucky.",
    ),
    methodology(
      "semantic-cache",
      "Semantic cache",
      "Serve a cached answer when a new query is close enough to a previous one.",
      "Repetitive support and FAQ traffic.",
      "A near-miss cache serves a confidently wrong answer, which is worse than a slow one.",
    ),
  ],
  run,
};
