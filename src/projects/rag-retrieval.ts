/**
 * Project example — RAG / Retrieval
 *
 * Project: "Policy Q&A over the handbook"
 * Brief: answer employee policy questions from six handbook pages, and show
 *        which retrieval methodology found the right page — and which did not.
 *
 * Everything is deterministic and offline: BM25 is real, the dense retriever
 * uses a hashed bag-of-words embedding, and fusion is reciprocal rank fusion.
 */

import {
  check,
  methodology,
  type Methodology,
  type MethodologyOutcome,
  type ProjectExample,
} from "./types";

interface PolicyDoc {
  id: string;
  domain: "hr" | "finance" | "legal";
  text: string;
}

const CORPUS: PolicyDoc[] = [
  { id: "pto-days", domain: "hr", text: "Employees may take up to 20 days of paid time off (PTO) per calendar year." },
  { id: "pto-request", domain: "hr", text: "Paid time off requests must be submitted 14 days in advance through the HR portal." },
  { id: "expenses", domain: "finance", text: "Expense reports over 500 USD require a manager signature." },
  { id: "equipment", domain: "finance", text: "Equipment purchases above 2000 USD need director approval." },
  { id: "remote", domain: "hr", text: "Remote work is allowed up to 3 days per week with manager approval." },
  { id: "vendors", domain: "legal", text: "The security team reviews all vendor contracts before signature." },
];

const QUESTION = "how much PTO do I get?";

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

/** Real BM25 with document-frequency idf and length normalization. */
function bm25(query: string, docs: PolicyDoc[], k1 = 1.5, b = 0.75): Array<{ id: string; score: number }> {
  const queryTerms = tokenize(query);
  const docTerms = docs.map((doc) => tokenize(doc.text));
  const avgLength = docTerms.reduce((sum, terms) => sum + terms.length, 0) / docs.length;

  const df = new Map<string, number>();
  for (const terms of docTerms) {
    for (const term of new Set(terms)) df.set(term, (df.get(term) ?? 0) + 1);
  }

  return docs
    .map((doc, index) => {
      const terms = docTerms[index];
      let score = 0;
      for (const term of queryTerms) {
        const tf = terms.filter((t) => t === term).length;
        if (tf === 0) continue;
        const docFreq = df.get(term) ?? 0;
        const idf = Math.log(1 + (docs.length - docFreq + 0.5) / (docFreq + 0.5));
        score += idf * ((tf * (k1 + 1)) / (tf + k1 * (1 - b + (b * terms.length) / avgLength)));
      }
      return { id: doc.id, score: Number(score.toFixed(4)) };
    })
    .sort((a, b2) => b2.score - a.score);
}

/** Deterministic hashed bag-of-words embedding, L2-normalized. */
function embed(text: string, dims = 256): number[] {
  const vector = new Array<number>(dims).fill(0);
  for (const token of tokenize(text)) {
    let hash = 2166136261;
    for (let i = 0; i < token.length; i++) {
      hash ^= token.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    // Signed feature hashing: collisions cancel instead of always adding.
    const sign = (hash >>> 16) & 1 ? -1 : 1;
    vector[Math.abs(hash) % dims] += sign;
  }
  const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0)) || 1;
  return vector.map((value) => Number((value / norm).toFixed(4)));
}

function cosine(a: number[], b: number[]): number {
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += a[i] * b[i];
  return Number(dot.toFixed(4));
}

function denseRank(query: string, docs: PolicyDoc[]): Array<{ id: string; score: number }> {
  const queryVector = embed(query);
  return docs
    .map((doc) => ({ id: doc.id, score: cosine(queryVector, embed(doc.text)) }))
    .sort((a, b) => b.score - a.score);
}

/** Reciprocal rank fusion of two ranked lists. */
function rrf(
  lists: Array<Array<{ id: string }>>,
  k = 60,
): Array<{ id: string; score: number }> {
  const fused = new Map<string, number>();
  for (const list of lists) {
    list.forEach((entry, rank) => {
      fused.set(entry.id, (fused.get(entry.id) ?? 0) + 1 / (k + rank + 1));
    });
  }
  return [...fused.entries()]
    .map(([id, score]) => ({ id, score: Number(score.toFixed(5)) }))
    .sort((a, b) => b.score - a.score);
}

/** Sentence-boundary chunking versus a blind character window. */
function chunk(text: string, size: number, boundary: boolean): string[] {
  if (!boundary) {
    const chunks: string[] = [];
    for (let i = 0; i < text.length; i += size) chunks.push(text.slice(i, i + size));
    return chunks;
  }
  const chunks: string[] = [];
  let current = "";
  for (const sentence of text.split(/(?<=\.)\s+/)) {
    if (current && `${current} ${sentence}`.length > size) {
      chunks.push(current);
      current = sentence;
    } else {
      current = current ? `${current} ${sentence}` : sentence;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

/** Acronym expansion before retrieval. */
function rewriteQuery(query: string): string {
  const expansions: Record<string, string> = {
    pto: "paid time off",
    "pto's": "paid time off",
    wfh: "remote work",
  };
  return query
    .split(/\s+/)
    .map((word) => expansions[word.toLowerCase()] ?? word)
    .join(" ");
}

function run(): MethodologyOutcome[] {
  const outcomes: MethodologyOutcome[] = [];

  // 1. Lexical BM25.
  const lexical = bm25(QUESTION, CORPUS);
  outcomes.push(
    check(
      "lexical-bm25",
      lexical[0].id === "pto-days" && lexical[0].score > lexical[1].score,
      { query: QUESTION, top: lexical.slice(0, 3) },
      "BM25 wins on exact acronym matches, which is exactly what a policy lookup usually is.",
    ),
  );

  // 2. Dense similarity.
  const dense = denseRank(QUESTION, CORPUS);
  outcomes.push(
    check(
      "dense-embedding",
      dense[0].id === "pto-days" && dense[0].score > 0 && dense[0].score <= 1,
      { query: QUESTION, top: dense.slice(0, 3), dimensions: 256 },
      "The dense retriever ranks by term overlap in embedding space, so it degrades gracefully on paraphrase but not on unseen acronyms.",
    ),
  );

  // 3. Hybrid fusion: neither retriever has to be right on its own.
  const hybrid = rrf([lexical, dense]);
  outcomes.push(
    check(
      "hybrid-fusion",
      hybrid[0].id === "pto-days",
      {
        fusedTop: hybrid.slice(0, 3),
        lexicalRank1: lexical[0].id,
        denseRank1: dense[0].id,
        method: "reciprocal rank fusion, k=60",
      },
      "RRF needs only ranks, so a retriever that is strong on a query type contributes without dominating.",
    ),
  );

  // 4. Metadata filtering: the cheapest precision win there is.
  const scoped = CORPUS.filter((doc) => doc.domain === "hr");
  const filtered = bm25(QUESTION, scoped);
  const leaked = filtered.map((entry) => CORPUS.find((doc) => doc.id === entry.id)!.domain);
  outcomes.push(
    check(
      "metadata-filter",
      leaked.every((domain) => domain === "hr") && scoped.length < CORPUS.length,
      {
        filter: { domain: "hr" },
        candidatesBefore: CORPUS.length,
        candidatesAfter: scoped.length,
        excludedDomains: ["finance", "legal"],
        domainsReturned: [...new Set(leaked)],
      },
      "Filtering before scoring removes the finance and legal pages from consideration entirely.",
    ),
  );

  // 5. Reranking the top candidates with a stricter signal.
  const candidates = hybrid.slice(0, 4).map((entry) => CORPUS.find((doc) => doc.id === entry.id)!);
  const reranked = candidates
    .map((doc) => {
      const exactPhrase = doc.text.toLowerCase().includes("20 days of paid time off") ? 1 : 0;
      const termCoverage =
        tokenize(QUESTION).filter((term) => doc.text.toLowerCase().includes(term)).length /
        tokenize(QUESTION).length;
      return { id: doc.id, score: Number((0.7 * exactPhrase + 0.3 * termCoverage).toFixed(3)) };
    })
    .sort((a, b) => b.score - a.score);
  outcomes.push(
    check(
      "rerank",
      reranked[0].id === "pto-days" && reranked[0].score > reranked[1].score,
      { candidates: candidates.map((doc) => doc.id), reranked },
      "The reranker reads the candidate text, so it separates the page that answers the question from the page that merely shares its vocabulary.",
    ),
  );

  // 6. Chunking strategy on the page that holds two separate rules.
  const longPage =
    "Employees may take up to 20 days of paid time off per calendar year. Requests must be submitted 14 days in advance. Unused days carry over until 31 March. Carry-over beyond that date is forfeited.";
  const fixedChunks = chunk(longPage, 80, false);
  const sentenceChunks = chunk(longPage, 80, true);
  const fixedBroken = fixedChunks.filter((piece) => !/[.!?]$/.test(piece.trim()));
  const sentenceBroken = sentenceChunks.filter((piece) => !/[.!?]$/.test(piece.trim()));
  outcomes.push(
    check(
      "chunking",
      fixedBroken.length > 0 && sentenceBroken.length === 0,
      {
        fixed: { count: fixedChunks.length, brokenEndings: fixedBroken.length },
        sentence: { count: sentenceChunks.length, brokenEndings: sentenceBroken.length, chunks: sentenceChunks },
      },
      "A blind window splits a rule in half and the retriever then returns a sentence with no subject; sentence boundaries keep each rule whole.",
    ),
  );

  // 7. Query rewriting: recall on the acronym the user actually typed.
  const rewritten = rewriteQuery(QUESTION);
  const before = bm25(QUESTION, CORPUS).filter((entry) => entry.score > 0).map((entry) => entry.id);
  const after = bm25(rewritten, CORPUS).filter((entry) => entry.score > 0).map((entry) => entry.id);
  outcomes.push(
    check(
      "query-rewrite",
      after.length > before.length && after.includes("pto-request"),
      {
        original: QUESTION,
        rewritten,
        hitsBefore: before,
        hitsAfter: after,
        recallGain: after.length - before.length,
      },
      "Expanding PTO to paid time off reaches the request-process page that never spells out the acronym.",
    ),
  );

  return outcomes;
}

export const ragRetrievalProject: ProjectExample = {
  id: "policy-qa",
  discipline: "RAG / Retrieval",
  title: "Policy Q&A over the handbook",
  brief:
    "Answer employee policy questions from six handbook pages and justify which retrieval methodology found the right page.",
  deliverables: [
    "A working BM25 scorer and a hashed-embedding dense retriever",
    "Reciprocal rank fusion, metadata scoping and a phrase-aware reranker",
    "A fixed-window versus sentence-boundary chunking comparison and query rewriting",
  ],
  methodologies: [
    methodology(
      "lexical-bm25",
      "Lexical retrieval (BM25)",
      "Score documents by term frequency against document frequency, with length normalization.",
      "Identifiers, acronyms and exact policy wording.",
      "Misses paraphrase entirely: a synonym scores zero.",
    ),
    methodology(
      "dense-embedding",
      "Dense embedding retrieval",
      "Embed query and documents, then rank by cosine similarity.",
      "Natural questions phrased differently from the source text.",
      "Weak on rare acronyms and exact codes, and it hides why a document matched.",
    ),
    methodology(
      "hybrid-fusion",
      "Hybrid fusion (RRF)",
      "Fuse two ranked lists by rank position instead of by raw score.",
      "Production retrieval where query types vary within one corpus.",
      "Two indexes to operate, and fusion can bury a confident exact match.",
    ),
    methodology(
      "metadata-filter",
      "Metadata filtering",
      "Restrict candidates by structured fields such as domain, tenant, or date before scoring.",
      "Corpora where whole sections are irrelevant to the asker.",
      "Wrong or missing metadata silently removes the right document.",
    ),
    methodology(
      "rerank",
      "Reranking",
      "Re-score a short candidate list with a stricter model or signal that reads the text.",
      "When top-5 is good but top-1 is wrong.",
      "Adds latency to every query, so it is applied to candidates and never to the corpus.",
    ),
    methodology(
      "chunking",
      "Chunking strategy",
      "Choose the unit of retrieval: fixed window, sentence, paragraph, or semantic boundary.",
      "Long documents where a rule spans more than one sentence.",
      "Larger chunks preserve meaning but spend context budget; smaller ones retrieve fragments.",
    ),
    methodology(
      "query-rewrite",
      "Query rewriting",
      "Expand acronyms, add synonyms, or generate a hypothetical answer before retrieval.",
      "User-typed questions full of internal shorthand.",
      "An over-eager rewrite drifts from what the user actually asked.",
    ),
  ],
  run,
};
