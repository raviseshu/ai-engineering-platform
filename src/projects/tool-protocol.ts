/**
 * Project example — Tool & Protocol
 *
 * Project: "MCP server for a ticketing system"
 * Brief: expose four ticket capabilities to an agent over MCP without bloating
 *        its context, duplicating tickets on retry, or returning unbounded data.
 *
 * The server is a plain object with the same surface an MCP server exposes:
 * tools, resources and prompts, each described by JSON Schema.
 */

import {
  check,
  estimateTokens,
  methodology,
  type Methodology,
  type MethodologyOutcome,
  type ProjectExample,
} from "./types";

interface ToolDescriptor {
  name: string;
  description: string;
  inputSchema: {
    type: "object";
    properties: Record<string, { type: string; description: string }>;
    required: string[];
    additionalProperties: false;
  };
}

interface Ticket {
  id: string;
  subject: string;
  status: "open" | "closed";
  comments: Array<{ body: string; truncated: boolean }>;
}

type ToolErrorCode = "NOT_FOUND" | "INVALID_ARGUMENT" | "UPSTREAM_TIMEOUT";

interface ToolError {
  ok: false;
  error: { code: ToolErrorCode; message: string; retryable: boolean };
}

type ToolResponse = { ok: true; data: unknown } | ToolError;

const MAX_BODY_CHARS = 500;

const DESCRIPTORS: ToolDescriptor[] = [
  {
    name: "ticket.create",
    description: "Create a support ticket and return its id.",
    inputSchema: {
      type: "object",
      properties: {
        subject: { type: "string", description: "One-line summary." },
        requester: { type: "string", description: "Requester email." },
      },
      required: ["subject", "requester"],
      additionalProperties: false,
    },
  },
  {
    name: "ticket.get",
    description: "Fetch one ticket by id.",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string", description: "Ticket id such as T-1." } },
      required: ["id"],
      additionalProperties: false,
    },
  },
  {
    name: "ticket.search",
    description: "Search tickets by keyword, one page at a time.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Keyword to match." },
        cursor: { type: "string", description: "Opaque cursor from the previous page." },
      },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    name: "ticket.comment",
    description: "Append a comment to a ticket. Long bodies are truncated.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Ticket id." },
        body: { type: "string", description: "Comment text." },
      },
      required: ["id", "body"],
      additionalProperties: false,
    },
  },
];

class TicketingServer {
  private tickets = new Map<string, Ticket>();
  private sequence = 0;
  private idempotency = new Map<string, string>();
  private upstreamFailuresLeft: number;

  constructor(options: { upstreamFailures: number } = { upstreamFailures: 0 }) {
    this.upstreamFailuresLeft = options.upstreamFailures;
    for (let i = 1; i <= 5; i++) {
      this.tickets.set(`T-${i}`, { id: `T-${i}`, subject: `Printer jam ${i}`, status: "open", comments: [] });
    }
    this.sequence = 5;
  }

  /** The MCP surface: tools, resources, prompts. */
  listSurface(): { tools: string[]; resources: string[]; prompts: string[] } {
    return {
      tools: DESCRIPTORS.map((descriptor) => descriptor.name),
      resources: ["ticket://{id}"],
      prompts: ["triage-template"],
    };
  }

  /** Lazy discovery: only the descriptors matching the intent leave the server. */
  searchTools(intent: string): ToolDescriptor[] {
    const stopwords = new Set(["a", "an", "the", "to", "for", "of", "and", "please"]);
    const terms = intent
      .toLowerCase()
      .split(/\s+/)
      .filter((term) => term.length > 0 && !stopwords.has(term));
    return DESCRIPTORS.filter((descriptor) => {
      const text = `${descriptor.name} ${descriptor.description}`.toLowerCase();
      return terms.every((term) => text.includes(term));
    });
  }

  call(
    name: string,
    args: Record<string, unknown>,
    options: { idempotencyKey?: string } = {},
  ): ToolResponse {
    const descriptor = DESCRIPTORS.find((entry) => entry.name === name);
    if (!descriptor) {
      return { ok: false, error: { code: "INVALID_ARGUMENT", message: `unknown tool ${name}`, retryable: false } };
    }
    const missing = descriptor.inputSchema.required.filter((field) => args[field] === undefined);
    if (missing.length > 0) {
      return {
        ok: false,
        error: { code: "INVALID_ARGUMENT", message: `missing ${missing.join(", ")}`, retryable: false },
      };
    }

    if (name === "ticket.create") {
      const key = options.idempotencyKey;
      if (key && this.idempotency.has(key)) {
        const existing = this.idempotency.get(key)!;
        return { ok: true, data: { id: existing, replayed: true } };
      }
      const id = `T-${++this.sequence}`;
      this.tickets.set(id, { id, subject: String(args.subject), status: "open", comments: [] });
      if (key) this.idempotency.set(key, id);
      return { ok: true, data: { id, replayed: false } };
    }

    if (name === "ticket.get") {
      if (this.upstreamFailuresLeft > 0) {
        this.upstreamFailuresLeft--;
        return { ok: false, error: { code: "UPSTREAM_TIMEOUT", message: "ticket store timed out", retryable: true } };
      }
      const ticket = this.tickets.get(String(args.id));
      if (!ticket) {
        return { ok: false, error: { code: "NOT_FOUND", message: `no ticket ${args.id}`, retryable: false } };
      }
      return { ok: true, data: ticket };
    }

    if (name === "ticket.search") {
      const query = String(args.query).toLowerCase();
      const matches = [...this.tickets.values()].filter((ticket) =>
        ticket.subject.toLowerCase().includes(query),
      );
      const pageSize = 2;
      const offset = args.cursor ? Number(args.cursor) : 0;
      const page = matches.slice(offset, offset + pageSize);
      const nextOffset = offset + pageSize;
      return {
        ok: true,
        data: {
          items: page.map((ticket) => ({ id: ticket.id, subject: ticket.subject })),
          nextCursor: nextOffset < matches.length ? String(nextOffset) : undefined,
          total: matches.length,
        },
      };
    }

    // ticket.comment
    const ticket = this.tickets.get(String(args.id));
    if (!ticket) {
      return { ok: false, error: { code: "NOT_FOUND", message: `no ticket ${args.id}`, retryable: false } };
    }
    const body = String(args.body);
    const truncated = body.length > MAX_BODY_CHARS;
    ticket.comments.push({ body: truncated ? `${body.slice(0, MAX_BODY_CHARS)}…(truncated)` : body, truncated });
    return { ok: true, data: { id: ticket.id, comments: ticket.comments.length, truncated } };
  }

  ticketCount(): number {
    return this.tickets.size;
  }
}

/** Retry only what the error contract marks retryable. */
function callWithRetry(
  server: TicketingServer,
  name: string,
  args: Record<string, unknown>,
  maxAttempts = 3,
): { attempts: number; response: ToolResponse } {
  let response = server.call(name, args);
  let attempts = 1;
  while (!response.ok && response.error.retryable && attempts < maxAttempts) {
    response = server.call(name, args);
    attempts++;
  }
  return { attempts, response };
}

function run(): MethodologyOutcome[] {
  const outcomes: MethodologyOutcome[] = [];

  // 1. JSON-Schema tool descriptors.
  const wellFormed = DESCRIPTORS.every(
    (descriptor) =>
      descriptor.name.includes(".") &&
      descriptor.description.length > 10 &&
      descriptor.inputSchema.type === "object" &&
      descriptor.inputSchema.required.every((field) => field in descriptor.inputSchema.properties),
  );
  const createDescriptor = DESCRIPTORS.find((descriptor) => descriptor.name === "ticket.create")!;
  outcomes.push(
    check(
      "tool-descriptor",
      wellFormed && createDescriptor.inputSchema.required.join(",") === "subject,requester",
      {
        tools: DESCRIPTORS.length,
        requiredFields: createDescriptor.inputSchema.required,
        closedSchema: createDescriptor.inputSchema.additionalProperties === false,
        descriptorTokens: estimateTokens(JSON.stringify(createDescriptor)),
      },
      "Required fields are declared, so the client can validate before the call instead of learning from an error.",
    ),
  );

  // 2. The three MCP surfaces.
  const server = new TicketingServer();
  const surface = server.listSurface();
  outcomes.push(
    check(
      "mcp-surface",
      surface.tools.length === 4 && surface.resources.length === 1 && surface.prompts.length === 1,
      {
        surface,
        note: "Tools act, resources are addressable reads, prompts are reusable instructions.",
      },
      "Keeping reads on the resource surface stops the agent from spending a tool call to look something up.",
    ),
  );

  // 3. Lazy discovery instead of a full catalogue in context.
  const fullCatalogue = estimateTokens(JSON.stringify(DESCRIPTORS));
  const matched = server.searchTools("create a ticket");
  const matchedCatalogue = estimateTokens(JSON.stringify(matched));
  outcomes.push(
    check(
      "lazy-discovery",
      matched.length === 1 && matched[0].name === "ticket.create" && matchedCatalogue < fullCatalogue,
      {
        intent: "create a ticket",
        matched: matched.map((descriptor) => descriptor.name),
        catalogueTokens: fullCatalogue,
        matchedTokens: matchedCatalogue,
        savedTokens: fullCatalogue - matchedCatalogue,
      },
      "Discovery narrows the tool list per turn; the full catalogue never has to fit in the window.",
    ),
  );

  // 4. Idempotency: a retried create must not duplicate.
  const idempotent = new TicketingServer();
  const first = idempotent.call("ticket.create", { subject: "VPN down", requester: "priya@example.com" }, { idempotencyKey: "req-7f2" });
  const replay = idempotent.call("ticket.create", { subject: "VPN down", requester: "priya@example.com" }, { idempotencyKey: "req-7f2" });
  const firstId = first.ok ? (first.data as { id: string }).id : undefined;
  const replayData = replay.ok ? (replay.data as { id: string; replayed: boolean }) : undefined;
  outcomes.push(
    check(
      "idempotency",
      firstId === replayData?.id && replayData?.replayed === true && idempotent.ticketCount() === 6,
      {
        idempotencyKey: "req-7f2",
        firstCall: first,
        replay,
        ticketsAfterTwoCalls: idempotent.ticketCount(),
        ticketsBefore: 5,
      },
      "The key makes the retry safe, which is what allows the client to retry a create at all.",
    ),
  );

  // 5. Pagination and truncation.
  const paged = new TicketingServer();
  const page1 = paged.call("ticket.search", { query: "printer" });
  const page1Data = page1.ok ? (page1.data as { items: unknown[]; nextCursor?: string; total: number }) : undefined;
  const page2 = paged.call("ticket.search", { query: "printer", cursor: page1Data?.nextCursor });
  const page2Data = page2.ok ? (page2.data as { items: unknown[]; nextCursor?: string }) : undefined;
  const page3 = paged.call("ticket.search", { query: "printer", cursor: page2Data?.nextCursor });
  const page3Data = page3.ok ? (page3.data as { items: unknown[]; nextCursor?: string }) : undefined;
  const longBody = "x".repeat(4000);
  const comment = paged.call("ticket.comment", { id: "T-1", body: longBody });
  const commentData = comment.ok ? (comment.data as { truncated: boolean; comments: number }) : undefined;
  const stored = paged.call("ticket.get", { id: "T-1" });
  const storedBody = stored.ok ? (stored.data as Ticket).comments[0].body : "";
  outcomes.push(
    check(
      "pagination-truncation",
      page1Data?.items.length === 2 &&
        page1Data.nextCursor === "2" &&
        page2Data?.items.length === 2 &&
        page3Data?.items.length === 1 &&
        page3Data.nextCursor === undefined &&
        commentData?.truncated === true &&
        storedBody.length <= MAX_BODY_CHARS + 12,
      {
        page1: { items: page1Data?.items.length, nextCursor: page1Data?.nextCursor, total: page1Data?.total },
        page2: { items: page2Data?.items.length, nextCursor: page2Data?.nextCursor },
        page3: { items: page3Data?.items.length, nextCursor: page3Data?.nextCursor },
        truncation: { requestedChars: longBody.length, storedChars: storedBody.length, truncated: commentData?.truncated },
      },
      "One page and one truncated body per call: the response size is bounded by the protocol, not by the data.",
    ),
  );

  // 6. Error contract: retryable versus permanent.
  const flaky = new TicketingServer({ upstreamFailures: 2 });
  const transient = callWithRetry(flaky, "ticket.get", { id: "T-1" });
  const permanent = callWithRetry(flaky, "ticket.get", { id: "T-999" });
  const invalid = flaky.call("ticket.create", { subject: "no requester" });
  outcomes.push(
    check(
      "error-contract",
      transient.attempts === 3 &&
        transient.response.ok &&
        permanent.attempts === 1 &&
        !permanent.response.ok &&
        !invalid.ok &&
        invalid.error.code === "INVALID_ARGUMENT",
      {
        transient: { attempts: transient.attempts, ok: transient.response.ok },
        permanent: { attempts: permanent.attempts, error: permanent.response.ok ? null : permanent.response.error },
        invalidArguments: invalid.ok ? null : invalid.error,
        retryPolicy: "retry only when error.retryable is true",
      },
      "A typed error with a retryable flag turns retry logic into a lookup instead of a guess.",
    ),
  );

  return outcomes;
}

export const toolProtocolProject: ProjectExample = {
  id: "mcp-ticketing-server",
  discipline: "Tool & Protocol",
  title: "MCP server for a ticketing system",
  brief:
    "Expose four ticket capabilities to an agent over MCP without bloating its context, duplicating tickets on retry, or returning unbounded data.",
  deliverables: [
    "Four JSON-Schema tool descriptors plus a tools/resources/prompts surface",
    "Intent-based discovery that ships one descriptor instead of the catalogue",
    "Idempotency keys, cursor pagination, body truncation and a typed error contract",
  ],
  methodologies: [
    methodology(
      "tool-descriptor",
      "JSON-Schema tool descriptors",
      "Describe every tool with a name, a description and a closed input schema with required fields.",
      "Any capability exposed to a model.",
      "Verbose descriptions eat the context budget on every turn they are loaded.",
    ),
    methodology(
      "mcp-surface",
      "Tools, resources and prompts",
      "Separate acting (tools), addressable reads (resources) and reusable instructions (prompts).",
      "MCP servers and any capability set shared across clients.",
      "Three surfaces mean three places to keep permissioned and documented.",
    ),
    methodology(
      "lazy-discovery",
      "Discovery and lazy loading",
      "Ship only the descriptors that match the current intent, fetched on demand.",
      "Large tool catalogues where a turn needs one or two tools.",
      "A bad intent match hides the tool the turn actually needed.",
    ),
    methodology(
      "idempotency",
      "Idempotency keys",
      "Accept a caller-supplied key and return the original result on replay.",
      "Create and charge operations that a client may retry.",
      "The server must store keys, and key expiry becomes a correctness question.",
    ),
    methodology(
      "pagination-truncation",
      "Pagination and truncation",
      "Page large result sets with cursors and cap the size of any single field.",
      "Search results, logs and comment bodies.",
      "Truncation loses information, so the response has to say it happened.",
    ),
    methodology(
      "error-contract",
      "Typed error contract",
      "Return a code, a message and a retryable flag for every failure.",
      "Any tool call a client may retry automatically.",
      "Codes become an API surface: renaming one breaks every client's retry policy.",
    ),
  ],
  run,
};
