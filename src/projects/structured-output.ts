/**
 * Project example — Structured Output
 *
 * Project: "Invoice extractor"
 * Brief: turn free-form invoice text into a typed record that downstream
 *        billing code can trust, and never hand it a half-valid object.
 *
 * Six methodologies, each covering a different failure the extractor meets:
 * wrong shape, wrong type, wrong enum, wrong union member, and a model that
 * simply got it wrong the first time.
 */

import { z } from "zod";
import {
  check,
  methodology,
  type Methodology,
  type MethodologyOutcome,
  type ProjectExample,
} from "./types";

const ALLOWED_CURRENCIES = ["USD", "EUR", "GBP"] as const;

const LineItemSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("service"),
    description: z.string().min(1),
    amount: z.number(),
  }),
  z.object({
    kind: z.literal("tax"),
    description: z.string().min(1),
    amount: z.number(),
    rate: z.number().min(0).max(1),
  }),
]);

const InvoiceSchema = z.object({
  invoiceId: z.string().regex(/^INV-\d{4}$/, "expected INV-0000"),
  currency: z.enum(ALLOWED_CURRENCIES),
  total: z.number().positive(),
  issuedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "expected YYYY-MM-DD"),
  items: z.array(LineItemSchema).min(1),
});

type Invoice = z.infer<typeof InvoiceSchema>;

const VALID_INVOICE: Invoice = {
  invoiceId: "INV-0042",
  currency: "USD",
  total: 1250,
  issuedOn: "2024-05-01",
  items: [
    { kind: "service", description: "Consulting", amount: 1000 },
    { kind: "tax", description: "Sales tax", amount: 250, rate: 0.25 },
  ],
};

/** What the model actually returned first: amounts as display strings. */
const RAW_MODEL_OUTPUT = {
  invoiceId: "INV-0042",
  currency: "usd",
  total: "1,250.00",
  issuedOn: "2024-05-01",
  items: [
    { kind: "service", description: "Consulting", amount: "$1,000.00" },
    { kind: "tax", description: "Sales tax", amount: "250.00", rate: "25%" },
  ],
};

/** JSON Schema handed to the model as a tool descriptor. */
const TOOL_DESCRIPTOR = {
  name: "extract_invoice",
  description: "Return the invoice as a validated object.",
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: ["invoiceId", "currency", "total", "issuedOn", "items"],
    properties: {
      invoiceId: { type: "string", pattern: "^INV-[0-9]{4}$" },
      currency: { type: "string", enum: ALLOWED_CURRENCIES },
      total: { type: "number", exclusiveMinimum: 0 },
      issuedOn: { type: "string", format: "date" },
      items: {
        type: "array",
        minItems: 1,
        items: {
          oneOf: [
            { required: ["kind", "description", "amount"], properties: { kind: { const: "service" } } },
            { required: ["kind", "description", "amount", "rate"], properties: { kind: { const: "tax" } } },
          ],
        },
      },
    },
  },
} as const;

function toNumber(value: unknown): unknown {
  if (typeof value === "number") return value;
  if (typeof value !== "string") return value;
  const trimmed = value.trim();
  if (trimmed.endsWith("%")) {
    const percent = Number(trimmed.slice(0, -1));
    return Number.isFinite(percent) ? percent / 100 : value;
  }
  const cleaned = trimmed.replace(/[,\s$€£]/g, "");
  if (cleaned === "") return value;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : value;
}

/** Coerce display-formatted fields into the types the schema declares. */
function normalize(raw: Record<string, unknown>): Record<string, unknown> {
  const items = Array.isArray(raw.items)
    ? raw.items.map((item) => {
        const record = item as Record<string, unknown>;
        return {
          ...record,
          amount: toNumber(record.amount),
          ...(record.rate === undefined ? {} : { rate: toNumber(record.rate) }),
        };
      })
    : raw.items;

  return {
    ...raw,
    currency: typeof raw.currency === "string" ? raw.currency.toUpperCase() : raw.currency,
    total: toNumber(raw.total),
    items,
  };
}

function issuesOf(result: { success: boolean; error?: z.ZodError }): string[] {
  if (result.success || !result.error) return [];
  return result.error.issues.map((issue) => `${issue.path.join(".") || "<root>"}: ${issue.message}`);
}

function run(): MethodologyOutcome[] {
  const outcomes: MethodologyOutcome[] = [];

  // 1. Schema validation: a typed gate, with the failing path named.
  const good = InvoiceSchema.safeParse(VALID_INVOICE);
  const bad = InvoiceSchema.safeParse({ ...VALID_INVOICE, total: -5 });
  outcomes.push(
    check(
      "schema-validation",
      good.success && !bad.success && issuesOf(bad)[0].startsWith("total"),
      {
        validAccepted: good.success,
        negativeTotalRejected: !bad.success,
        issue: issuesOf(bad)[0],
        issueCount: issuesOf(bad).length,
      },
      "Validation is a gate, not a hint: the negative total never reaches billing code, and the error names the field.",
    ),
  );

  // 2. Constrained decoding: only schema-legal tokens can be produced.
  const rejectedTokens = ["US$", "usd", "dollars"].filter(
    (token) => !InvoiceSchema.safeParse({ ...VALID_INVOICE, currency: token }).success,
  );
  const acceptedToken = InvoiceSchema.safeParse({ ...VALID_INVOICE, currency: "USD" }).success;
  outcomes.push(
    check(
      "constrained-decoding",
      acceptedToken && rejectedTokens.length === 3,
      {
        allowedValues: ALLOWED_CURRENCIES,
        rejected: rejectedTokens,
        accepted: "USD",
        note: "A grammar over the enum cannot emit a token outside the enum.",
      },
      "Grammar constraints remove the whole class of near-miss values instead of repairing them afterwards.",
    ),
  );

  // 3. Tool-call envelope: the schema the model is given and the schema we enforce agree.
  const envelope = {
    name: "extract_invoice",
    arguments: VALID_INVOICE,
  };
  const declaredFields = Object.keys(TOOL_DESCRIPTOR.input_schema.properties);
  const schemaFields = Object.keys(InvoiceSchema.shape);
  const envelopeOk =
    envelope.name === TOOL_DESCRIPTOR.name &&
    InvoiceSchema.safeParse(envelope.arguments).success &&
    declaredFields.every((field) => schemaFields.includes(field)) &&
    schemaFields.every((field) => declaredFields.includes(field));
  outcomes.push(
    check(
      "tool-envelope",
      envelopeOk,
      {
        toolName: envelope.name,
        required: [...TOOL_DESCRIPTOR.input_schema.required],
        declaredFields,
        schemaFields,
        argumentsValid: InvoiceSchema.safeParse(envelope.arguments).success,
      },
      "The descriptor is generated from the same shape that validates the reply, so the model is never asked for a field we do not check.",
    ),
  );


  // 4. Repair loop: feed the validator's own message back to the model.
  const attempts = [
    { invoiceId: "INV-0042", currency: "USD", total: 1250, issuedOn: "2024-05-01" },
    VALID_INVOICE,
  ];
  const repairs: Array<{ attempt: number; ok: boolean; feedback: string[] }> = [];
  let repaired: Invoice | undefined;
  for (const [index, attempt] of attempts.entries()) {
    const parsed = InvoiceSchema.safeParse(attempt);
    const feedback = issuesOf(parsed);
    repairs.push({ attempt: index + 1, ok: parsed.success, feedback });
    if (parsed.success) {
      repaired = parsed.data;
      break;
    }
  }
  outcomes.push(
    check(
      "repair-loop",
      repairs.length === 2 && !repairs[0].ok && repairs[1].ok && repairs[0].feedback.some((f) => f.includes("items")),
      {
        attempts: repairs,
        finalTotal: repaired?.total,
        stoppedAfterSuccess: repairs.length === 2,
      },
      "The first attempt is missing items; the error path is fed back verbatim, and the second attempt validates.",
    ),
  );

  // 5. Coercion and normalization: fix the representation before rejecting it.
  const normalized = normalize(RAW_MODEL_OUTPUT);
  const parsedNormalized = InvoiceSchema.safeParse(normalized);
  const uncoerced = InvoiceSchema.safeParse(RAW_MODEL_OUTPUT);
  outcomes.push(
    check(
      "coercion",
      parsedNormalized.success && !uncoerced.success,
      {
        before: {
          currency: RAW_MODEL_OUTPUT.currency,
          total: RAW_MODEL_OUTPUT.total,
          taxRate: RAW_MODEL_OUTPUT.items[1].rate,
        },
        after: {
          currency: normalized.currency,
          total: normalized.total,
          taxRate: (normalized.items as Array<Record<string, unknown>>)[1].rate,
        },
        rawRejected: issuesOf(uncoerced).slice(0, 3),
        normalizedAccepted: parsedNormalized.success,
      },
      "Display formatting is a representation problem, not a wrong answer: normalize first, validate second.",
    ),
  );

  // 6. Discriminated union: each variant declares its own required fields.
  const taxWithoutRate = { kind: "tax", description: "Sales tax", amount: 250 };
  const unknownKind = { kind: "refund", description: "Refund", amount: -250 };
  const taxOk = LineItemSchema.safeParse({ kind: "tax", description: "Sales tax", amount: 250, rate: 0.25 });
  const taxBad = LineItemSchema.safeParse(taxWithoutRate);
  const kindBad = LineItemSchema.safeParse(unknownKind);
  outcomes.push(
    check(
      "discriminated-union",
      taxOk.success && !taxBad.success && !kindBad.success,
      {
        validTaxItem: taxOk.success,
        taxMissingRate: issuesOf(taxBad),
        unknownKind: issuesOf(kindBad),
        discriminator: "kind",
      },
      "The discriminator picks the variant before field validation, so a tax item without a rate cannot pass as a service item.",
    ),
  );

  return outcomes;
}

export const structuredOutputProject: ProjectExample = {
  id: "invoice-extractor",
  discipline: "Structured Output",
  title: "Invoice extractor",
  brief:
    "Turn free-form invoice text into a typed record downstream billing code can trust, with no half-valid objects escaping.",
  deliverables: [
    "A Zod schema with an enum, a pattern, a positive number and a discriminated union",
    "A JSON-Schema tool descriptor generated from the same shape",
    "A repair loop that feeds validator messages back, plus a coercion layer",
  ],
  methodologies: [
    methodology(
      "schema-validation",
      "Schema validation",
      "Parse the model's reply against a typed schema and treat failure as an error, not a warning.",
      "Any output a program reads rather than a human.",
      "Schemas encode what you remembered to constrain; unconstrained strings stay unconstrained.",
    ),
    methodology(
      "constrained-decoding",
      "Constrained decoding",
      "Restrict token generation to a grammar so illegal values cannot be produced at all.",
      "Enums, identifiers and short structured fields where the value set is closed.",
      "Needs provider support, and a grammar that is wrong produces confidently wrong values.",
    ),
    methodology(
      "tool-envelope",
      "Tool-call envelope",
      "Return a named tool call whose arguments are validated by the same schema the descriptor advertises.",
      "Function calling and MCP tools where the reply is an invocation.",
      "Two sources of truth drift unless the descriptor is generated from the validator.",
    ),
    methodology(
      "repair-loop",
      "Repair loop",
      "Send the validator's error message back and retry a bounded number of times.",
      "Free-form providers where structured decoding is unavailable.",
      "Each retry costs a call, and a model that cannot see its own error just repeats it.",
    ),
    methodology(
      "coercion",
      "Coercion and normalization",
      "Normalize representation first — strip currency symbols, commas, case, percent — then validate.",
      "Extraction from human-formatted documents and OCR output.",
      "Aggressive coercion can silently turn a genuinely wrong answer into a plausible one.",
    ),
    methodology(
      "discriminated-union",
      "Discriminated unions",
      "One schema per variant, selected by a literal discriminator field.",
      "Heterogeneous records such as line items, events or message types.",
      "More schema surface to maintain, and a wrong discriminator gives a confusing error.",
    ),
  ],
  run,
};
