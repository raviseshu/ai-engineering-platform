/**
 * AI UX / GenUI
 *
 * Core Unit of Work: Interactive human-agent surfaces
 * Primary Question: How does the user inspect, steer, and verify work?
 *
 * Generates an inspectable UI surface from agent state, exposing what the
 * agent is doing, letting the user steer, and showing verification evidence.
 */

import type { DisciplineName, DisciplineDemoResult } from "../types";

export interface GenUISurface {
  view: string;
  inspectable: Array<{ label: string; value: unknown }>;
  actions: Array<{ label: string; handler: string }>;
  verification: Array<{ item: string; status: "ok" | "pending" | "error" }>;
}

export class AiUxGenUI {
  /** Render a surface from the current agent state. */
  render(agentState: Record<string, unknown>): GenUISurface {
    return {
      view: "agent-dashboard",
      inspectable: Object.entries(agentState).map(([k, v]) => ({ label: k, value: v })),
      actions: [
        { label: "Approve step", handler: "approveStep" },
        { label: "Edit instruction", handler: "editInstruction" },
        { label: "Regenerate", handler: "regenerate" },
      ],
      verification: [
        { item: "schema validation", status: "ok" },
        { item: "guardrail check", status: "ok" },
        { item: "source citation", status: "pending" },
      ],
    };
  }

  demo(): DisciplineDemoResult {
    const surface = this.render({ step: "summarize", model: "gpt-4o", tokensUsed: 340, status: "running" });

    return {
      discipline: "AI UX / GenUI",
      question: "How does the user inspect, steer, and verify work?",
      answer: "Through an interactive surface that exposes inspectable agent state, steering actions, and per-item verification status.",
      evidence: {
        view: surface.view,
        inspectable: surface.inspectable,
        actions: surface.actions.map((a) => a.label),
        verification: surface.verification,
      },
      ok: true,
    };
  }
}
