/**
 * Project example — Multi-Agent Systems
 *
 * Project: "Research, draft, review"
 * Brief: three specialist agents produce a sourced answer, with a supervisor
 *        deciding who acts, a critic deciding whether the draft is good enough,
 *        and an explicit rule for when the collaboration stops.
 */

import {
  check,
  methodology,
  type Methodology,
  type MethodologyOutcome,
  type ProjectExample,
} from "./types";

type Role = "researcher" | "writer" | "critic";

interface Note {
  key: string;
  value: string;
  author: Role;
  round: number;
}

interface Message {
  from: "supervisor" | Role;
  to: Role;
  content: string;
  round: number;
}

/** Shared state that every agent can read and append to, with provenance. */
class Blackboard {
  private notes: Note[] = [];

  write(key: string, value: string, author: Role, round: number): void {
    this.notes.push({ key, value, author, round });
  }

  read(key: string): Note | undefined {
    return [...this.notes].reverse().find((note) => note.key === key);
  }

  all(): Note[] {
    return [...this.notes];
  }
}

/** Order matters: "review the draft" is a review task, not a writing task. */
const ROUTES: Array<{ role: Role; pattern: RegExp }> = [
  { role: "critic", pattern: /\b(review|critique|check|gaps?|verify)\b/i },
  { role: "researcher", pattern: /\b(find|research|sources?|evidence)\b/i },
  { role: "writer", pattern: /\b(write|draft|summari[sz]e|compose)\b/i },
];

function route(task: string): Role | undefined {
  return ROUTES.find((entry) => entry.pattern.test(task))?.role;
}

const RESEARCH = [
  { id: "s1", claim: "Duplicate charges are refunded within 3 business days." },
  { id: "s2", claim: "Support can attach both charge ids to one case." },
];

function draft(research: typeof RESEARCH, includeCitation: boolean): string {
  const body = research.map((source) => source.claim).join(" ");
  return includeCitation ? `${body} [s1][s2]` : body;
}

function critique(text: string): { accepted: boolean; reason: string } {
  if (!/\[s\d\]/.test(text)) return { accepted: false, reason: "no citations" };
  if (text.length < 40) return { accepted: false, reason: "too short to answer the question" };
  return { accepted: true, reason: "cited and complete" };
}

function run(): MethodologyOutcome[] {
  const outcomes: MethodologyOutcome[] = [];

  // 1. Supervisor routing.
  const tasks = [
    "find sources about duplicate charges",
    "write the customer summary",
    "review the draft for gaps",
  ];
  const routed = tasks.map((task) => ({ task, role: route(task) }));
  outcomes.push(
    check(
      "supervisor-routing",
      new Set(routed.map((entry) => entry.role)).size === 3 && routed.every((entry) => entry.role !== undefined),
      { routes: routed, distinctRoles: 3 },
      "The supervisor owns the decision of who acts; specialists never choose their own next turn.",
    ),
  );

  // 2. Sequential handoff through the shared state.
  const handoffBoard = new Blackboard();
  const handoffs: Message[] = [
    { from: "supervisor", to: "researcher", content: "Collect sources.", round: 1 },
    { from: "researcher", to: "writer", content: JSON.stringify(RESEARCH), round: 1 },
    { from: "writer", to: "critic", content: draft(RESEARCH, true), round: 1 },
  ];
  handoffBoard.write("research", JSON.stringify(RESEARCH), "researcher", 1);
  handoffBoard.write("draft", draft(RESEARCH, true), "writer", 1);
  const finalDraft = handoffBoard.read("draft");
  outcomes.push(
    check(
      "sequential-handoff",
      handoffs.length === 3 &&
        handoffs[1].from === "researcher" &&
        handoffs[1].to === "writer" &&
        finalDraft?.author === "writer" &&
        critique(finalDraft.value).accepted,
      { handoffs: handoffs.map((message) => `${message.from}->${message.to}`), finalDraft: finalDraft?.value },
      "Each hop reads the previous agent's note, so a dropped handoff is a missing note rather than a silent gap.",
    ),
  );

  // 3. Critic loop: the first draft is rejected on a specific ground.
  const board = new Blackboard();
  const rounds: Array<{ round: number; draft: string; verdict: ReturnType<typeof critique> }> = [];
  for (let round = 1; round <= 2; round++) {
    const text = draft(RESEARCH, round > 1);
    board.write("draft", text, "writer", round);
    const verdict = critique(text);
    board.write("verdict", verdict.reason, "critic", round);
    rounds.push({ round, draft: text, verdict });
    if (verdict.accepted) break;
  }
  outcomes.push(
    check(
      "critic-loop",
      rounds.length === 2 && !rounds[0].verdict.accepted && rounds[1].verdict.accepted,
      {
        rounds: rounds.map((entry) => ({ round: entry.round, reason: entry.verdict.reason, accepted: entry.verdict.accepted })),
        rejectionGround: rounds[0].verdict.reason,
        acceptedAtRound: rounds[1].round,
      },
      "The critic rejects on a named ground, so the writer has something to fix instead of a score to guess at.",
    ),
  );

  // 4. Blackboard provenance.
  const notes = board.all();
  outcomes.push(
    check(
      "blackboard",
      notes.length === 4 &&
        notes.every((note) => note.author.length > 0) &&
        notes.filter((note) => note.key === "draft").length === 2,
      {
        notes: notes.map((note) => ({ key: note.key, author: note.author, round: note.round })),
        authors: [...new Set(notes.map((note) => note.author))],
        latestDraft: board.read("draft")?.round,
      },
      "Every note carries its author and round, which is what makes a disputed result debuggable after the fact.",
    ),
  );

  // 5. Parallel specialists merged without duplicates.
  const specialistA = ["duplicate charge", "3 business day refund", "attach both charge ids"];
  const specialistB = ["3 business day refund", "original card receives the refund"];
  const merged = [...new Set([...specialistA, ...specialistB])];
  outcomes.push(
    check(
      "parallel-merge",
      merged.length === 4 && specialistA.length + specialistB.length === 5,
      {
        specialistA,
        specialistB,
        merged,
        duplicatesRemoved: specialistA.length + specialistB.length - merged.length,
      },
      "Parallel specialists finish faster, but the merge step is where their overlapping claims have to be reconciled.",
    ),
  );

  // 6. Termination rule.
  const debate = (maxRounds: number, acceptsAtRound: number) => {
    let round = 1;
    let state: "resolved" | "unresolved" = "unresolved";
    const trail: number[] = [];
    while (round <= maxRounds) {
      trail.push(round);
      if (round >= acceptsAtRound) {
        state = "resolved";
        break;
      }
      round++;
    }
    return { state, rounds: trail.length, trail };
  };
  const stalled = debate(3, Number.POSITIVE_INFINITY);
  const settled = debate(3, 2);
  outcomes.push(
    check(
      "termination-rule",
      stalled.state === "unresolved" && stalled.rounds === 3 && settled.state === "resolved" && settled.rounds === 2,
      {
        maxRounds: 3,
        stalled,
        settled,
        rule: "stop on critic acceptance or at maxRounds, whichever comes first",
      },
      "Without a bound, two agents that disagree will keep paying for turns; the bound makes the failure explicit.",
    ),
  );

  return outcomes;
}

export const multiAgentProject: ProjectExample = {
  id: "research-draft-review",
  discipline: "Multi-Agent Systems",
  title: "Research, draft, review",
  brief:
    "Three specialist agents produce a sourced answer, with a supervisor choosing who acts, a critic gating quality, and a rule for stopping.",
  deliverables: [
    "A supervisor router over three specialist roles",
    "A shared blackboard with author and round provenance",
    "A critic loop with named rejection grounds and a bounded termination rule",
  ],
  methodologies: [
    methodology(
      "supervisor-routing",
      "Supervisor routing",
      "One supervisor agent decides which specialist acts next and hands it the task.",
      "Tasks that need different skills in sequence.",
      "The supervisor is a single point of failure and an extra model call per hop.",
    ),
    methodology(
      "sequential-handoff",
      "Sequential handoff",
      "A fixed pipeline where each agent passes its output to the next.",
      "Predictable workflows such as research, draft, review.",
      "A weak hop propagates downstream with no one to catch it.",
    ),
    methodology(
      "critic-loop",
      "Critic loop",
      "A reviewer agent rejects work on named grounds and sends it back for revision.",
      "Quality-sensitive output where a second opinion is cheap.",
      "Critics can be sycophantic or endlessly nitpicky; both need bounds.",
    ),
    methodology(
      "blackboard",
      "Blackboard shared state",
      "All agents read and write one shared store that records who wrote what, when.",
      "Multi-agent work that needs a single source of truth.",
      "Concurrent writes need conflict rules, and the board can grow into another context problem.",
    ),
    methodology(
      "parallel-merge",
      "Parallel specialists with merge",
      "Run independent specialists concurrently and reconcile their findings in a merge step.",
      "Broad research or analysis that splits cleanly.",
      "The merge step is where duplicates and contradictions actually get resolved, and it is easy to under-build.",
    ),
    methodology(
      "termination-rule",
      "Termination rule",
      "Define consensus, acceptance and a hard round limit before the collaboration starts.",
      "Every multi-agent loop, without exception.",
      "A tight limit cuts off work that was nearly done; a loose one burns budget on disagreement.",
    ),
  ],
  run,
};
