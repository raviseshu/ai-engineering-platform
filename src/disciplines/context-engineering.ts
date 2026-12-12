/**
 * Context Engineering
 *
 * Core Unit of Work: Active token window per turn
 * Primary Question: What information should the model see right now?
 *
 * Selects and compresses the most relevant context within a per-turn token
 * budget, so the model sees only what belongs in this turn.
 */

import type { DisciplineName, DisciplineDemoResult } from "../types";

export interface ContextItem {
  id: string;
  text: string;
  tokens: number;
  relevance: number; // 0..1
  source: string;
}

export class ContextEngineering {
  private budget: number;

  constructor(budgetTokens = 4000) {
    this.budget = budgetTokens;
  }

  setBudget(tokens: number): void {
    this.budget = tokens;
  }

  /** Select items that fit within the token budget, ordered by relevance. */
  select(items: ContextItem[]): { selected: ContextItem[]; dropped: ContextItem[]; totalTokens: number } {
    const sorted = [...items].sort((a, b) => b.relevance - a.relevance);
    const selected: ContextItem[] = [];
    const dropped: ContextItem[] = [];
    let totalTokens = 0;

    for (const item of sorted) {
      if (totalTokens + item.tokens <= this.budget) {
        selected.push(item);
        totalTokens += item.tokens;
      } else {
        dropped.push(item);
      }
    }

    return { selected, dropped, totalTokens };
  }

  /** Compress an item's text to fit remaining tokens (naive truncation). */
  compress(item: ContextItem, maxTokens: number): ContextItem {
    const words = item.text.split(/\s+/);
    const kept = words.slice(0, maxTokens * 4); // ~4 chars per token
    return { ...item, text: kept.join(" ") + (kept.length < words.length ? " …" : ""), tokens: Math.min(item.tokens, maxTokens) };
  }

  demo(): DisciplineDemoResult {
    const items: ContextItem[] = [
      { id: "c1", text: "The user prefers TypeScript and strict mode.", tokens: 12, relevance: 0.9, source: "user-profile" },
      { id: "c2", text: "Previous turn discussed RAG retrieval strategy.", tokens: 10, relevance: 0.7, source: "conversation-history" },
      { id: "c3", text: "Irrelevant newsletter about gardening tips for spring.", tokens: 14, relevance: 0.1, source: "external-feed" },
      { id: "c4", text: "API endpoint /api/v1/search returns JSON results.", tokens: 13, relevance: 0.6, source: "docs" },
    ];

    const result = this.select(items);

    return {
      discipline: "Context Engineering",
      question: "What information should the model see right now?",
      answer: "The model should see the highest-relevance items that fit within the active per-turn token budget; lower-relevance items are dropped or compressed.",
      evidence: {
        budgetTokens: this.budget,
        selected: result.selected.map((i) => ({ id: i.id, relevance: i.relevance })),
        dropped: result.dropped.map((i) => ({ id: i.id, relevance: i.relevance })),
        totalTokens: result.totalTokens,
      },
      ok: true,
    };
  }
}
