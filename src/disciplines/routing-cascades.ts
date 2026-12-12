/**
 * Routing & Cascades
 *
 * Core Unit of Work: Model-selection policies
 * Primary Question: Which model size gives the best quality-per-dollar here?
 *
 * Routes each turn to a model tier based on a cost/quality policy, with a
 * cascade fallback to a larger model when quality thresholds aren't met.
 */

import type { DisciplineName, DisciplineDemoResult } from "../types";

export type ModelTier = "small" | "medium" | "large";

export interface RoutePolicy {
  simpleQuery: ModelTier;
  complexQuery: ModelTier;
  qualityThreshold: number; // 0..1
}

export interface RoutingDecision {
  tier: ModelTier;
  model: string;
  reason: string;
  cascaded: boolean;
  estimatedCostUsd: number;
}

const TIER_MODEL: Record<ModelTier, string> = {
  small: "gpt-4o-mini",
  medium: "gpt-4o",
  large: "gpt-4o",
};

const TIER_COST: Record<ModelTier, number> = { small: 0.00015, medium: 0.0025, large: 0.005 };

export class RoutingCascades {
  private policy: RoutePolicy;

  constructor(policy: RoutePolicy) {
    this.policy = policy;
  }

  /** Decide which model tier to use for a turn. */
  route(query: string, estimatedQuality: number): RoutingDecision {
    const complex = query.length > 120 || /\b(compare|analyze|reason|step-by-step)\b/i.test(query);
    const baseTier = complex ? this.policy.complexQuery : this.policy.simpleQuery;

    let tier = baseTier;
    let cascaded = false;

    // Cascade up if estimated quality below threshold and a larger tier exists.
    if (estimatedQuality < this.policy.qualityThreshold) {
      const upgrade: ModelTier = tier === "small" ? "medium" : tier === "medium" ? "large" : "large";
      if (upgrade !== tier) {
        tier = upgrade;
        cascaded = true;
      }
    }

    return {
      tier,
      model: TIER_MODEL[tier],
      reason: complex ? "complex query" : "simple query",
      cascaded,
      estimatedCostUsd: TIER_COST[tier],
    };
  }

  demo(): DisciplineDemoResult {
    const policy: RoutePolicy = { simpleQuery: "small", complexQuery: "medium", qualityThreshold: 0.85 };

    const router = new RoutingCascades(policy);

    const simple = router.route("What is 2 + 2?", 0.95);
    const complexLowQuality = router.route("Compare and analyze the tradeoffs of each architecture step by step", 0.6);

    return {
      discipline: "Routing & Cascades",
      question: "Which model size gives the best quality-per-dollar here?",
      answer: "Route simple queries to the cheapest adequate tier, complex queries to a larger tier, and cascade upward when estimated quality falls below the threshold.",
      evidence: {
        policy,
        simpleQuery: simple,
        complexQuery: complexLowQuality,
      },
      ok: simple.tier === "small" && complexLowQuality.cascaded === true,
    };
  }
}
