/**
 * Project example — Voice & Multimodal
 *
 * Project: "Hands-free field inspection"
 * Brief: a technician wearing a headset inspects equipment while a vision model
 *        looks at the camera. The system must decide when the technician has
 *        finished a turn, let them interrupt, and ground what it claims to see.
 */

import {
  check,
  methodology,
  type Methodology,
  type MethodologyOutcome,
  type ProjectExample,
} from "./types";

interface Frame {
  atMs: number;
  energy: number;
}

const FRAMES: Frame[] = [
  { atMs: 0, energy: 0.02 },
  { atMs: 100, energy: 0.05 },
  { atMs: 200, energy: 0.72 },
  { atMs: 300, energy: 0.81 },
  { atMs: 400, energy: 0.66 },
  { atMs: 500, energy: 0.04 },
  { atMs: 600, energy: 0.03 },
  { atMs: 700, energy: 0.77 },
  { atMs: 800, energy: 0.69 },
  { atMs: 900, energy: 0.02 },
];

const FRAME_MS = 100;
const VAD_THRESHOLD = 0.5;
const CONFIDENCE_FLOOR = 0.7;
const DETECTION_THRESHOLD = 0.75;

interface Segment {
  startMs: number;
  endMs: number;
}

function segment(frames: Frame[], threshold: number): Segment[] {
  const segments: Segment[] = [];
  let open: Segment | undefined;
  for (const frame of frames) {
    if (frame.energy >= threshold && !open) {
      open = { startMs: frame.atMs, endMs: frame.atMs + FRAME_MS };
    } else if (frame.energy >= threshold && open) {
      open.endMs = frame.atMs + FRAME_MS;
    } else if (frame.energy < threshold && open) {
      segments.push(open);
      open = undefined;
    }
  }
  if (open) segments.push(open);
  return segments;
}

function run(): MethodologyOutcome[] {
  const outcomes: MethodologyOutcome[] = [];

  // 1. Voice activity detection and turn segmentation.
  const segments = segment(FRAMES, VAD_THRESHOLD);
  outcomes.push(
    check(
      "vad-turn-taking",
      segments.length === 2 &&
        segments[0].startMs === 200 &&
        segments[0].endMs === 500 &&
        segments[1].startMs === 700 &&
        segments[1].endMs === 900,
      {
        threshold: VAD_THRESHOLD,
        frameMs: FRAME_MS,
        segments,
        silences: [
          { startMs: 500, endMs: 700 },
          { startMs: 900, endMs: 1000 },
        ],
      },
      "Two speech runs separated by a 200ms silence: the short pause is a turn boundary, and no model call happens during silence.",
    ),
  );

  // 2. Streaming partial transcripts.
  const partials = ["check", "check the", "check the pressure valve"];
  const finalTranscript = "check the pressure valve on line 3";
  const prefixChain = partials.every((partial, index) => index === 0 || partial.startsWith(partials[index - 1]));
  outcomes.push(
    check(
      "streaming-transcript",
      prefixChain && finalTranscript.startsWith(partials[partials.length - 1]),
      {
        partials,
        finalTranscript,
        prefixChain,
        firstPartialAtMs: 200,
        finalAtMs: 900,
      },
      "Each partial extends the previous one, so the UI can render as speech arrives instead of after the turn closes.",
    ),
  );

  // 3. Barge-in cancels the assistant mid-utterance.
  const agent = { startedAtMs: 800, plannedMs: 2400, spokenText: "The inspection checklist says" };
  const userResumedAtMs = 1150;
  const cancelled = userResumedAtMs > agent.startedAtMs;
  const spokenMs = cancelled ? userResumedAtMs - agent.startedAtMs : agent.plannedMs;
  outcomes.push(
    check(
      "barge-in",
      cancelled && spokenMs === 350 && spokenMs < agent.plannedMs,
      {
        agentStartedAtMs: agent.startedAtMs,
        userResumedAtMs,
        cancelled,
        spokenMs,
        plannedMs: agent.plannedMs,
        remainingTextDropped: true,
      },
      "The user talking over the agent stops playback in 350ms instead of waiting out 2.4 seconds of speech.",
    ),
  );

  // 4. Vision grounding: every claim points at a detection.
  const detections = [
    { id: "d1", label: "pressure valve", confidence: 0.92, box: [120, 80, 210, 190] },
    { id: "d2", label: "corrosion", confidence: 0.64, box: [300, 240, 360, 300] },
    { id: "d3", label: "gauge", confidence: 0.88, box: [60, 40, 130, 110] },
  ];
  const findings = detections.map((detection) => ({
    id: detection.id,
    label: detection.label,
    confidence: detection.confidence,
    grounded: detection.box.length === 4,
    status: detection.confidence >= DETECTION_THRESHOLD ? "confirmed" : "needs-review",
  }));
  outcomes.push(
    check(
      "vision-grounding",
      findings.filter((finding) => finding.status === "confirmed").length === 2 &&
        findings.filter((finding) => finding.status === "needs-review").length === 1 &&
        findings.every((finding) => finding.grounded),
      {
        threshold: DETECTION_THRESHOLD,
        findings,
        confirmed: findings.filter((finding) => finding.status === "confirmed").map((finding) => finding.label),
        needsReview: findings.filter((finding) => finding.status === "needs-review").map((finding) => finding.label),
      },
      "The low-confidence corrosion detection is sent for human review rather than reported as a finding, and every item carries its box.",
    ),
  );

  // 5. Half duplex versus full duplex.
  const turnEndMs = 900;
  const halfDuplex = { firstResponseAtMs: turnEndMs + 200, canInterrupt: false };
  const fullDuplex = { firstResponseAtMs: 300, canInterrupt: true };
  outcomes.push(
    check(
      "duplex-mode",
      fullDuplex.firstResponseAtMs < halfDuplex.firstResponseAtMs && fullDuplex.canInterrupt && !halfDuplex.canInterrupt,
      {
        halfDuplex,
        fullDuplex,
        latencyGainMs: halfDuplex.firstResponseAtMs - fullDuplex.firstResponseAtMs,
        tradeoff: "full duplex needs barge-in handling or the two speakers talk over each other",
      },
      "Full duplex answers 800ms earlier, and the cost is that interruption handling stops being optional.",
    ),
  );

  // 6. Low-confidence fallback to text.
  const transcript = { text: "close the valve on line 3", confidence: 0.58 };
  const action = "valve.close";
  const executed = transcript.confidence >= CONFIDENCE_FLOOR;
  const ui = executed
    ? { state: "executed" as const, action }
    : { state: "confirm" as const, prompt: `Did you mean "${transcript.text}"? Tap to confirm.`, action };
  outcomes.push(
    check(
      "confidence-fallback",
      !executed && ui.state === "confirm" && ui.prompt.includes(transcript.text),
      {
        transcript,
        confidenceFloor: CONFIDENCE_FLOOR,
        actionExecuted: executed,
        ui,
      },
      "A misheard valve command is physical, so below the floor the system asks for a tap instead of acting.",
    ),
  );

  return outcomes;
}

export const voiceMultimodalProject: ProjectExample = {
  id: "hands-free-inspection",
  discipline: "Voice & Multimodal",
  title: "Hands-free field inspection",
  brief:
    "A technician works hands-free while a vision model watches the camera: decide turn boundaries, allow interruption, and ground every visual claim.",
  deliverables: [
    "Energy-based VAD with segment boundaries and silence windows",
    "Streaming partial transcripts and a barge-in cancellation path",
    "Grounded vision findings with a review threshold, duplex comparison and a confirmation fallback",
  ],
  methodologies: [
    methodology(
      "vad-turn-taking",
      "VAD turn taking",
      "Detect speech from audio energy and close a turn after a short silence.",
      "Every voice interface, because the model needs to know when to answer.",
      "Noise, breathing and background machinery all look like speech to a simple threshold.",
    ),
    methodology(
      "streaming-transcript",
      "Streaming partial transcripts",
      "Emit partial transcripts as audio arrives and refine them.",
      "Long utterances where waiting for the final transcript feels broken.",
      "Partials flicker and can mislead a user who reads them as final.",
    ),
    methodology(
      "barge-in",
      "Barge-in",
      "Stop speaking the moment the user starts talking.",
      "Any assistant that produces audio.",
      "Cutting off too eagerly makes the agent feel jumpy on background noise.",
    ),
    methodology(
      "vision-grounding",
      "Vision grounding",
      "Tie every visual claim to a detection with a confidence and a region.",
      "Inspection, medical and safety imagery where a wrong claim has consequences.",
      "Detection models have their own blind spots, and a box does not make a label true.",
    ),
    methodology(
      "duplex-mode",
      "Half versus full duplex",
      "Choose whether the agent waits for the turn to end or can speak while listening.",
      "Conversational voice where latency is the product.",
      "Full duplex doubles the complexity of turn state and interruption handling.",
    ),
    methodology(
      "confidence-fallback",
      "Low-confidence fallback",
      "When transcription confidence is low, confirm instead of acting.",
      "Commands that change something in the physical or financial world.",
      "Confirmations add friction, and users start tapping through them.",
    ),
  ],
  run,
};
