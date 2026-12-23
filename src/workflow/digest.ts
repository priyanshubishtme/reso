import { agentStep, defineWorkflow, inputStep, outputStep, toolStep } from "@future-agi/omega-core";
import { reporterSpec } from "../agents.ts";

/**
 * Durable morning digest workflow:
 * digest_facts (tool) -> reporter_agent (agent) -> deliver_digest (tool) -> final.
 * The deliver step is idempotent through the deliveries table, so a resume does not resend.
 */
export function buildDigestWorkflow(modelId: string) {
  return defineWorkflow({
    id: "morning-digest",
    name: "Morning digest",
    steps: [
      inputStep(),
      toolStep("digest_facts", "digest_facts", {
        arguments: { digestKey: "{{input.digestKey}}" }
      }),
      agentStep("reporter_agent", reporterSpec(modelId), {
        input:
          "Write the morning report. DIGEST_ID={{input.digestKey}}\n" +
          "<report_facts>\n{{nodes.digest_facts.content.factsJson}}\n</report_facts>"
      }),
      toolStep("deliver_digest", "deliver_digest", {
        arguments: {
          digestKey: "{{input.digestKey}}",
          reportText: "{{nodes.reporter_agent.content}}"
        }
      }),
      outputStep("final", { inputFrom: "nodes.deliver_digest" })
    ]
  }).workflow;
}
