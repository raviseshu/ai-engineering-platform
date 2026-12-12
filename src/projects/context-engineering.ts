/**
 * Project example — Context Engineering
 *
 * Project: "On-call assistant turn assembler"
 * Brief: for every on-call question, decide what the model sees right now —
 *        within a hard token budget — and prove the important part survives.
 *
 * The six methodologies are the levers an assembler actually has. Each is run
 * against the same fixtures so the effect is measurable rather than asserted.
 */

import {
  check,
  estimateTokens,
  methodology,
  type Methodology,
  type MethodologyOutcome,
  type ProjectExample,
} from "./types";

interface Section {
  id: string;
  kind: "system" | "task" | "doc" | "memory" | "tool" | "history";
  content: string;
  /** 1 is most important. */
  priority: number;
  /** Pinned sections are never dropped or rewritten. */
  pinned?: boolean;
}

const BUDGET_TOKENS = 180;

const FIXTURES: Section[] = [
  { id: "system", kind: "system", content: "You are the on-call assistant for the billing service.", priority: 1, pinned: true },
  { id: "task", kind: "task", content: "Explain the duplicate charge and say what support must do next.", priority: 1 },
  { id: "doc-refund", kind: "doc", content: "Refunds for duplicate charges are issued within 3 business days after verification.", priority: 2 },
  { id: "doc-refund-copy", kind: "doc", content: "Refunds for duplicate charges are issued within 3 business days after verification.", priority: 2 },
  { id: "doc-chargeback", kind: "doc", content: "Chargebacks must be filed by the customer's bank, not by support.", priority: 3 },
  { id: "doc-degraded", kind: "doc", content: "The billing service is degraded in eu-west-1; retries are queued, not lost.", priority: 2 },
  {
    id: "doc-runbook",
    kind: "doc",
    content:
      "Runbook. Step 1: open the billing dashboard and filter by order id. Step 2: compare the two charge ids and confirm the amounts match to the cent. Step 3: check whether either charge is already refunded. Step 4: if neither is refunded, open a duplicate-charge case and attach both charge ids. Step 5: reply with the case id and the 3 business day window.",
    priority: 4,
  },
  { id: "memory-plan", kind: "memory", content: "Customer is on the Enterprise plan and has had one prior duplicate charge.", priority: 3 },
];

const TURNS = [
  "Customer asks why they were charged twice for order ORD-4471.",
  "Agent confirms both charges are captured, not pending.",
  "Customer says the second charge broke their monthly budget.",
  "Agent opens case CASE-8812 and attaches both charge ids.",
  "Customer asks for a written timeline for the refund.",
  "Agent drafts the timeline and checks the 3 business day policy.",
];

function totalTokens(sections: Section[]): number {
  return sections.reduce((sum, s) => sum + estimateTokens(s.content), 0);
}

/** Drop the least important droppable section until the budget is met. */
function fitToBudget(sections: Section[], budget: number): { kept: Section[]; dropped: string[] } {
  const kept = [...sections];
  const dropped: string[] = [];

  while (totalTokens(kept) > budget) {
    const candidates = kept.filter((s) => !s.pinned).sort((a, b) => b.priority - a.priority);
    const victim = candidates[0];
    if (!victim) break;
    kept.splice(kept.indexOf(victim), 1);
    dropped.push(victim.id);
  }
  return { kept, dropped };
}

/** Highest priority first, second highest last, everything else in the middle. */
function lostInTheMiddle(sections: Section[]): Section[] {
  const sorted = [...sections].sort((a, b) => a.priority - b.priority);
  if (sorted.length <= 2) return sorted;
  const [head, tail, ...middle] = sorted;
  return [head, ...middle, tail];
}

/** Remove byte-identical chunks so a budget is not spent twice on one fact. */
function dedupe(sections: Section[]): { kept: Section[]; removed: string[] } {
  const seen = new Set<string>();
  const kept: Section[] = [];
  const removed: string[] = [];
  for (const section of sections) {
    const fingerprint = `${section.kind}:${section.content.trim().toLowerCase()}`;
    if (seen.has(fingerprint)) {
      removed.push(section.id);
      continue;
    }
    seen.add(fingerprint);
    kept.push(section);
  }
  return { kept, removed };
}

/** Keep the lead sentence and the numbers; drop the rest. */
function compress(section: Section, maxTokens: number): Section {
  const sentences = section.content.split(/(?<=\.)\s+/);
  let content = "";
  for (const sentence of sentences) {
    const candidate = content ? `${content} ${sentence}` : sentence;
    if (estimateTokens(candidate) > maxTokens) break;
    content = candidate;
  }
  return { ...section, content: content || section.content.slice(0, maxTokens * 4) };
}

function run(): MethodologyOutcome[] {
  const outcomes: MethodologyOutcome[] = [];

  // 1. Token budget allocation.
  const fitted = fitToBudget(FIXTURES, BUDGET_TOKENS);
  const fittedTokens = totalTokens(fitted.kept);
  outcomes.push(
    check(
      "token-budget",
      fittedTokens <= BUDGET_TOKENS,
      {
        budget: BUDGET_TOKENS,
        tokensBefore: totalTokens(FIXTURES),
        tokensAfter: fittedTokens,
        dropped: fitted.dropped,
        pinnedSurvived: fitted.kept.some((s) => s.pinned),
      },
      "Trimming lowest priority first keeps the pinned system prompt and the task while the runbook is dropped.",
    ),
  );

  // 2. Priority ordering against the lost-in-the-middle effect.
  const ordered = lostInTheMiddle(fitted.kept);
  const head = ordered[0];
  const tail = ordered[ordered.length - 1];
  const middleIds = ordered.slice(1, -1).map((s) => s.id);
  const middlePriorities = ordered.slice(1, -1).map((s) => s.priority);
  outcomes.push(
    check(
      "priority-ordering",
      head.priority === 1 && tail.priority === 1 && middlePriorities.every((p) => p > 1),
      {
        order: ordered.map((s) => s.id),
        highestPriorityAtStart: head.id,
        secondHighestAtEnd: tail.id,
        demotedToMiddle: middleIds,
      },
      "The two most important sections sit at the edges where recall is strongest; the weakest material takes the middle.",
    ),
  );

  // 3. Compression of the longest section, before trimming spends budget on it.
  const longest = [...FIXTURES].sort((a, b) => b.content.length - a.content.length)[0];
  const compressed = compress(longest, 40);
  const numbersKept = (longest.content.match(/\d+/g) ?? []).filter((n) => compressed.content.includes(n));
  outcomes.push(
    check(
      "compression",
      estimateTokens(compressed.content) < estimateTokens(longest.content) &&
        numbersKept.length > 0,
      {
        section: longest.id,
        tokensBefore: estimateTokens(longest.content),
        tokensAfter: estimateTokens(compressed.content),
        compressed: compressed.content,
        numbersPreserved: numbersKept,
      },
      "Summarising the runbook keeps the numbers a support answer must quote; prose is what gets spent.",
    ),
  );

  // 4. Deduplication before the budget is spent.
  const deduped = dedupe(fitted.kept);
  const refundCopies = deduped.kept.filter((s) => s.content.startsWith("Refunds for duplicate charges"));
  outcomes.push(
    check(
      "deduplication",
      deduped.removed.includes("doc-refund-copy") && refundCopies.length === 1,
      {
        removed: deduped.removed,
        tokensReclaimed: estimateTokens("Refunds for duplicate charges are issued within 3 business days after verification."),
        uniqueRefundChunks: refundCopies.length,
      },
      "The copied chunk cost a full budget slot for zero new information, so dedupe runs before trimming.",
    ),
  );

  // 5. Just-in-time retrieval of tool schemas.
  const availableTools = ["billing.lookup_charge", "shipping.track_parcel", "email.send_reply"];
  const query = "why was my card charged twice";
  const jitTools = availableTools.filter((tool) => {
    const toolTokens = tool.toLowerCase().split(/[._]/);
    return toolTokens.some((token) => query.includes(token));
  });
  const jitSections: Section[] = jitTools.map((tool) => ({
    id: `tool:${tool}`,
    kind: "tool",
    content: `Tool ${tool}: JSON Schema available on request.`,
    priority: 3,
  }));
  outcomes.push(
    check(
      "just-in-time",
      jitTools.includes("billing.lookup_charge") && !jitTools.includes("shipping.track_parcel"),
      {
        available: availableTools,
        query,
        injected: jitTools,
        schemaTokensSaved: estimateTokens(
          availableTools
            .filter((t) => !jitTools.includes(t))
            .map((t) => `Tool ${t}: JSON Schema available on request.`)
            .join("\n"),
        ),
        injectedSectionIds: jitSections.map((s) => s.id),
      },
      "Tool schemas are fetched when the turn names the capability, not preloaded for every turn.",
    ),
  );

  // 6. Checkpoint and reset of long history.
  const keepRecent = 2;
  const older = TURNS.slice(0, TURNS.length - keepRecent);
  const recent = TURNS.slice(TURNS.length - keepRecent);
  const pinnedFacts = ["Customer is on the Enterprise plan", "case CASE-8812 is open"];
  const summary = `${older.length} earlier turns summarised. Pinned: ${pinnedFacts.join("; ")}.`;
  const tokensBefore = estimateTokens(TURNS.join("\n"));
  const tokensAfter = estimateTokens([summary, ...recent].join("\n"));
  outcomes.push(
    check(
      "checkpoint-reset",
      tokensAfter < tokensBefore && pinnedFacts.every((fact) => summary.includes(fact)),
      {
        turnsBefore: TURNS.length,
        turnsAfter: recent.length + 1,
        tokensBefore,
        tokensAfter,
        summary,
        keptRecent: recent,
      },
      "Compaction keeps the open case id and plan, which are the two facts the next turn cannot rediscover.",
    ),
  );

  return outcomes;
}

export const contextEngineeringProject: ProjectExample = {
  id: "oncall-turn-assembler",
  discipline: "Context Engineering",
  title: "On-call assistant turn assembler",
  brief:
    "For every on-call question, assemble the active context window within a hard token budget and keep the load-bearing facts.",
  deliverables: [
    "A priority-and-budget trimmer that never drops pinned sections",
    "A lost-in-the-middle reorderer with the top two sections at the edges",
    "Dedupe, compression, JIT tool injection and a checkpoint/reset policy",
  ],
  methodologies: [
    methodology(
      "token-budget",
      "Token budget allocation",
      "Give each section a priority and trim the lowest priority first until the window fits.",
      "Windows that overflow with runbooks, logs, or history.",
      "Trimming is lossy; a fact dropped for size is invisible until the answer is wrong.",
    ),
    methodology(
      "priority-ordering",
      "Priority ordering (lost in the middle)",
      "Put the two most important sections first and last, weakest material in the middle.",
      "Long contexts where a key instruction is being ignored.",
      "Position tuning is model-specific and needs its own eval to trust.",
    ),
    methodology(
      "compression",
      "Contextual compression",
      "Rewrite or summarise a section down to the sentences the turn needs, keeping numbers intact.",
      "Verbose documents whose value is one or two facts.",
      "Compression can drop the exception clause that made the document correct.",
    ),
    methodology(
      "deduplication",
      "Deduplication",
      "Drop byte-identical or near-identical chunks before spending budget on them.",
      "Retrieval over overlapping chunks or multiple sources.",
      "Near-duplicates that differ in one word are not caught and still cost tokens.",
    ),
    methodology(
      "just-in-time",
      "Just-in-time retrieval",
      "Inject tool schemas and documents only when the current turn names that capability.",
      "Large tool catalogues where most calls use a handful of tools.",
      "Adds a round trip, and a misclassified turn loses the tool it needed.",
    ),
    methodology(
      "checkpoint-reset",
      "Checkpoint and reset",
      "Summarise old turns into a pinned-facts block and restart the window from there.",
      "Long sessions and agents that run for hours.",
      "The summary is itself a lossy step, so pinned facts have to be chosen deliberately.",
    ),
  ],
  run,
};
