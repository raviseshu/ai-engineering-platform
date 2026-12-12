/**
 * Runnable demo: exercises all 16 AI engineering disciplines and prints
 * each discipline's answer to its primary question.
 */

import { AIEngineeringPlatform } from "../orchestrator/platform";

async function main(): Promise<void> {
  const platform = new AIEngineeringPlatform();
  const results = await platform.runAllDemos();

  console.log("================================================");
  console.log(" AI ENGINEERING PLATFORM — 16 DISCIPLINES DEMO");
  console.log("===============================================\n");

  let allOk = true;
  let count = 0;
  for (const [discipline, result] of Object.entries(results)) {
    count++;
    const status = result.ok ? "PASS" : "FAIL";
    if (!result.ok) allOk = false;
    console.log(`[${status}] ${count}. ${discipline}`);
    console.log(`    Q: ${result.question}`);
    console.log(`    A: ${result.answer}`);
    if (result.reasoning) {
      console.log(`    Reasoning:`);
      for (const line of result.reasoning) console.log(`      - ${line}`);
    }
    if (result.knowledge) {
      console.log(`    Depends on: ${result.knowledge.dependsOn.join(", ") || "—"} | Enables: ${result.knowledge.enables.join(", ") || "—"}`);
      console.log(`    Maturity: ${result.knowledge.maturity.join(" → ")}`);
    }
    console.log(`    Evidence: ${JSON.stringify(result.evidence)}\n`);
  }

  console.log("================================================");
  console.log(` Result: ${allOk ? "ALL DISCIPLINES COVERED" : "SOME DISCIPLINES FAILED"} (${count}/16)`);
  console.log("================================================");

  process.exit(allOk ? 0 : 1);
}

main().catch((err) => {
  console.error("Demo failed:", err);
  process.exit(1);
});
