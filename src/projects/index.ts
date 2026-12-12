/**
 * Project examples index.
 *
 * One worked project per discipline, each exercising every methodology of that
 * discipline. Import from here rather than from the individual project files.
 */

import type { ProjectExample } from "./types";
import { promptEngineeringProject } from "./prompt-engineering";
import { contextEngineeringProject } from "./context-engineering";
import { structuredOutputProject } from "./structured-output";
import { ragRetrievalProject } from "./rag-retrieval";
import { memoryEngineeringProject } from "./memory-engineering";
import { knowledgeGraphProject } from "./knowledge-graph";
import { harnessEngineeringProject } from "./harness-engineering";
import { loopOrchestrationProject } from "./loop-orchestration";
import { toolProtocolProject } from "./tool-protocol";
import { multiAgentProject } from "./multi-agent";
import { evalsEngineeringProject } from "./evals-engineering";
import { llmopsObservabilityProject } from "./llmops-observability";
import { guardrailsSecurityProject } from "./guardrails-security";
import { routingCascadesProject } from "./routing-cascades";
import { voiceMultimodalProject } from "./voice-multimodal";
import { aiUxGenUiProject } from "./ai-ux-genui";

/** All 16 project examples, in the same order as the discipline list. */
export const PROJECT_EXAMPLES: ProjectExample[] = [
  promptEngineeringProject,
  contextEngineeringProject,
  structuredOutputProject,
  ragRetrievalProject,
  memoryEngineeringProject,
  knowledgeGraphProject,
  harnessEngineeringProject,
  loopOrchestrationProject,
  toolProtocolProject,
  multiAgentProject,
  evalsEngineeringProject,
  llmopsObservabilityProject,
  guardrailsSecurityProject,
  routingCascadesProject,
  voiceMultimodalProject,
  aiUxGenUiProject,
];

export { runProjectExample, runProjectExamples, summarizeCoverage } from "./registry";
export type { CoverageSummary } from "./registry";
export * from "./types";
