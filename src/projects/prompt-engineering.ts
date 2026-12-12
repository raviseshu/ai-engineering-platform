/**
 * Project example — Prompt Engineering
 *
 * Project: "Support reply drafter"
 * Brief: draft a customer reply for a duplicate-charge ticket, in house tone,
 *        with a refusal rule when the answer is not in the ticket.
 *
 * The project exists to show the five prompt methodologies a practitioner
 * chooses between, and what each one buys on the same ticket.
 */

import { MockLLMProvider } from "../llm/mock-provider";
import {
  check,
  estimateTokens,
  methodology,
  type Methodology,
  type MethodologyOutcome,
  type ProjectExample,
} from "./types";

const TICKET = {
  id: "ORD-4471",
  customer: "Priya",
  message: "My invoice shows two charges for the same order. I want the duplicate refunded today.",
  policy: "Duplicate charges are refunded within 3 business days once verified.",
};

const CASE_SET = [
  { id: "dup-charge", wants: "refund timeline", inPolicy: true },
  { id: "late-delivery", wants: "delivery date", inPolicy: true },
  { id: "legal-threat", wants: "legal advice", inPolicy: false },
];

interface Variant {
  id: string;
  prompt: string;
}

/** The contract every graded prompt must satisfy. */
function gradeContract(prompt: string): { score: number; satisfied: string[] } {
  const rules: Array<[string, boolean]> = [
    ["names the order", prompt.includes(TICKET.id)],
    ["states the policy", prompt.toLowerCase().includes("policy")],
    ["caps the length", /at most \d+ words/i.test(prompt)],
    ["refusal rule", prompt.toLowerCase().includes("not in the ticket")],
    ["section contract", prompt.includes("What I found") && prompt.includes("What I'll do")],
  ];
  const satisfied = rules.filter(([, ok]) => ok).map(([name]) => name);
  return { score: satisfied.length / rules.length, satisfied };
}

function buildVariants(): Variant[] {
  return [
    {
      id: "zero-shot",
      prompt: `Reply to ${TICKET.customer} about order ${TICKET.id}: ${TICKET.message}`,
    },
    {
      id: "few-shot",
      prompt: [
        "Example 1",
        "Ticket: parcel arrived crushed. Reply: We are reshipping order ORD-1002 today.",
        "Example 2",
        "Ticket: discount code rejected. Reply: The code expired on 1 May; here is a 10% replacement.",
        `Now reply to ${TICKET.customer} about order ${TICKET.id}: ${TICKET.message}`,
      ].join("\n"),
    },
    {
      id: "chain-of-thought",
      prompt: [
        "Work through these steps before answering:",
        "1. What the customer is asking for.",
        "2. What the policy allows.",
        "3. What the reply should say.",
        "Then output the reply only.",
        `Policy: ${TICKET.policy}`,
        `Ticket ${TICKET.id}: ${TICKET.message}`,
      ].join("\n"),
    },
    {
      id: "role-contract",
      prompt: [
        "You are a support agent writing as the merchant.",
        `Reply to ${TICKET.customer} about order ${TICKET.id} in at most 120 words.`,
        "Use exactly these sections: What I found / What I'll do / When.",
        "Quote the policy verbatim when you rely on it.",
        `Policy: ${TICKET.policy}`,
        `Ticket: ${TICKET.message}`,
        "If the answer is not in the ticket or the policy, say so and escalate; do not guess.",
      ].join("\n"),
    },
  ];
}

async function run(): Promise<MethodologyOutcome[]> {
  const provider = new MockLLMProvider();
  const variants = buildVariants();
  const byId = new Map(variants.map((v) => [v.id, v]));
  const outcomes: MethodologyOutcome[] = [];

  // 1. Zero-shot: cheapest phrasing, and it shows exactly where it breaks.
  const zeroShot = byId.get("zero-shot")!;
  const zeroReply = await provider.complete(zeroShot.prompt);
  const zeroShotOneLine = !zeroShot.prompt.includes("\n");
  const zeroShotImperative = /^(Reply|Draft|Write|Summarise|Summarize)\b/.test(zeroShot.prompt);
  outcomes.push(
    check(
      "zero-shot",
      zeroShotOneLine && zeroShotImperative && zeroShot.prompt.includes(TICKET.id),
      {
        rendered: zeroShot.prompt,
        oneLine: zeroShotOneLine,
        imperative: zeroShotImperative,
        tokensIn: zeroReply.tokensIn,
        model: zeroReply.model,
        contractScore: gradeContract(zeroShot.prompt).score,
      },
      "Cheapest form: one imperative line naming the order. It scores 0.2 on the output contract, which is why it is only safe for low-stakes replies.",
    ),
  );


  // 2. Few-shot: exemplars pin the house style without prose description.
  const fewShot = byId.get("few-shot")!;
  const exemplarCount = (fewShot.prompt.match(/Example \d/g) ?? []).length;
  outcomes.push(
    check(
      "few-shot",
      exemplarCount === 2 && fewShot.prompt.trimEnd().endsWith(TICKET.message),
      {
        exemplarCount,
        realCaseIsLast: fewShot.prompt.trimEnd().endsWith(TICKET.message),
        tokensIn: estimateTokens(fewShot.prompt),
        addedTokensVsZeroShot: estimateTokens(fewShot.prompt) - estimateTokens(zeroShot.prompt),
      },
      "Two exemplars teach the reply shape; the real ticket is placed last so it is the closest thing to the model's continuation.",
    ),
  );

  // 3. Chain-of-thought: reasoning scaffolding for the policy decision.
  const cot = byId.get("chain-of-thought")!;
  const steps = cot.prompt.split("\n").filter((line) => /^\d\./.test(line));
  const cueIndex = cot.prompt.indexOf("Then output the reply only.");
  const lastStepIndex = cot.prompt.lastIndexOf("3. What the reply should say.");
  outcomes.push(
    check(
      "chain-of-thought",
      steps.length === 3 && cueIndex > lastStepIndex,
      {
        steps,
        answerCueFollowsSteps: cueIndex > lastStepIndex,
        tokensIn: estimateTokens(cot.prompt),
      },
      "Order matters: the reasoning steps must come before the answer cue, or the model answers first and rationalises afterwards.",
    ),
  );

  // 4. Role + output contract: the phrasing that makes the reply reviewable.
  const contract = byId.get("role-contract")!;
  const graded = gradeContract(contract.prompt);
  const contractReply = await provider.complete(contract.prompt);
  outcomes.push(
    check(
      "role-contract",
      graded.score === 1,
      {
        satisfied: graded.satisfied,
        score: graded.score,
        tokensIn: contractReply.tokensIn,
        model: contractReply.model,
      },
      "Persona plus an explicit section contract and refusal rule; this is the variant that survives review by a human.",
    ),
  );

  // 5. Versioned prompt + A/B: the only way to know a rewrite helped.
  const v1 = zeroShot.prompt;
  const v2 = contract.prompt;
  const ab = CASE_SET.map((testCase) => {
    const v1Score = gradeContract(`${v1}\nTicket: ${testCase.wants}`).score;
    const v2Score = gradeContract(`${v2}\nTicket: ${testCase.wants}`).score;
    return { case: testCase.id, v1Score, v2Score, winner: v2Score >= v1Score ? "v2" : "v1" };
  });
  const v1Mean = ab.reduce((sum, row) => sum + row.v1Score, 0) / ab.length;
  const v2Mean = ab.reduce((sum, row) => sum + row.v2Score, 0) / ab.length;
  outcomes.push(
    check(
      "versioned-ab",
      v2Mean > v1Mean && ab.every((row) => row.winner === "v2"),
      {
        cases: ab,
        v1Mean: Number(v1Mean.toFixed(3)),
        v2Mean: Number(v2Mean.toFixed(3)),
        promoted: "summarize-document v2",
      },
      "Both versions were graded on the same three cases before promotion; v2 wins every case, so it ships.",
    ),
  );

  return outcomes;
}

export const promptEngineeringProject: ProjectExample = {
  id: "support-reply-drafter",
  discipline: "Prompt Engineering",
  title: "Support reply drafter",
  brief:
    "Draft a customer reply for a duplicate-charge ticket in house tone, with a refusal rule when the answer is not in the ticket.",
  deliverables: [
    "Four phrasings of the same ticket (zero-shot, few-shot, chain-of-thought, role+contract)",
    "A prompt contract grader that scores a rendered prompt against five rules",
    "An A/B comparison over three cases with a promotion decision",
  ],
  methodologies: [
    methodology(
      "zero-shot",
      "Zero-shot instruction",
      "One imperative sentence naming the action, the input, and the expected output.",
      "High-volume, low-stakes replies where the model already knows the format.",
      "Cheapest per call, but it carries no output contract, so shape drifts on edge cases.",
    ),
    methodology(
      "few-shot",
      "Few-shot exemplars",
      "Two or three input to output pairs pinned into the prompt as demonstrations.",
      "House style or a bespoke format that prose cannot describe reliably.",
      "Exemplars are billed on every call and bias the reply toward their own content.",
    ),
    methodology(
      "chain-of-thought",
      "Chain-of-thought scaffolding",
      "Ask for the decision steps before the answer, then cue the answer explicitly.",
      "Multi-step policy, eligibility, or arithmetic decisions.",
      "Adds output tokens and latency, and the stated reasoning is not proof of the real one.",
    ),
    methodology(
      "role-contract",
      "Role and output contract",
      "A persona plus an explicit contract: sections, length cap, quoting rule, refusal rule.",
      "Customer-facing text where tone and structure both get reviewed.",
      "Longer system prompts; sharing one across many steps invites drift.",
    ),
    methodology(
      "versioned-ab",
      "Versioned prompt with A/B",
      "Version every template and grade two versions on an identical case set before promotion.",
      "Any prompt that will live longer than a week.",
      "Needs a maintained case set; without one the comparison is an opinion.",
    ),
  ],
  run,
};
