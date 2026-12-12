/**
 * Project example — Harness Engineering
 *
 * Project: "Sandboxed code-fix agent"
 * Brief: let an agent read a repo, run tests and propose patches, while
 *        guaranteeing it cannot push, delete, exceed its budget, or act after
 *        the kill switch is thrown.
 *
 * The harness is the thing that decides what the model can do; this project
 * implements the six decisions a harness actually makes.
 */

import {
  check,
  estimateTokens,
  methodology,
  type Methodology,
  type MethodologyOutcome,
  type ProjectExample,
} from "./types";

interface Capability {
  name: string;
  scopes: string[];
  requiresApproval: boolean;
}

interface Decision {
  allowed: boolean;
  reason: string;
}

interface AuditEntry extends Decision {
  tool: string;
  scopesHeld: string[];
}

const REAL_FILES: Record<string, string> = {
  "src/sum.ts": "export function sum(a: number, b: number) {\n  return a + b;\n}\n",
};

const PATCH = {
  file: "src/sum.ts",
  find: "  return a + b;",
  replace: "  if (!Number.isFinite(a) || !Number.isFinite(b)) throw new TypeError('numbers only');\n  return a + b;",
};

class Harness {
  private tools = new Map<string, Capability>();
  private audit: AuditEntry[] = [];
  private callsThisTurn = 0;
  private killed = false;
  private approvals: Set<string>;

  constructor(
    private policy: { scopes: string[]; maxCallsPerTurn: number; tokenBudget: number },
    approvals: string[] = [],
  ) {
    this.approvals = new Set(approvals);
  }

  register(capability: Capability): void {
    this.tools.set(capability.name, capability);
  }

  kill(): void {
    this.killed = true;
  }

  get log(): AuditEntry[] {
    return [...this.audit];
  }

  /** The single decision point every tool call passes through. */
  canExecute(toolName: string, patchTokens = 0): Decision {
    const decision = this.decide(toolName, patchTokens);
    this.audit.push({ tool: toolName, scopesHeld: this.policy.scopes, ...decision });
    if (decision.allowed) this.callsThisTurn++;
    return decision;
  }

  private decide(toolName: string, patchTokens: number): Decision {
    if (this.killed) return { allowed: false, reason: "kill switch engaged" };

    const capability = this.tools.get(toolName);
    if (!capability) return { allowed: false, reason: "tool not in the allowlist" };

    const missing = capability.scopes.filter((scope) => !this.policy.scopes.includes(scope));
    if (missing.length > 0) return { allowed: false, reason: `missing scope: ${missing.join(", ")}` };

    if (capability.requiresApproval && !this.approvals.has(toolName)) {
      return { allowed: false, reason: "requires human approval" };
    }

    if (this.callsThisTurn >= this.policy.maxCallsPerTurn) {
      return { allowed: false, reason: "call budget exhausted for this turn" };
    }

    if (patchTokens > this.policy.tokenBudget) {
      return { allowed: false, reason: `patch of ${patchTokens} tokens exceeds ${this.policy.tokenBudget} token budget` };
    }

    return { allowed: true, reason: "permitted" };
  }
}

function makeHarness(scopes: string[], approvals: string[] = []): Harness {
  const harness = new Harness({ scopes, maxCallsPerTurn: 3, tokenBudget: 800 }, approvals);
  harness.register({ name: "read_file", scopes: ["repo:read"], requiresApproval: false });
  harness.register({ name: "run_tests", scopes: ["test:run"], requiresApproval: false });
  harness.register({ name: "apply_patch", scopes: ["repo:write"], requiresApproval: false });
  harness.register({ name: "git_push", scopes: ["repo:write"], requiresApproval: true });
  harness.register({ name: "delete_repo", scopes: ["repo:admin"], requiresApproval: true });
  return harness;
}

/** Apply the patch to a copy — the real files never move. */
function sandboxApply(
  files: Record<string, string>,
  patch: { file: string; find: string; replace: string },
  dryRun: boolean,
): { files: Record<string, string>; diff: string[]; changed: boolean } {
  const copy = { ...files };
  const original = copy[patch.file];
  if (original === undefined || !original.includes(patch.find)) {
    return { files: copy, diff: [], changed: false };
  }
  const patched = original.replace(patch.find, patch.replace);
  const diff = [
    ...patch.find.split("\n").map((line) => `- ${line}`),
    ...patch.replace.split("\n").map((line) => `+ ${line}`),
  ];
  if (!dryRun) copy[patch.file] = patched;
  return { files: copy, diff, changed: !dryRun };
}

function run(): MethodologyOutcome[] {
  const outcomes: MethodologyOutcome[] = [];

  // 1. Allowlist registry.
  const harness = makeHarness(["repo:read", "test:run"]);
  const allowed = harness.canExecute("read_file");
  const unknown = harness.canExecute("shell_exec");
  outcomes.push(
    check(
      "allowlist",
      allowed.allowed && !unknown.allowed && unknown.reason.includes("allowlist"),
      {
        registered: ["read_file", "run_tests", "apply_patch", "git_push", "delete_repo"],
        readFile: allowed,
        shellExec: unknown,
      },
      "An unregistered tool is denied by default; the model cannot invent a capability by naming one.",
    ),
  );

  // 2. Least privilege.
  const readOnly = makeHarness(["repo:read", "test:run"]);
  const writeAttempt = readOnly.canExecute("apply_patch");
  const deleteAttempt = readOnly.canExecute("delete_repo");
  outcomes.push(
    check(
      "least-privilege",
      !writeAttempt.allowed && writeAttempt.reason.includes("repo:write") && !deleteAttempt.allowed,
      {
        scopesHeld: ["repo:read", "test:run"],
        applyPatch: writeAttempt,
        deleteRepo: deleteAttempt,
      },
      "Scopes are checked per call, so a read-only token stays read-only even when the model insists it needs to write.",
    ),
  );

  // 3. Approval gate, isolated from the scope check.
  const writer = makeHarness(["repo:write"], []);
  const pushBlocked = writer.canExecute("git_push");
  const writerApproved = makeHarness(["repo:write"], ["git_push"]);
  const pushAllowed = writerApproved.canExecute("git_push");
  outcomes.push(
    check(
      "approval-gate",
      !pushBlocked.allowed && pushBlocked.reason.includes("approval") && pushAllowed.allowed,
      {
        withoutApproval: pushBlocked,
        withApproval: pushAllowed,
        approvalRecordedFor: ["git_push"],
      },
      "The same scope permits the call; the difference is a human saying yes to this specific action.",
    ),
  );

  // 4. Budgets: calls per turn and patch size.
  const budgeted = makeHarness(["repo:read", "repo:write"]);
  const calls = [
    budgeted.canExecute("read_file"),
    budgeted.canExecute("read_file"),
    budgeted.canExecute("read_file"),
    budgeted.canExecute("read_file"),
  ];
  const bigPatchTokens = estimateTokens(PATCH.replace.repeat(40));
  const sized = makeHarness(["repo:write"]);
  const bigPatch = sized.canExecute("apply_patch", bigPatchTokens);
  outcomes.push(
    check(
      "budget-limits",
      calls.slice(0, 3).every((c) => c.allowed) &&
        !calls[3].allowed &&
        !bigPatch.allowed &&
        bigPatch.reason.includes("token budget"),
      {
        maxCallsPerTurn: 3,
        callDecisions: calls.map((c) => c.reason),
        patchTokens: bigPatchTokens,
        patchDecision: bigPatch,
      },
      "Both budgets bite: the fourth call in a turn is refused, and an oversized patch is refused before it is generated.",
    ),
  );

  // 5. Sandboxed execution with dry run.
  const dry = sandboxApply(REAL_FILES, PATCH, true);
  const applied = sandboxApply(REAL_FILES, PATCH, false);
  outcomes.push(
    check(
      "sandbox-execution",
      REAL_FILES["src/sum.ts"].includes("  return a + b;") &&
        dry.changed === false &&
        dry.files["src/sum.ts"] === REAL_FILES["src/sum.ts"] &&
        applied.changed === true &&
        applied.files["src/sum.ts"].includes("numbers only") &&
        applied.diff.length === 3,
      {
        dryRunChangedFiles: dry.changed,
        dryRunDiff: dry.diff,
        sandboxChanged: applied.changed,
        realFileUntouched: REAL_FILES["src/sum.ts"] === "export function sum(a: number, b: number) {\n  return a + b;\n}\n",
        diffLines: applied.diff,
      },
      "The patch only ever touches a copy; promoting the copy to the real tree is a separate, reviewable step.",
    ),
  );

  // 6. Audit trail and kill switch.
  const audited = makeHarness(["repo:read"]);
  audited.canExecute("read_file");
  audited.canExecute("delete_repo");
  audited.kill();
  const afterKill = audited.canExecute("read_file");
  const log = audited.log;
  outcomes.push(
    check(
      "audit-killswitch",
      log.length === 3 &&
        log.every((entry) => entry.reason.length > 0 && entry.scopesHeld.length > 0) &&
        !afterKill.allowed &&
        afterKill.reason.includes("kill switch"),
      {
        auditLog: log,
        everyDecisionRecorded: log.length === 3,
        afterKill,
      },
      "Every decision is recorded with the scopes that produced it, and the kill switch stops the next call rather than the next turn.",
    ),
  );

  return outcomes;
}

export const harnessEngineeringProject: ProjectExample = {
  id: "sandboxed-code-fix-agent",
  discipline: "Harness Engineering",
  title: "Sandboxed code-fix agent",
  brief:
    "Let an agent read a repo, run tests and propose patches while guaranteeing it cannot push, delete, overspend, or act after a kill switch.",
  deliverables: [
    "A capability registry with per-tool scopes and approval flags",
    "One decision point covering scope, approval, call and token budgets",
    "A copy-on-write patch sandbox with dry run, audit log and kill switch",
  ],
  methodologies: [
    methodology(
      "allowlist",
      "Allowlist registry",
      "Only tools registered by name may be called; anything else is denied by default.",
      "Every agent with tool access.",
      "The allowlist is a maintenance burden, and a stale entry is an open door.",
    ),
    methodology(
      "least-privilege",
      "Least privilege scopes",
      "Give each tool the narrowest scope it needs and check scopes on every call.",
      "Agents operating on real systems with real permissions.",
      "Fine-grained scopes multiply quickly and complicate credential handling.",
    ),
    methodology(
      "approval-gate",
      "Human approval gate",
      "Require an explicit, per-action human yes for irreversible operations.",
      "Pushes, deletes, payments and anything that leaves the sandbox.",
      "Approval fatigue is real: too many prompts and the human clicks yes without reading.",
    ),
    methodology(
      "budget-limits",
      "Call and token budgets",
      "Cap tool calls per turn and the size of generated artefacts before they are produced.",
      "Loops that can otherwise retry forever or emit a huge patch.",
      "A tight budget turns a legitimate long task into a failure.",
    ),
    methodology(
      "sandbox-execution",
      "Sandboxed execution with dry run",
      "Apply changes to a copy, show the diff, and promote only after review.",
      "Code modification, migrations and any write to a real system.",
      "A sandbox that is not really isolated gives false confidence.",
    ),
    methodology(
      "audit-killswitch",
      "Audit log and kill switch",
      "Record every allow and deny with its reason and scopes, and provide a stop that takes effect immediately.",
      "Production agents and anything subject to review.",
      "Logs cost storage, and a kill switch nobody has tested is not a kill switch.",
    ),
  ],
  run,
};
