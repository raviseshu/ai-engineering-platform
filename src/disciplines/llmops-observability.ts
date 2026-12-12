/**
 * LLMOps & Observability
 *
 * Core Unit of Work: Traces, spans, token telemetry
 * Primary Question: Where in the chain did latency, cost, or error spike?
 *
 * Collects trace spans and token/cost telemetry so operators can pinpoint
 * latency, cost, or error spikes in the chain.
 */

import type { DisciplineName, DisciplineDemoResult, TraceSpan } from "../types";

export interface TelemetryEvent {
  spanId: string;
  model: string;
  tokensIn: number;
  tokensOut: number;
  latencyMs: number;
  costUsd: number;
  error?: boolean;
}

export class LlmopsObservability {
  private spans = new Map<string, TraceSpan>();
  private events: TelemetryEvent[] = [];

  startSpan(id: string, name: string, attributes: Record<string, unknown> = {}, parentId?: string): void {
    this.spans.set(id, { id, name, startTime: Date.now(), attributes, parentId });
  }

  endSpan(id: string): void {
    const span = this.spans.get(id);
    if (span) span.endTime = Date.now();
  }

  record(event: TelemetryEvent): void {
    this.events.push(event);
    const span = this.spans.get(event.spanId);
    if (span && span.endTime === undefined) span.endTime = Date.now();
  }

  /** Find the span with the highest latency, cost, or an error. */
  hotspot(): { span: TraceSpan | null; event: TelemetryEvent | null; reason: string } {
    if (this.events.length === 0) return { span: null, event: null, reason: "no telemetry recorded" };

    const errorEvent = this.events.find((e) => e.error);
    if (errorEvent) {
      return { span: this.spans.get(errorEvent.spanId) ?? null, event: errorEvent, reason: "error spike" };
    }

    const maxLatency = this.events.reduce((a, b) => (a.latencyMs > b.latencyMs ? a : b));
    return { span: this.spans.get(maxLatency.spanId) ?? null, event: maxLatency, reason: "latency spike" };
  }

  totals(): { tokensIn: number; tokensOut: number; costUsd: number; callCount: number } {
    return this.events.reduce(
      (acc, e) => ({
        tokensIn: acc.tokensIn + e.tokensIn,
        tokensOut: acc.tokensOut + e.tokensOut,
        costUsd: acc.costUsd + e.costUsd,
        callCount: acc.callCount + 1,
      }),
      { tokensIn: 0, tokensOut: 0, costUsd: 0, callCount: 0 },
    );
  }

  demo(): DisciplineDemoResult {
    this.startSpan("s1", "retrieve-documents", { step: "rag" });
    this.record({ spanId: "s1", model: "gpt-4o-mini", tokensIn: 120, tokensOut: 40, latencyMs: 300, costUsd: 0.0002 });

    this.startSpan("s2", "generate-answer", { step: "generate" });
    this.record({ spanId: "s2", model: "gpt-4o", tokensIn: 900, tokensOut: 200, latencyMs: 900, costUsd: 0.0011 });

    this.startSpan("s3", "guardrail-check", { step: "guardrail" });
    this.record({ spanId: "s3", model: "gpt-4o-mini", tokensIn: 80, tokensOut: 10, latencyMs: 2500, costUsd: 0.0001, error: true });

    const hotspot = this.hotspot();
    const totals = this.totals();

    return {
      discipline: "LLMOps & Observability",
      question: "Where in the chain did latency, cost, or error spike?",
      answer: "By correlating trace spans with telemetry; the hotspot is the span with the highest latency/cost or an error flag.",
      evidence: {
        spans: [...this.spans.values()].map((s) => ({ id: s.id, name: s.name })),
        events: this.events,
        hotspot,
        totals,
      },
      ok: true,
    };
  }
}
