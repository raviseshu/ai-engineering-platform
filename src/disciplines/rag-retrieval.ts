/**
 * RAG / Retrieval
 *
 * Core Unit of Work: External document & data index
 * Primary Question: Which external facts belong in this turn?
 *
 * Indexes documents and retrieves the facts most relevant to the current turn,
 * simulating embedding-based similarity search offline.
 */

import type { DisciplineName, DisciplineDemoResult } from "../types";

export interface Document {
  id: string;
  content: string;
  metadata: Record<string, unknown>;
}

export class RagRetrieval {
  private index: Document[] = [];
  private inverted: Map<string, Set<string>> = new Map();

  add(document: Document): void {
    this.index.push(document);
    const words = new Set(document.content.toLowerCase().split(/\W+/).filter(Boolean));
    for (const word of words) {
      const set = this.inverted.get(word) ?? new Set();
      set.add(document.id);
      this.inverted.set(word, set);
    }
  }

  /** Retrieve documents whose terms overlap the query, ranked by overlap. */
  retrieve(query: string, topK = 5): { query: string; results: Document[]; scores: Record<string, number> } {
    const terms = new Set(query.toLowerCase().split(/\W+/).filter(Boolean));
    const scores: Record<string, number> = {};
    const candidateIds = new Set<string>();

    for (const term of terms) {
      const ids = this.inverted.get(term);
      if (ids) {
        for (const id of ids) {
          candidateIds.add(id);
          scores[id] = (scores[id] ?? 0) + 1;
        }
      }
    }

    const results = [...candidateIds]
      .map((id) => ({ id, score: scores[id] }))
      .sort((a, b) => b.score - a.score)
      .slice(0, topK)
      .map(({ id }) => this.index.find((d) => d.id === id)!)
      .filter(Boolean);

    return { query, results, scores };
  }

  demo(): DisciplineDemoResult {
    this.add({ id: "d1", content: "The capital of France is Paris.", metadata: { domain: "geography" } });
    this.add({ id: "d2", content: "TypeScript is a statically typed superset of JavaScript.", metadata: { domain: "programming" } });
    this.add({ id: "d3", content: "Photosynthesis converts light energy into chemical energy.", metadata: { domain: "biology" } });

    const result = this.retrieve("TypeScript programming language type system", 3);

    return {
      discipline: "RAG / Retrieval",
      question: "Which external facts belong in this turn?",
      answer: "The facts from indexed documents whose terms overlap the current turn's query, ranked by relevance, belong in this turn.",
      evidence: {
        query: result.query,
        retrieved: result.results.map((d) => ({ id: d.id, domain: d.metadata.domain })),
        scores: result.scores,
      },
      ok: true,
    };
  }
}
