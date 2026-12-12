/**
 * Project example — Knowledge Graph
 *
 * Project: "Vendor risk graph"
 * Brief: build a supplier graph from six sentences of a due-diligence memo and
 *        answer questions that need more than one hop, such as "which supplier
 *        sits behind the payment gateway that the bank depends on?".
 */

import {
  check,
  methodology,
  type Methodology,
  type MethodologyOutcome,
  type ProjectExample,
} from "./types";

interface Triple {
  subject: string;
  relation: string;
  object: string;
}

interface GraphNode {
  id: string;
  aliases: string[];
  edges: Array<{ relation: string; target: string; direction: "out" | "in" }>;
}

const MEMO = [
  "Acme Corp supplies payment gateway.",
  "Acme Corporation audits Northwind Bank.",
  "Northwind Bank depends on payment gateway.",
  "Contoso Ltd hosts data warehouse.",
  "Contoso Ltd acquired Fabrikam.",
  "Fabrikam supplies fraud screening.",
];

const RELATION_VERBS = ["supplies", "hosts", "depends on", "acquired", "audits"];

/** The ontology: only these relations may enter the graph. */
const ALLOWED_RELATIONS = new Set(RELATION_VERBS);

function extractTriple(sentence: string): Triple | undefined {
  const cleaned = sentence.trim().replace(/\.$/, "");
  const lower = cleaned.toLowerCase();
  for (const verb of RELATION_VERBS) {
    const index = lower.indexOf(` ${verb} `);
    if (index > 0) {
      return {
        subject: cleaned.slice(0, index).trim(),
        relation: verb,
        object: cleaned.slice(index + verb.length + 2).trim(),
      };
    }
  }
  return undefined;
}

/** Fold legal suffixes so the same company is one node. */
function canonical(name: string): string {
  const suffixes = new Set(["corp", "corporation", "ltd", "limited", "inc", "llc", "plc", "co"]);
  const words = name
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, "")
    .split(/\s+/)
    .filter(Boolean)
    .filter((word) => !suffixes.has(word));
  return words.join(" ");
}

function buildGraph(triples: Triple[]): Map<string, GraphNode> {
  const nodes = new Map<string, GraphNode>();
  const ensure = (name: string): GraphNode => {
    const id = canonical(name);
    const existing = nodes.get(id);
    if (existing) {
      if (!existing.aliases.includes(name)) existing.aliases.push(name);
      return existing;
    }
    const node: GraphNode = { id, aliases: [name], edges: [] };
    nodes.set(id, node);
    return node;
  };

  for (const triple of triples) {
    const subject = ensure(triple.subject);
    const object = ensure(triple.object);
    subject.edges.push({ relation: triple.relation, target: object.id, direction: "out" });
    object.edges.push({ relation: triple.relation, target: subject.id, direction: "in" });
  }
  return nodes;
}

/** All simple paths up to `maxDepth`, traversed as if edges were undirected. */
function pathsFrom(
  nodes: Map<string, GraphNode>,
  start: string,
  maxDepth: number,
): Array<{ nodes: string[]; edges: string[] }> {
  const found: Array<{ nodes: string[]; edges: string[] }> = [];
  const walk = (current: string, visited: string[], edges: string[]): void => {
    if (edges.length >= maxDepth) return;
    for (const edge of nodes.get(current)?.edges ?? []) {
      if (visited.includes(edge.target)) continue;
      const nextNodes = [...visited, edge.target];
      const nextEdges = [...edges, edge.relation];
      found.push({ nodes: nextNodes, edges: nextEdges });
      walk(edge.target, nextNodes, nextEdges);
    }
  };
  walk(start, [start], []);
  return found;
}

/** Weakly connected components. */
function communities(nodes: Map<string, GraphNode>): string[][] {
  const seen = new Set<string>();
  const groups: string[][] = [];
  for (const id of nodes.keys()) {
    if (seen.has(id)) continue;
    const group: string[] = [];
    const queue = [id];
    seen.add(id);
    while (queue.length > 0) {
      const current = queue.shift()!;
      group.push(current);
      for (const edge of nodes.get(current)?.edges ?? []) {
        if (!seen.has(edge.target)) {
          seen.add(edge.target);
          queue.push(edge.target);
        }
      }
    }
    groups.push(group.sort());
  }
  return groups;
}

function run(): MethodologyOutcome[] {
  const outcomes: MethodologyOutcome[] = [];

  // 1. Triple extraction from prose.
  const triples = MEMO.map(extractTriple).filter((triple): triple is Triple => triple !== undefined);
  outcomes.push(
    check(
      "triple-extraction",
      triples.length === MEMO.length && triples.every((t) => t.subject.length > 0 && t.object.length > 0),
      { sentences: MEMO.length, extracted: triples.length, triples },
      "A verb list plus subject/object split is enough for a controlled memo; free prose needs a model and an extraction schema.",
    ),
  );

  // 2. Ontology constraint: unknown relations never reach the graph.
  const candidate = { subject: "Acme Corp", relation: "is married to", object: "Contoso Ltd" };
  const ontology = {
    allowed: [...ALLOWED_RELATIONS],
    accepted: ALLOWED_RELATIONS.has(candidate.relation),
    rejected: { triple: candidate, reason: "relation not in ontology" },
  };
  outcomes.push(
    check(
      "ontology-constraint",
      ontology.accepted === false && triples.every((t) => ALLOWED_RELATIONS.has(t.relation)),
      ontology,
      "A closed relation set keeps the graph queryable; an open one turns every extractor bug into a permanent edge.",
    ),
  );

  // 3. Entity resolution.
  const graph = buildGraph(triples);
  const acme = graph.get(canonical("Acme Corp"));
  const mentions = new Set(triples.flatMap((t) => [t.subject, t.object])).size;
  outcomes.push(
    check(
      "entity-resolution",
      acme?.aliases.length === 2 && graph.size < mentions,
      {
        mentions,
        nodes: graph.size,
        merged: { id: acme?.id, aliases: acme?.aliases },
        allNodes: [...graph.keys()],
      },
      "Two spellings of the same supplier collapse to one node; without that merge the two-hop question below returns nothing.",
    ),
  );

  // 4. Multi-hop traversal.
  const paths = pathsFrom(graph, "acme", 2);
  const riskPath = paths.find(
    (path) => path.nodes[path.nodes.length - 1] === "northwind bank" && path.edges[0] === "supplies",
  );
  outcomes.push(
    check(
      "graph-traversal",
      riskPath !== undefined && riskPath.nodes.length === 3,
      {
        start: "acme",
        maxDepth: 2,
        pathsFound: paths.length,
        riskPath: riskPath ?? null,
        interpretation: "Acme supplies the payment gateway that Northwind Bank depends on.",
      },
      "The answer is a path, not a document: it exists only after the two triples are joined.",
    ),
  );

  // 5. Graph plus vector hybrid: rank by text, expand by edges.
  const query = "who supplies the payment gateway";
  const queryTerms = new Set(query.toLowerCase().split(/\s+/).filter(Boolean));
  const scored = [...graph.values()]
    .map((node) => {
      const outgoing = node.edges
        .filter((edge) => edge.direction === "out")
        .map((edge) => `${edge.relation} ${edge.target}`)
        .join(" ");
      const outgoingTerms = new Set(outgoing.toLowerCase().split(/\s+/).filter(Boolean));
      const idTerms = new Set(node.id.split(/\s+/));
      const outgoingHits = [...queryTerms].filter((term) => outgoingTerms.has(term)).length;
      const idHits = [...queryTerms].filter((term) => idTerms.has(term)).length;
      // A node that is the *subject* of the asked-about relation outranks a node
      // that merely shares the vocabulary.
      return { id: node.id, score: outgoingHits * 2 + idHits, outgoingHits, idHits };
    })
    .sort((a, b) => b.score - a.score);
  const top = scored[0];
  const expanded = graph.get(top.id)?.edges.map((edge) => edge.target) ?? [];
  outcomes.push(
    check(
      "graph-vector-hybrid",
      top.id === "acme" && expanded.includes("payment gateway"),
      {
        query,
        ranked: scored.slice(0, 3),
        top: top.id,
        graphExpansion: expanded,
        note: "The node scored on its incident edges, and the answer is completed by its neighbours.",
      },
      "Vector search finds the entity; the graph supplies the fact the entity is connected to.",
    ),
  );

  // 6. Community summary: describe the graph at a higher level.
  const groups = communities(graph);
  const summaries = groups.map((members) => {
    const hub = members
      .map((id) => ({ id, degree: graph.get(id)?.edges.length ?? 0 }))
      .sort((a, b) => b.degree - a.degree)[0];
    const relations = [
      ...new Set(
        members.flatMap((id) => (graph.get(id)?.edges ?? []).map((edge) => edge.relation)),
      ),
    ].sort();
    return { members, size: members.length, hub: hub.id, relations };
  });
  const paymentsCommunity = summaries.find((summary) => summary.members.includes("acme"));
  outcomes.push(
    check(
      "community-summary",
      summaries.length === 2 && paymentsCommunity !== undefined && paymentsCommunity.members.includes("northwind bank"),
      { communities: summaries },
      "Two disconnected clusters fall out of the edges, which is how a due-diligence summary gets its sections for free.",
    ),
  );

  return outcomes;
}

export const knowledgeGraphProject: ProjectExample = {
  id: "vendor-risk-graph",
  discipline: "Knowledge Graph",
  title: "Vendor risk graph",
  brief:
    "Build a supplier graph from a six-sentence due-diligence memo and answer questions that require joining two facts.",
  deliverables: [
    "A triple extractor with a closed relation ontology",
    "Entity resolution across legal-suffix variants and a multi-hop path finder",
    "A graph-plus-vector lookup and weakly connected community summaries",
  ],
  methodologies: [
    methodology(
      "triple-extraction",
      "Triple extraction",
      "Turn prose into subject-relation-object triples using patterns, rules, or a model with a schema.",
      "Documents where the relationships matter more than the sentences.",
      "Every extraction error becomes a permanent edge that later queries trust.",
    ),
    methodology(
      "ontology-constraint",
      "Ontology constraints",
      "Define the allowed entity types and relation names, and reject anything outside them.",
      "Graphs that are queried by machine rather than browsed.",
      "A closed ontology cannot represent the relation you did not anticipate.",
    ),
    methodology(
      "entity-resolution",
      "Entity resolution",
      "Normalize names and merge aliases so one real entity is one node.",
      "Graphs built from several documents or vendors.",
      "Wrong merges are worse than missed merges, and both are hard to undo.",
    ),
    methodology(
      "graph-traversal",
      "Graph traversal",
      "Walk edges to answer multi-hop questions and return the path as the justification.",
      "Risk, dependency and ownership questions that need a join.",
      "Unbounded traversal explodes on dense graphs, so depth and fan-out need limits.",
    ),
    methodology(
      "graph-vector-hybrid",
      "Graph plus vector hybrid",
      "Retrieve the entity with a similarity search, then complete the answer from its edges.",
      "Natural-language questions over a graph the user cannot query directly.",
      "Two systems to keep in sync, and the join between them is where answers go wrong.",
    ),
    methodology(
      "community-summary",
      "Community summarisation",
      "Cluster the graph into connected groups and summarise each cluster.",
      "Reporting and orientation over a graph too large to read.",
      "Cluster boundaries are arbitrary, and a summary hides the edges that crossed them.",
    ),
  ],
  run,
};
