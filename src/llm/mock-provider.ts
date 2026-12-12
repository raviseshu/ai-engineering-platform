/**
 * Mock LLM provider.
 *
 * Provides deterministic, offline-simulated LLM responses so the platform can
 * be run and verified without any external API keys. Each discipline can swap
 * this for a real provider (OpenAI, Anthropic, Azure, etc.) by implementing
 * the same `LLMProvider` interface.
 */

import type { LLMResponse } from "../types";

export interface LLMProvider {
  complete(prompt: string, options?: { model?: string; temperature?: number }): Promise<LLMResponse>;
}

const MODELS = {
  small: "gpt-4o-mini",
  medium: "gpt-4o",
  large: "gpt-4o",
} as const;

function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

export class MockLLMProvider implements LLMProvider {
  private model: string;

  constructor(model = MODELS.medium) {
    this.model = model;
  }

  async complete(prompt: string, options?: { model?: string; temperature?: number }): Promise<LLMResponse> {
    const model = options?.model ?? this.model;
    const tokensIn = estimateTokens(prompt);
    // Simulate a deterministic response derived from the prompt hash.
    const seed = prompt.length % 97;
    const text = this.simulateResponse(prompt, seed);
    const tokensOut = estimateTokens(text);
    const latencyMs = model === MODELS.small ? 300 : model === MODELS.medium ? 700 : 1200;
    const costUsd = ((tokensIn * 0.00015 + tokensOut * 0.0006) / 1e6).toFixed(6);
    return {
      text,
      model,
      tokensIn,
      tokensOut,
      latencyMs,
      costUsd: Number(costUsd),
    };
  }

  private simulateResponse(prompt: string, seed: number): string {
    const lower = prompt.toLowerCase();
    if (lower.includes("summarize")) {
      return `Summary (seed ${seed}): The source material covers the key points requested. It is structured for clarity and supports downstream retrieval and memory use cases.`;
    }
    if (lower.includes("code") || lower.includes("implement")) {
      return `// Generated code (seed ${seed})\n// This is a simulated implementation.\nfunction handleRequest(input: unknown): unknown {\n  return { status: "ok", input };\n}\n`;
    }
    if (lower.includes("route") || lower.includes("model")) {
      return `route: ${seed % 2 === 0 ? "small" : "medium"}\nreason: quality-per-dollar tradeoff for this turn.`;
    }
    if (lower.includes("guardrail") || lower.includes("unsafe") || lower.includes("injection")) {
      return `decision: ${seed % 3 === 0 ? "BLOCK" : "ALLOW"}\nreason: policy evaluation complete.`;
    }
    if (lower.includes("eval") || lower.includes("grade") || lower.includes("score")) {
      return `score: ${(0.7 + (seed % 30) / 100).toFixed(2)}\nreason: meets acceptance criteria with minor gaps.`;
    }
    return `Simulated completion (seed ${seed}) for: "${prompt.slice(0, 60)}..."`;
  }
}
