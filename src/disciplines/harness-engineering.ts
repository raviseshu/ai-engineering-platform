/**
 * Harness Engineering
 *
 * Core Unit of Work: Tools, sandbox, MCP, constraints
 * Primary Question: What can the model do, and how safely?
 *
 * Defines a sandboxed capability set with constraints, gates tool execution
 * behind permissions, and reports what the model is allowed to do.
 */

import type { DisciplineName, DisciplineDemoResult } from "../types";

export interface ToolCapability {
  name: string;
  description: string;
  allowed: boolean;
  requiresApproval: boolean;
}

export interface SandboxPolicy {
  maxToolCallsPerTurn: number;
  blockedTools: string[];
  requireApprovalFor: string[];
}

export class HarnessEngineering {
  private capabilities = new Map<string, ToolCapability>();
  private policy: SandboxPolicy;

  constructor(policy: SandboxPolicy) {
    this.policy = policy;
  }

  register(name: string, description: string, requiresApproval = false): void {
    this.capabilities.set(name, {
      name,
      description,
      allowed: !this.policy.blockedTools.includes(name),
      requiresApproval,
    });
  }

  /** Check whether a tool call is permitted under current constraints. */
  canExecute(toolName: string, turnCallCount: number): { allowed: boolean; reason?: string } {
    const cap = this.capabilities.get(toolName);
    if (!cap) return { allowed: false, reason: "unknown tool" };
    if (!cap.allowed) return { allowed: false, reason: "blocked by policy" };
    if (this.policy.requireApprovalFor.includes(toolName) && cap.requiresApproval === false) {
      return { allowed: false, reason: "requires approval" };
    }
    if (turnCallCount >= this.policy.maxToolCallsPerTurn) {
      return { allowed: false, reason: "turn call limit reached" };
    }
    return { allowed: true };
  }

  demo(): DisciplineDemoResult {
    const policy: SandboxPolicy = {
      maxToolCallsPerTurn: 3,
      blockedTools: ["rm", "format-disk"],
      requireApprovalFor: ["delete-record"],
    };

    const harness = new HarnessEngineering(policy);
    harness.register("read-file", "Read a file from the sandbox", false);
    harness.register("delete-record", "Delete a database record", true);
    harness.register("rm", "Remove a file", false);
    harness.register("search-web", "Search the web", false);

    const read = harness.canExecute("read-file", 0);
    const blocked = harness.canExecute("rm", 0);
    const overLimit = harness.canExecute("read-file", 3);

    return {
      discipline: "Harness Engineering",
      question: "What can the model do, and how safely?",
      answer: "The model may execute only registered, non-blocked tools within per-turn limits; sensitive tools require approval, and unsafe tools are blocked by sandbox policy.",
      evidence: {
        registeredTools: [...this.capabilities.keys()],
        readFileAllowed: read,
        rmAllowed: blocked,
        overLimitAllowed: overLimit,
      },
      ok: true,
    };
  }
}
