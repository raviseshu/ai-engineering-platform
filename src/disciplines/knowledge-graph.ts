/**
 * Knowledge Graph
 *
 * Core Unit of Work: Entity-relation graph
 * Primary Question: How do structured entities relate across sources?
 *
 * Models entities and their relationships as a directed labeled graph and
 * traverses it to discover how entities relate across sources.
 */

import type { DisciplineName, DisciplineDemoResult } from "../types";

export interface Entity {
  id: string;
  type: string;
  properties: Record<string, unknown>;
}

export interface Relation {
  id: string;
  source: string;
  target: string;
  label: string;
  properties: Record<string, unknown>;
}

export class KnowledgeGraph {
  private entities = new Map<string, Entity>();
  private relations = new Map<string, Relation>();
  private outgoing = new Map<string, string[]>(); // sourceId -> relationIds
  private incoming = new Map<string, string[]>(); // targetId -> relationIds

  addEntity(entity: Entity): void {
    this.entities.set(entity.id, entity);
  }

  addRelation(relation: Relation): void {
    this.relations.set(relation.id, relation);
    const out = this.outgoing.get(relation.source) ?? [];
    out.push(relation.id);
    this.outgoing.set(relation.source, out);
    const inc = this.incoming.get(relation.target) ?? [];
    inc.push(relation.id);
    this.incoming.set(relation.target, inc);
  }

  /** Find all entities reachable from a start entity within maxHops. */
  traverse(startId: string, maxHops = 2): { start: string; hops: { entity: Entity; via: Relation; depth: number }[] } {
    const visited = new Set<string>();
    const hops: { entity: Entity; via: Relation; depth: number }[] = [];
    const queue: { id: string; depth: number }[] = [{ id: startId, depth: 0 }];
    visited.add(startId);

    while (queue.length > 0) {
      const { id, depth } = queue.shift()!;
      if (depth >= maxHops) continue;
      const relationIds = this.outgoing.get(id) ?? [];
      for (const rid of relationIds) {
        const rel = this.relations.get(rid)!;
        if (visited.has(rel.target)) continue;
        visited.add(rel.target);
        const entity = this.entities.get(rel.target);
        if (entity) {
          hops.push({ entity, via: rel, depth: depth + 1 });
          queue.push({ id: rel.target, depth: depth + 1 });
        }
      }
    }

    return { start: startId, hops };
  }

  demo(): DisciplineDemoResult {
    this.addEntity({ id: "e1", type: "Person", properties: { name: "Alice" } });
    this.addEntity({ id: "e2", type: "Company", properties: { name: "Acme Corp" } });
    this.addEntity({ id: "e3", type: "Project", properties: { name: "Platform X" } });
    this.addEntity({ id: "e4", type: "Person", properties: { name: "Bob" } });

    this.addRelation({ id: "r1", source: "e1", target: "e2", label: "works_at", properties: {} });
    this.addRelation({ id: "r2", source: "e2", target: "e3", label: "owns", properties: {} });
    this.addRelation({ id: "r3", source: "e4", target: "e3", label: "contributes_to", properties: {} });

    const traversal = this.traverse("e1", 2);

    return {
      discipline: "Knowledge Graph",
      question: "How do structured entities relate across sources?",
      answer: "Entities relate through labeled relations; traversing the graph from one entity reveals connected entities and the nature of each relationship across sources.",
      evidence: {
        startEntity: "Alice",
        totalEntities: this.entities.size,
        totalRelations: this.relations.size,
        reachable: traversal.hops.map((h) => ({ entity: h.entity.properties.name, via: h.via.label, depth: h.depth })),
      },
      ok: true,
    };
  }
}
