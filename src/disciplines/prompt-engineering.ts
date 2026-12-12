/**
 * Prompt Engineering
 *
 * Core Unit of Work: Single instruction string
 * Primary Question: How should this step be phrased?
 *
 * Manages versioned, variable-substituted instruction strings so each step of
 * an agentic workflow is phrased deliberately and reproducibly.
 */

import type { DisciplineName, DisciplineDemoResult } from "../types";

export interface PromptTemplate {
  id: string;
  version: number;
  instruction: string;
  variables: string[];
}

export class PromptEngineering {
  private templates = new Map<string, PromptTemplate[]>();

  register(template: PromptTemplate): void {
    const versions = this.templates.get(template.id) ?? [];
    versions.push(template);
    this.templates.set(template.id, versions);
  }

  /** Render the latest version of a template with the given variables. */
  render(id: string, values: Record<string, string>): { instruction: string; used: PromptTemplate } {
    const versions = this.templates.get(id);
    if (!versions || versions.length === 0) {
      throw new Error(`No prompt template registered for id "${id}"`);
    }
    const template = versions[versions.length - 1];
    let instruction = template.instruction;
    for (const variable of template.variables) {
      const value = values[variable] ?? `{{${variable}}}`;
      instruction = instruction.replace(new RegExp(`{{\\s*${variable}\\s*}}`, "g"), value);
    }
    return { instruction, used: template };
  }

  /** Phrase guidance: how should this step be phrased? */
  phrasingGuidance(step: string): string {
    return `Phrase the "${step}" step as a single, imperative instruction string: name the action, the input, and the expected output. Avoid ambiguity and chained clauses.`;
  }

  demo(): DisciplineDemoResult {
    this.register({
      id: "summarize-document",
      version: 1,
      instruction: "Summarize the following document in {{maxBullets}} bullets, focusing on {{focus}}.",
      variables: ["maxBullets", "focus"],
    });
    this.register({
      id: "summarize-document",
      version: 2,
      instruction: "Produce exactly {{maxBullets}} concise bullets that capture {{focus}} from the document. Do not add preamble.",
      variables: ["maxBullets", "focus"],
    });

    const { instruction, used } = this.render("summarize-document", {
      maxBullets: "3",
      focus: "actionable findings",
    });

    return {
      discipline: "Prompt Engineering",
      question: "How should this step be phrased?",
      answer: this.phrasingGuidance("summarize-document"),
      evidence: {
        templateId: used.id,
        version: used.version,
        renderedInstruction: instruction,
        note: "Each step is a single instruction string, versioned for reproducibility.",
      },
      ok: true,
    };
  }
}
