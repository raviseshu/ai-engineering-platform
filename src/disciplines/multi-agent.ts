/**
 * Multi-Agent Systems
 *
 * Core Unit of Work: Agent roles & handoff topology
 * Primary Question: How do multiple specialized agents collaborate?
 *
 * Agents with defined roles hand work off along a topology, passing context
 * between them until the task is complete.
 */

import type { DisciplineName, DisciplineDemoResult } from "../types";

export interface AgentMessage {
  from: string;
  to: string;
  payload: unknown;
}

export interface AgentRole {
  name: string;
  description: string;
  handle: (payload: unknown) => Promise<{ ok: boolean; output?: unknown; handoffTo?: string }>;
}

export class MultiAgentSystems {
  private roles = new Map<string, AgentRole>();
  private topology: Array<{ from: string; to: string }> = [];
  private history: AgentMessage[] = [];

  registerRole(role: AgentRole): void {
    this.roles.set(role.name, role);
  }

  defineHandoff(from: string, to: string): void {
    this.topology.push({ from, to });
  }

  /** Route a message along the topology until no further handoff is indicated. */
  async run(startRole: string, initialPayload: unknown): Promise<{ finalRole: string; output: unknown; history: AgentMessage[] }> {
    let current = startRole;
    let payload = initialPayload;

    while (true) {
      const role = this.roles.get(current);
      if (!role) throw new Error(`Unknown role: ${current}`);

      const result = await role.handle(payload);
      if (result.output !== undefined) payload = result.output;

      if (result.handoffTo) {
        const next = result.handoffTo;
        this.history.push({ from: current, to: next, payload });
        current = next;
        continue;
      }

      // Follow static topology if defined and no explicit handoff.
      const edge = this.topology.find((e) => e.from === current);
      if (edge) {
        this.history.push({ from: current, to: edge.to, payload });
        current = edge.to;
        continue;
      }

      return { finalRole: current, output: payload, history: this.history };
    }
  }

  async demo(): Promise<DisciplineDemoResult> {
    this.registerRole({
      name: "researcher",
      description: "Gathers background facts.",
      handle: async (payload) => ({ ok: true, output: { facts: ["fact A", "fact B"], source: payload }, handoffTo: "writer" }),
    });
    this.registerRole({
      name: "writer",
      description: "Drafts the final answer.",
      handle: async (payload) => ({ ok: true, output: `Draft based on: ${JSON.stringify(payload)}` }),
    });

    this.defineHandoff("researcher", "writer");

    const result = await this.run("researcher", { topic: "AI engineering" });

    return {
      discipline: "Multi-Agent Systems",
      question: "How do multiple specialized agents collaborate?",
      answer: "Specialized agents with defined roles hand work off along a topology, each enriching context before passing to the next agent until complete.",
      evidence: {
        roles: [...this.roles.keys()],
        topology: this.topology,
        finalRole: result.finalRole,
        history: result.history,
      },
      ok: true,
    };
  }
}
