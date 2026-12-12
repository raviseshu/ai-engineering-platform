/**
 * Structured Output
 *
 * Core Unit of Work: Grammar & type constraints
 * Primary Question: How do we guarantee parseable, valid outputs?
 *
 * Constrains LLM output to a Zod schema, parsing and validating so downstream
 * code always receives typed, parseable data.
 */

import { z } from "zod";
import type { DisciplineName, DisciplineDemoResult } from "../types";

export interface StructuredOutputConfig<T> {
  schema: z.ZodType<T>;
  systemHint: string;
}

export class StructuredOutput<T> {
  private config: StructuredOutputConfig<T>;

  constructor(config: StructuredOutputConfig<T>) {
    this.config = config;
  }

  /** Build the instruction that tells the model to emit JSON matching the schema. */
  buildGrammarHint(): string {
    return `
Respond ONLY with a valid JSON object that conforms to this TypeScript/Zod schema:
${this.config.schema.toString()}
Do not include markdown fences, preamble, or explanation. Output raw JSON only.`.trim();
  }

  /** Parse and validate raw model text against the schema. */
  parse(rawText: string): { data: T; ok: boolean; error?: string } {
    const cleaned = rawText.replace(/```json\n?|```\n?/g, "").trim();
    let parsed: unknown;
    try {
      parsed = JSON.parse(cleaned);
    } catch (err) {
      return { data: null as unknown as T, ok: false, error: err instanceof Error ? err.message : "invalid JSON" };
    }
    const result = this.config.schema.safeParse(parsed);
    if (!result.success) {
      return { data: null as unknown as T, ok: false, error: result.error.message };
    }
    return { data: result.data, ok: true };
  }

  demo(): DisciplineDemoResult {
    const OutputSchema = z.object({
      answer: z.string(),
      confidence: z.number().min(0).max(1),
      citations: z.array(z.string()),
    });

    const engine = new StructuredOutput({ schema: OutputSchema, systemHint: "Evaluate claims." });
    const hint = engine.buildGrammarHint();

    const valid = `{"answer":"Yes","confidence":0.92,"citations":["doc-a","doc-b"]}`;
    const invalid = `The answer is yes, about 90 percent confident.`;

    const parsedValid = engine.parse(valid);
    const parsedInvalid = engine.parse(invalid);

    return {
      discipline: "Structured Output",
      question: "How do we guarantee parseable, valid outputs?",
      answer: "By constraining the model to a Zod grammar/schema and validating parsed output; invalid parses are rejected rather than passed downstream.",
      evidence: {
        grammarHint: hint.slice(0, 120) + "…",
        validParse: parsedValid.ok ? parsedValid.data : null,
        invalidParseOk: parsedInvalid.ok,
        invalidError: parsedInvalid.error,
      },
      ok: parsedValid.ok && !parsedInvalid.ok,
    };
  }
}
