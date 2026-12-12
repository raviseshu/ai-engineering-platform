/**
 * AI Engineering Platform Orchestrator
 *
 * Ties all 16 disciplines together in a single cohesive workflow and exposes
 * each discipline's demo result, answering its primary question.
 */

import type { DisciplineDemoResult, DisciplineName } from "../types";
import { DISCIPLINE_KNOWLEDGE } from "../knowledge/discipline-knowledge";
import { PromptEngineering } from "../disciplines/prompt-engineering";
import { ContextEngineering } from "../disciplines/context-engineering";
import { StructuredOutput } from "../disciplines/structured-output";
import { RagRetrieval } from "../disciplines/rag-retrieval";
import { MemoryEngineering } from "../disciplines/memory-engineering";
import { KnowledgeGraph } from "../disciplines/knowledge-graph";
import { HarnessEngineering } from "../disciplines/harness-engineering";
import { LoopOrchestration } from "../disciplines/loop-orchestration";
import { ToolProtocol } from "../disciplines/tool-protocol";
import { MultiAgentSystems } from "../disciplines/multi-agent";
import { EvalsEngineering } from "../disciplines/evals-engineering";
import { LlmopsObservability } from "../disciplines/llmops-observability";
import { GuardrailsSecurity } from "../disciplines/guardrails-security";
import { RoutingCascades } from "../disciplines/routing-cascades";
import { VoiceMultimodal } from "../disciplines/voice-multimodal";
import { AiUxGenUI } from "../disciplines/ai-ux-genui";
import { z } from "zod";

const ALL_DISCIPLINES: DisciplineName[] = [
  "Prompt Engineering",
  "Context Engineering",
  "Structured Output",
  "RAG / Retrieval",
  "Memory Engineering",
  "Knowledge Graph",
  "Harness Engineering",
  "Loop / Orchestration",
  "Tool & Protocol",
  "Multi-Agent Systems",
  "Evals Engineering",
  "LLMOps & Observability",
  "Guardrails & Security",
  "Routing & Cascades",
  "Voice & Multimodal",
  "AI UX / GenUI",
];

export class AIEngineeringPlatform {
  private prompt = new PromptEngineering();
  private context = new ContextEngineering();
  private memory = new MemoryEngineering();
  private kg = new KnowledgeGraph();
  private harness = new HarnessEngineering({
    maxToolCallsPerTurn: 5,
    blockedTools: ["rm", "format-disk"],
    requireApprovalFor: ["delete-record"],
  });
  private loop = new LoopOrchestration();
  private tools = new ToolProtocol();
  private agents = new MultiAgentSystems();
  private evals = new EvalsEngineering();
  private ops = new LlmopsObservability();
  private guardrails = new GuardrailsSecurity();
  private routing = new RoutingCascades({
    simpleQuery: "small",
    complexQuery: "medium",
    qualityThreshold: 0.85,
  });
  private voice = new VoiceMultimodal();
  private ux = new AiUxGenUI();

  private structured = new StructuredOutput<{ answer: string; confidence: number }>({
    schema: z.object({
      answer: z.string(),
      confidence: z.number().min(0).max(1),
    }),
    systemHint: "Answer concisely.",
  });

  private rag = new RagRetrieval();

  /** Run every discipline demo and return results keyed by discipline name. */
  async runAllDemos(): Promise<Record<DisciplineName, DisciplineDemoResult>> {
    const results: Partial<Record<DisciplineName, DisciplineDemoResult>> = {};

    results["Prompt Engineering"] = await this.prompt.demo();
    results["Context Engineering"] = await this.context.demo();
    results["Structured Output"] = await this.structured.demo();
    results["RAG / Retrieval"] = await this.ragDemo();
    results["Memory Engineering"] = await this.memory.demo();
    results["Knowledge Graph"] = await this.kg.demo();
    results["Harness Engineering"] = await this.harness.demo();
    results["Loop / Orchestration"] = await this.loopDemo();
    results["Tool & Protocol"] = await this.tools.demo();
    results["Multi-Agent Systems"] = await this.agents.demo();
    results["Evals Engineering"] = await this.evalsDemo();
    results["LLMOps & Observability"] = await this.ops.demo();
    results["Guardrails & Security"] = await this.guardrails.demo();
    results["Routing & Cascades"] = await this.routing.demo();
    results["Voice & Multimodal"] = await this.voice.demo();
    results["AI UX / GenUI"] = await this.ux.demo();

    // Attach complete knowledge + reasoning to every result.
    const enriched = {} as Record<DisciplineName, DisciplineDemoResult>;
    for (const name of ALL_DISCIPLINES) {
      const r = results[name]!;
      const k = DISCIPLINE_KNOWLEDGE[name];
      enriched[name] = {
        ...r,
        knowledge: k,
        reasoning: [
          k.rationale,
          `Architecture: ${k.architecture.join(" → ")}.`,
          `Key trade-off: ${k.tradeoffs[0]}.`,
          `Watch out for: ${k.failureModes[0]}.`,
          `Proof it works: ${k.metrics.join(", ")}.`,
        ],
      };
    }
    return enriched;
  }

  private async ragDemo(): Promise<DisciplineDemoResult> {
    this.rag.add({ id: "d1", content: "The capital of France is Paris.", metadata: { domain: "geography" } });
    this.rag.add({ id: "d2", content: "TypeScript is a statically typed superset of JavaScript.", metadata: { domain: "programming" } });
    this.rag.add({ id: "d3", content: "Photosynthesis converts light energy into chemical energy.", metadata: { domain: "biology" } });

    const result = this.rag.retrieve("TypeScript programming language type system", 3);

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

  private async loopDemo(): Promise<DisciplineDemoResult> {
    let flaky = 0;
    const result = await this.loop.run([
      { id: "fetch", run: async () => ({ ok: true, output: { n: 5 } }), maxRetries: 2 },
      {
        id: "process",
        run: async () => {
          flaky++;
          return flaky < 2 ? { ok: false, error: "transient" } : { ok: true, output: { done: true } };
        },
        maxRetries: 3,
      },
      { id: "fail", run: async () => ({ ok: false, error: "permanent" }), maxRetries: 1 },
    ]);
    return {
      discipline: "Loop / Orchestration",
      question: "When does the system act, retry, escalate, or stop?",
      answer: "The system acts on each step, retries transient failures up to maxRetries, escalates when retries are exhausted, and stops at completion or escalation.",
      evidence: { finalState: result.state, history: result.history },
      ok: result.state === "escalated",
    };
  }

  private async evalsDemo(): Promise<DisciplineDemoResult> {
    const run = await this.evals.runSuite(
      "suite-1",
      [
        { id: "c1", input: 2 + 2, expected: 4, output: 4 },
        { id: "c2", input: "hi".length, expected: 2, output: 2 },
        { id: "c3", input: 7 * 6, expected: 42, output: 41 },
      ],
      [
        {
          name: "exact",
          grade: (output: unknown, expected?: unknown) => {
            const pass = JSON.stringify(output) === JSON.stringify(expected);
            return { score: pass ? 1 : 0, pass, reason: pass ? "match" : "mismatch" };
          },
        },
      ],
    );
    return {
      discipline: "Evals Engineering",
      question: "How do we measure if a change improved reliability?",
      answer: "By running cases through graders to score trajectories and comparing pass rates across runs; reliability improved if pass rate rose.",
      evidence: {
        results: run.results,
        passRate: run.results.filter((r: { pass: boolean }) => r.pass).length / run.results.length,
      },
      ok: true,
    };
  }
}
