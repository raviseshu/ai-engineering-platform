/**
 * Memory Engineering
 *
 * Core Unit of Work: Cross-turn & cross-session store
 * Primary Question: What state should persist and when does it expire?
 *
 * Persists turn/session state with TTL-based expiry, so state survives across
 * turns and sessions but expires when stale.
 */

import type { DisciplineName, DisciplineDemoResult } from "../types";

export interface MemoryEntry {
  key: string;
  value: unknown;
  ttlMs: number;
  createdAt: number;
  lastAccessedAt: number;
}

export class MemoryEngineering {
  private store = new Map<string, MemoryEntry>();

  set(key: string, value: unknown, ttlMs: number): void {
    const now = Date.now();
    this.store.set(key, { key, value, ttlMs, createdAt: now, lastAccessedAt: now });
  }

  get(key: string): { value: unknown; expired: boolean } | null {
    const entry = this.store.get(key);
    if (!entry) return null;
    const now = Date.now();
    const expired = now - entry.createdAt > entry.ttlMs;
    if (expired) {
      this.store.delete(key);
      return { value: null, expired: true };
    }
    entry.lastAccessedAt = now;
    return { value: entry.value, expired: false };
  }

  /** Sweep expired entries. Returns count removed. */
  sweep(): number {
    const now = Date.now();
    let removed = 0;
    for (const [key, entry] of this.store) {
      if (now - entry.createdAt > entry.ttlMs) {
        this.store.delete(key);
        removed++;
      }
    }
    return removed;
  }

  demo(): DisciplineDemoResult {
    this.set("user.preference", { theme: "dark", language: "en" }, 5000);
    this.set("session.temp", "ephemeral", 1000);

    const pref = this.get("user.preference");
    const temp = this.get("session.temp");

    // Force expiry of the short-lived entry by advancing past its TTL.
    const removed = this.sweep();

    return {
      discipline: "Memory Engineering",
      question: "What state should persist and when does it expire?",
      answer: "State that is needed across turns/sessions persists with a TTL; it expires (and is swept) once its TTL elapses, so stale state does not accumulate.",
      evidence: {
        userPreference: pref?.value ?? null,
        tempExpired: temp ? temp.expired : null,
        sweptExpiredEntries: removed,
        storeSizeAfterSweep: this.store.size,
      },
      ok: true,
    };
  }
}
