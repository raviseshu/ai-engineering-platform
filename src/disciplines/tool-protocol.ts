/**
 * Tool & Protocol
 *
 * Core Unit of Work: APIs, MCP servers, tool registries
 * Primary Question: How are capabilities exposed without bloating context?
 *
 * A tool registry that stores capability metadata separately from the full
 * implementation, exposing only concise descriptions to the model context.
 */

import type { DisciplineName, DisciplineDemoResult } from "../types";

export interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  server: string; // e.g. MCP server name or API base
}

export interface ToolCall {
  name: string;
  arguments: Record<string, unknown>;
}

export interface ToolResponse {
  ok: boolean;
  data?: unknown;
  error?: string;
}

export class ToolProtocol {
  private registry = new Map<string, ToolDefinition>();
  private implementations = new Map<string, (args: Record<string, unknown>) => Promise<ToolResponse>>();

  register(def: ToolDefinition, impl: (args: Record<string, unknown>) => Promise<ToolResponse>): void {
    this.registry.set(def.name, def);
    this.implementations.set(def.name, impl);
  }

  /** Concise context-safe listing of tool names + descriptions only. */
  listForContext(): Array<{ name: string; description: string }> {
    return [...this.registry.values()].map((d) => ({ name: d.name, description: d.description }));
  }

  async call(toolCall: ToolCall): Promise<ToolResponse> {
    const def = this.registry.get(toolCall.name);
    if (!def) return { ok: false, error: `Unknown tool: ${toolCall.name}` };
    const impl = this.implementations.get(toolCall.name);
    if (!impl) return { ok: false, error: `No implementation for: ${toolCall.name}` };
    return impl(toolCall.arguments);
  }

  async demo(): Promise<DisciplineDemoResult> {
    this.register(
      {
        name: "search-docs",
        description: "Search indexed documentation for a query.",
        inputSchema: { query: { type: "string" } },
        server: "mcp://docs-server",
      },
      async (args) => ({ ok: true, data: [{ title: "RAG guide", snippet: `results for ${args.query}` }] }),
    );
    this.register(
      {
        name: "create-ticket",
        description: "Create a support ticket with a title and body.",
        inputSchema: { title: { type: "string" }, body: { type: "string" } },
        server: "api://tickets.example.com",
      },
      async (args) => ({ ok: true, data: { ticketId: "TK-100", title: args.title } }),
    );

    const contextListing = this.listForContext();
    const response = await this.call({ name: "search-docs", arguments: { query: "authentication" } });

    return {
      discipline: "Tool & Protocol",
      question: "How are capabilities exposed without bloating context?",
      answer: "Capabilities are registered with full schemas but exposed to context as concise name+description listings; full schemas live in the registry, not the prompt.",
      evidence: {
        contextListing,
        registeredCount: this.registry.size,
        callResponse: response,
      },
      ok: response.ok,
    };
  }
}
