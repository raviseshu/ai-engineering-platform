/**
 * Loop / Orchestration
 *
 * Core Unit of Work: State machine & control flow
 * Primary Question: When does the system act, retry, escalate, or stop?
 *
 * A simple state machine orchestrator that runs steps, retries on failure,
 * escalates after max retries, and stops on terminal states.
 */

import type { DisciplineName, DisciplineDemoResult } from "../types";

export type OrchestratorState = "idle" | "running" | "retrying" | "escalated" | "completed" | "failed";

export interface StepResult {
  ok: boolean;
  output?: unknown;
  error?: string;
}

export interface Step {
  id: string;
  run: () => Promise<StepResult>;
  maxRetries: number;
}

export class LoopOrchestration {
  private state: OrchestratorState = "idle";
  private attempts = new Map<string, number>();
  private history: Array<{ stepId: string; state: OrchestratorState; result?: StepResult }> = [];

  getState(): OrchestratorState {
    return this.state;
  }

  /** Run a sequence of steps with retry/escalation/stop control flow. */
  async run(
    steps: Step[],
  ): Promise<{ state: OrchestratorState; history: Array<{ stepId: string; state: OrchestratorState; result?: StepResult }> }> {
    this.state = "running";
    this.attempts.clear();
    this.history = [];

    for (const step of steps) {
      this.attempts.set(step.id, 0);
      let result: StepResult;

      while (true) {
        result = await step.run();
        this.attempts.set(step.id, (this.attempts.get(step.id) ?? 0) + 1);

        if (result.ok) {
          this.state = "completed";
          this.history.push({ stepId: step.id, state: this.state, result });
          break;
        }

        const attempts = this.attempts.get(step.id) ?? 0;
        if (attempts < step.maxRetries) {
          this.state = "retrying";
          this.history.push({ stepId: step.id, state: this.state, result });
          continue;
        }

        this.state = "escalated";
        this.history.push({ stepId: step.id, state: this.state, result });
        return { state: this.state, history: this.history };
      }
    }

    return { state: this.state, history: this.history };
  }

  async demo(): Promise<DisciplineDemoResult> {
    let flakyCall = 0;
    const steps: Step[] = [
      {
        id: "fetch-data",
        run: async () => ({ ok: true, output: { records: 42 } }),
        maxRetries: 2,
      },
      {
        id: "process",
        run: async () => {
          flakyCall++;
          if (flakyCall < 2) return { ok: false, error: "transient failure" };
          return { ok: true, output: { processed: true } };
        },
        maxRetries: 3,
      },
      {
        id: "will-fail",
        run: async () => ({ ok: false, error: "permanent failure" }),
        maxRetries: 1,
      },
    ];

    const outcome = await this.run(steps);

    return {
      discipline: "Loop / Orchestration",
      question: "When does the system act, retry, escalate, or stop?",
      answer: "The system acts on each step, retries transient failures up to maxRetries, escalates when retries are exhausted, and stops at completion or escalation.",
      evidence: {
        finalState: outcome.state,
        stepsExecuted: outcome.history.map((h) => ({ step: h.stepId, state: h.state })),
      },
      ok: outcome.state === "escalated", // third step permanently fails -> escalated
    };
  }
}
