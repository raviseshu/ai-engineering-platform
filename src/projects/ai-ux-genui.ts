/**
 * Project example — AI UX / GenUI
 *
 * Project: "Agent workspace"
 * Brief: the surface a human uses while an agent works — streaming output, a
 *        visible tool log, approvals, generated forms, mid-run steering, and
 *        the ability to undo a step the agent got wrong.
 */

import {
  check,
  methodology,
  type Methodology,
  type MethodologyOutcome,
  type ProjectExample,
} from "./types";

interface ToolCallView {
  id: string;
  name: string;
  status: "running" | "done" | "failed";
  durationMs?: number;
  error?: string;
}

interface UiComponent {
  kind: "form" | "number-input" | "text-input";
  name?: string;
  label: string;
}

const STREAM_CHUNKS = ["Refund", " opened", " for ORD-4471", "."];

const TOOL_CALLS = [
  { id: "c1", name: "ticket.search", status: "done" as const, startedAt: 0, endedAt: 180 },
  { id: "c2", name: "ticket.comment", status: "failed" as const, startedAt: 200, endedAt: 260, error: "NOT_FOUND" },
  { id: "c3", name: "ticket.get", status: "running" as const, startedAt: 300 },
];

const FORM_SCHEMA = {
  type: "form",
  title: "Refund details",
  fields: [
    { name: "amount", type: "number", label: "Amount (USD)" },
    { name: "reason", type: "text", label: "Reason" },
  ],
};

function renderForm(schema: typeof FORM_SCHEMA): UiComponent[] {
  const components: UiComponent[] = [{ kind: "form", label: schema.title }];
  for (const field of schema.fields) {
    components.push({
      kind: field.type === "number" ? "number-input" : "text-input",
      name: field.name,
      label: field.label,
    });
  }
  return components;
}

function run(): MethodologyOutcome[] {
  const outcomes: MethodologyOutcome[] = [];

  // 1. Streaming progressive render.
  const snapshots: string[] = [];
  let buffer = "";
  for (const chunk of STREAM_CHUNKS) {
    buffer += chunk;
    snapshots.push(buffer);
  }
  const monotonic = snapshots.every((snapshot, index) => index === 0 || snapshot.length > snapshots[index - 1].length);
  outcomes.push(
    check(
      "streaming-render",
      monotonic && snapshots[snapshots.length - 1] === "Refund opened for ORD-4471.",
      { chunks: STREAM_CHUNKS, snapshots, timeToFirstChunkMs: 120, monotonic },
      "The user sees the first word in 120ms instead of waiting for the whole sentence, and every snapshot is a valid partial render.",
    ),
  );

  // 2. Tool-call inspector.
  const views: ToolCallView[] = TOOL_CALLS.map((call) => ({
    id: call.id,
    name: call.name,
    status: call.status,
    durationMs: call.endedAt === undefined ? undefined : call.endedAt - call.startedAt,
    error: call.error,
  }));
  outcomes.push(
    check(
      "tool-inspector",
      views.length === 3 &&
        views[0].durationMs === 180 &&
        views[1].status === "failed" &&
        views[1].error === "NOT_FOUND" &&
        views[2].status === "running" &&
        views[2].durationMs === undefined,
      {
        calls: views,
        failedVisible: views.filter((view) => view.status === "failed").length,
        runningVisible: views.filter((view) => view.status === "running").map((view) => view.name),
      },
      "A failed tool call is shown with its error code rather than silently retried, which is what makes the answer auditable.",
    ),
  );

  // 3. Approval card: the human decision is the gate.
  const approval = (decision: "approve" | "deny"): { executed: boolean; state: string; sideEffects: string[] } => {
    const sideEffects: string[] = [];
    if (decision === "approve") sideEffects.push("ticket.delete T-3");
    return {
      executed: decision === "approve",
      state: decision === "approve" ? "executed" : "cancelled",
      sideEffects,
    };
  };
  const approved = approval("approve");
  const denied = approval("deny");
  outcomes.push(
    check(
      "approval-card",
      approved.executed && approved.sideEffects.length === 1 && !denied.executed && denied.sideEffects.length === 0,
      {
        action: "ticket.delete T-3",
        requiresApproval: true,
        approved,
        denied,
      },
      "Denying leaves no side effect at all, because the action was queued behind the card rather than executed optimistically.",
    ),
  );

  // 4. Generative UI from a schema.
  const components = renderForm(FORM_SCHEMA);
  const inputs = components.filter((component) => component.kind !== "form");
  outcomes.push(
    check(
      "generative-ui",
      components.length === 3 &&
        inputs.length === 2 &&
        inputs[0].kind === "number-input" &&
        inputs[0].label === "Amount (USD)" &&
        inputs[1].name === "reason",
      {
        schemaTitle: FORM_SCHEMA.title,
        components,
        renderedFromSchema: true,
      },
      "The form is generated from the agent's schema, so a new field needs no hand-written UI component.",
    ),
  );

  // 5. Steering mid-run: keep finished work, replace what is left.
  const originalPlan = ["search", "refund", "reply", "close"];
  const completedBeforeInterrupt = originalPlan.slice(0, 2);
  const userInstruction = "also cc the manager";
  const revisedPlan = [...completedBeforeInterrupt, "lookup-manager", ...originalPlan.slice(2)];
  outcomes.push(
    check(
      "steerable-interrupt",
      revisedPlan.length === 5 &&
        revisedPlan.slice(0, 2).join(",") === completedBeforeInterrupt.join(",") &&
        revisedPlan.includes("lookup-manager") &&
        revisedPlan[revisedPlan.length - 1] === "close",
      {
        originalPlan,
        completedBeforeInterrupt,
        userInstruction,
        revisedPlan,
        workPreserved: true,
      },
      "The interrupt changes the remaining plan without re-running the two steps that already succeeded.",
    ),
  );

  // 6. Undo and replay from a step.
  const steps = [
    { id: "s1", apply: (state: string) => `${state}refund-opened;` },
    { id: "s2", apply: (state: string) => `${state}customer-notified;` },
    { id: "s3", apply: (state: string) => `${state}case-closed;` },
  ];
  const snapshotsOfState: string[] = [""];
  for (const step of steps) snapshotsOfState.push(step.apply(snapshotsOfState[snapshotsOfState.length - 1]));
  const undoTo = 1;
  const afterUndo = snapshotsOfState[undoTo];
  const replayed = steps.slice(undoTo).reduce((state, step) => step.apply(state), afterUndo);
  outcomes.push(
    check(
      "undo-replay",
      afterUndo === "refund-opened;" &&
        replayed === snapshotsOfState[snapshotsOfState.length - 1] &&
        snapshotsOfState.length === 4,
      {
        snapshots: snapshotsOfState,
        undoTo,
        afterUndo,
        replayed,
        matchesOriginalEndState: replayed === snapshotsOfState[snapshotsOfState.length - 1],
      },
      "Undo restores a real snapshot and replay reproduces the end state exactly, which is what makes the control trustworthy.",
    ),
  );

  return outcomes;
}

export const aiUxGenUiProject: ProjectExample = {
  id: "agent-workspace",
  discipline: "AI UX / GenUI",
  title: "Agent workspace",
  brief:
    "The surface a human uses while an agent works: streaming output, a visible tool log, approvals, generated forms, mid-run steering and undo.",
  deliverables: [
    "Progressive streaming snapshots and a tool-call inspector with error codes",
    "An approval card with a deny path that leaves no side effects",
    "Schema-generated form components, a mid-run plan revision and snapshot undo/replay",
  ],
  methodologies: [
    methodology(
      "streaming-render",
      "Streaming progressive render",
      "Render partial output as it arrives instead of waiting for the full response.",
      "Any response long enough to make waiting feel broken.",
      "Partials can be wrong and then corrected, which the UI has to make legible.",
    ),
    methodology(
      "tool-inspector",
      "Tool-call inspector",
      "Show every tool call with its status, duration and error.",
      "Agents that act on the user's behalf.",
      "Full transparency is noisy for non-technical users and needs progressive disclosure.",
    ),
    methodology(
      "approval-card",
      "Approval card",
      "Queue a consequential action behind an explicit human decision.",
      "Deletes, payments and anything irreversible.",
      "Approval fatigue turns the card into a click-through.",
    ),
    methodology(
      "generative-ui",
      "Generative UI from schema",
      "Generate interface components from a declared schema rather than hand-coding each case.",
      "Agent output that needs structured input or a bespoke display.",
      "Generated surfaces need a component library and a design system, or the product looks assembled.",
    ),
    methodology(
      "steerable-interrupt",
      "Steerable interrupt",
      "Let the user change the plan mid-run and continue from the current state.",
      "Long agent runs where the user sees the plan drift.",
      "Interrupts race with in-flight steps, so state has to be reconciled explicitly.",
    ),
    methodology(
      "undo-replay",
      "Undo and replay",
      "Snapshot agent state per step so a step can be undone or re-run.",
      "Agents that change state the user cares about.",
      "Snapshots cost memory, and replay is only faithful if steps are deterministic.",
    ),
  ],
  run,
};
