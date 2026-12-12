/**
 * Voice & Multimodal
 *
 * Core Unit of Work: Real-time A/V streams & turn state
 * Primary Question: How do we handle live speech, vision, and interruptions?
 *
 * Manages turn state across real-time audio/video streams, including
 * interruption handling (barging in) and end-of-turn detection.
 */

import type { DisciplineName, DisciplineDemoResult } from "../types";

export type TurnState = "listening" | "speaking" | "interrupted" | "complete";

export interface StreamEvent {
  type: "audio" | "video" | "interruption" | "end-of-turn";
  timestamp: number;
  payload?: unknown;
}

export class VoiceMultimodal {
  private state: TurnState = "listening";
  private events: StreamEvent[] = [];
  private interrupted = false;

  receive(event: StreamEvent): void {
    this.events.push(event);
    if (event.type === "interruption") {
      this.state = "interrupted";
      this.interrupted = true;
    } else if (event.type === "end-of-turn" && !this.interrupted) {
      this.state = "speaking";
    } else if (event.type === "audio" && this.state === "listening") {
      // user speaking
    }
  }

  /** Resume after an interruption. */
  resume(): TurnState {
    this.state = "listening";
    this.interrupted = false;
    return this.state;
  }

  getState(): TurnState {
    return this.state;
  }

  demo(): DisciplineDemoResult {
    this.receive({ type: "audio", timestamp: 100 });
    this.receive({ type: "interruption", timestamp: 250, payload: "user barged in" });
    this.receive({ type: "end-of-turn", timestamp: 300 });
    const midState = this.getState();
    this.resume();
    const afterState = this.getState();

    return {
      discipline: "Voice & Multimodal",
      question: "How do we handle live speech, vision, and interruptions?",
      answer: "Turn state is tracked across A/V stream events; an interruption moves the state to interrupted and barges in, then resumes to listening once handled.",
      evidence: {
        events: this.events,
        stateDuringInterruption: midState,
        stateAfterResume: afterState,
      },
      ok: midState === "interrupted" && afterState === "listening",
    };
  }
}
