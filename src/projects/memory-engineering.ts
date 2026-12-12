/**
 * Project example — Memory Engineering
 *
 * Project: "Long-running support assistant"
 * Brief: an assistant that serves the same customer across a ten-turn session
 *        and later sessions, and decides what persists, what decays, and what
 *        should never have been written down at all.
 */

import {
  check,
  estimateTokens,
  methodology,
  type Methodology,
  type MethodologyOutcome,
  type ProjectExample,
} from "./types";

interface Turn {
  id: number;
  role: "user" | "assistant";
  text: string;
}

interface MemoryEntry {
  key: string;
  value: string;
  kind: "fact" | "episode";
  confidence: number;
  createdTurn: number;
  ttlTurns?: number;
  pinned?: boolean;
}

const TURNS: Turn[] = [
  { id: 1, role: "user", text: "Hi, my order ORD-4471 shows two charges. Always reply in bullet points please." },
  { id: 2, role: "assistant", text: "Let me pull up the invoice for that order." },
  { id: 3, role: "user", text: "Can you check the duplicate charge? I need the refund by Friday." },
  { id: 4, role: "assistant", text: "Refund opened for ORD-4471; it lands in 3 business days." },
  { id: 5, role: "user", text: "I'm in a hurry today. My email is priya@example.com if you need it." },
  { id: 6, role: "assistant", text: "Noted. I will keep this short." },
  { id: 7, role: "user", text: "Will the refund show on the same card?" },
  { id: 8, role: "assistant", text: "Yes, it reverses to the original card." },
  { id: 9, role: "user", text: "Great. Also I am on the Enterprise plan, in case that changes anything." },
  { id: 10, role: "user", text: "Thanks, that is all for now." },
];

const CURRENT_TURN = 8;

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

function overlap(query: string, text: string): number {
  const queryTerms = new Set(tokenize(query));
  return tokenize(text).filter((term) => queryTerms.has(term)).length;
}

/** Compress older turns into one block that keeps identifiers. */
function summarize(turns: Turn[]): string {
  const sentences = turns.map((turn) => turn.text.split(/[.!?]/)[0].trim()).slice(0, 3);
  const identifiers = [...new Set(turns.flatMap((turn) => turn.text.match(/[A-Z]{2,}-\d+/g) ?? []))];
  return `Summary of ${turns.length} turns: ${sentences.join("; ")}. Identifiers: ${identifiers.join(", ")}.`;
}

/** Decide whether an utterance becomes durable memory. */
function shouldWrite(text: string): { write: boolean; kind?: MemoryEntry["kind"]; reason: string } {
  if (/(always|prefer|never|please reply)/i.test(text)) {
    return { write: true, kind: "fact", reason: "durable preference" };
  }
  if (/(today|right now|this time|in a hurry)/i.test(text)) {
    return { write: false, reason: "transient state, expires by itself" };
  }
  if (/[\w.+-]+@[\w-]+\.[\w.]+|\+?\d{10,}/.test(text)) {
    return { write: false, reason: "sensitive identifier, needs explicit consent" };
  }
  return { write: false, reason: "no durable signal" };
}

function run(): MethodologyOutcome[] {
  const outcomes: MethodologyOutcome[] = [];

  // 1. Sliding window for the active conversation.
  const windowSize = 4;
  const window = TURNS.slice(-windowSize);
  outcomes.push(
    check(
      "sliding-window",
      window.length === windowSize &&
        window.some((turn) => turn.id === 10) &&
        !window.some((turn) => turn.id === 1),
      {
        windowSize,
        kept: window.map((turn) => turn.id),
        dropped: TURNS.slice(0, TURNS.length - windowSize).map((turn) => turn.id),
        tokens: estimateTokens(window.map((turn) => turn.text).join("\n")),
      },
      "The window bounds cost per turn, and the price is that turn 1 is gone unless something else keeps it.",
    ),
  );

  // 2. Rolling summary of what fell out of the window.
  const evicted = TURNS.slice(0, TURNS.length - windowSize);
  const summary = summarize(evicted);
  const rawEvicted = evicted.map((turn) => turn.text).join("\n");
  outcomes.push(
    check(
      "rolling-summary",
      estimateTokens(summary) < estimateTokens(rawEvicted) && summary.includes("ORD-4471"),
      {
        turnsSummarized: evicted.length,
        tokensBefore: estimateTokens(rawEvicted),
        tokensAfter: estimateTokens(summary),
        summary,
      },
      "The summary is lossy on purpose but keeps the identifiers, because an identifier is what the next turn actually needs.",
    ),
  );

  // 3. Episodic recall over turns that left the window.
  const question = "what did I say about the refund?";
  const ranked = TURNS.map((turn) => ({ turn: turn.id, score: overlap(question, turn.text) }))
    .filter((row) => row.score > 0)
    .sort((a, b) => b.score - a.score);
  outcomes.push(
    check(
      "episodic-recall",
      ranked[0].turn === 3 && ranked[0].score > ranked[1].score,
      { question, ranked: ranked.slice(0, 3), recalledText: TURNS.find((t) => t.id === ranked[0].turn)?.text },
      "Recall is lexical here; the point is that the episode is retrievable at all after leaving the window.",
    ),
  );

  // 4. Semantic profile: stable facts, keyed and confidence-scored.
  const profile: MemoryEntry[] = [
    { key: "plan", value: "Enterprise", kind: "fact", confidence: 0.95, createdTurn: 9, pinned: true },
    { key: "reply_style", value: "bullet points", kind: "fact", confidence: 0.9, createdTurn: 1, pinned: true },
  ];
  const plan = profile.find((entry) => entry.key === "plan");
  outcomes.push(
    check(
      "semantic-profile",
      plan?.value === "Enterprise" && (plan.confidence ?? 0) >= 0.8,
      {
        facts: profile.map((entry) => ({ key: entry.key, value: entry.value, confidence: entry.confidence })),
        lookup: { key: "plan", value: plan?.value, confidence: plan?.confidence },
      },
      "Profile facts are keyed, so a later session reads plan and reply_style without replaying the transcript.",
    ),
  );

  // 5. TTL and decay: episodes age out, pinned facts do not.
  const entries: MemoryEntry[] = [
    ...profile,
    { key: "order:ORD-4471", value: "duplicate charge, refund opened", kind: "episode", confidence: 0.8, createdTurn: 1, ttlTurns: 5 },
    { key: "mood", value: "in a hurry", kind: "episode", confidence: 0.5, createdTurn: 5, ttlTurns: 2 },
    { key: "card", value: "original card receives refund", kind: "episode", confidence: 0.7, createdTurn: 8, ttlTurns: 5 },
  ];
  const isAlive = (entry: MemoryEntry): boolean => {
    if (entry.pinned) return true;
    if (entry.ttlTurns === undefined) return true;
    return CURRENT_TURN - entry.createdTurn <= entry.ttlTurns;
  };
  const alive = entries.filter(isAlive).map((entry) => entry.key);
  const expired = entries.filter((entry) => !isAlive(entry)).map((entry) => entry.key);
  outcomes.push(
    check(
      "ttl-decay",
      expired.includes("order:ORD-4471") && expired.includes("mood") && alive.includes("plan") && alive.includes("card"),
      { currentTurn: CURRENT_TURN, alive, expired },
      "The refund episode is stale by turn 8 while the pinned plan and the just-created card fact survive.",
    ),
  );

  // 6. Write policy: not everything said is worth remembering.
  const candidates = [
    "Always reply in bullet points please.",
    "I'm in a hurry today.",
    "My email is priya@example.com if you need it.",
    "I am on the Enterprise plan.",
  ];
  const decisions = candidates.map((text) => ({ text, ...shouldWrite(text) }));
  outcomes.push(
    check(
      "write-policy",
      decisions[0].write &&
        !decisions[1].write &&
        !decisions[2].write &&
        decisions.every((decision) => decision.reason.length > 0),
      {
        decisions,
        written: decisions.filter((d) => d.write).map((d) => d.text),
        rejected: decisions.filter((d) => !d.write).map((d) => ({ text: d.text, reason: d.reason })),
      },
      "A preference is durable, an aside expires on its own, and an email address is someone else's data — only the first is stored.",
    ),
  );

  return outcomes;
}

export const memoryEngineeringProject: ProjectExample = {
  id: "long-running-assistant",
  discipline: "Memory Engineering",
  title: "Long-running support assistant",
  brief:
    "Serve the same customer across a ten-turn session and later sessions, deciding what persists, what decays, and what must never be stored.",
  deliverables: [
    "A sliding window plus a rolling summary that preserves identifiers",
    "Episodic recall over evicted turns and a keyed semantic profile",
    "A TTL policy and a write policy that rejects asides and sensitive data",
  ],
  methodologies: [
    methodology(
      "sliding-window",
      "Sliding window",
      "Keep only the last N turns verbatim in the active context.",
      "Short transactional sessions where only recent turns matter.",
      "Everything before the window is lost, including the customer's stated preference.",
    ),
    methodology(
      "rolling-summary",
      "Rolling summary",
      "Compress evicted turns into a running summary, keeping identifiers and decisions.",
      "Long sessions that must stay cheap per turn.",
      "Compression is lossy, so identifiers and commitments need an explicit keep-list.",
    ),
    methodology(
      "episodic-recall",
      "Episodic recall",
      "Store past turns or events and retrieve the relevant one on demand.",
      "Assistants that must remember what was said earlier without replaying it.",
      "Retrieval can surface the wrong episode with total confidence.",
    ),
    methodology(
      "semantic-profile",
      "Semantic profile",
      "Maintain keyed facts about the user with confidence scores, independent of any transcript.",
      "Preferences, plan tier, locale — facts that outlive every session.",
      "A stale profile is worse than no profile, so facts need provenance and expiry.",
    ),
    methodology(
      "ttl-decay",
      "TTL and decay",
      "Give each memory a lifetime and let it expire unless it is pinned or refreshed.",
      "Operational state such as open cases, moods, and in-flight requests.",
      "Expiry can drop context that was still load-bearing.",
    ),
    methodology(
      "write-policy",
      "Write policy",
      "Decide at write time whether an utterance becomes memory at all.",
      "Any assistant that stores what users say.",
      "A strict policy forgets useful context; a loose one accumulates personal data.",
    ),
  ],
  run,
};
