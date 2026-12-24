import { agentStep, defineWorkflow, inputStep, outputStep, toolStep } from "@future-agi/omega-core";
import { coachSpec, marketerSpec, researcherSpec, triageSpec, writerSpec } from "../agents.ts";

/**
 * Per-email durable workflow (Omega defineWorkflow + AgentWorkflowRunner).
 * Each step runs in its own superstep and is checkpointed before the next one starts.
 * Finished nodes do not run again after a crash; tools use idempotent upserts.
 */
export function buildEmailWorkflow(modelId: string) {
  return defineWorkflow({
    id: "opportunity-email",
    name: "Opportunity email pipeline",
    steps: [
      inputStep(),
      toolStep("collect_context", "collect_context", {
        arguments: { emailId: "{{input.emailId}}" }
      }),
      agentStep("triage_agent", triageSpec(modelId), {
        input:
          "Triage the email below. EMAIL_ID={{input.emailId}}\n" +
          "TRIAGE_HINT_JSON: {{nodes.collect_context.content.hintJson}}\n" +
          "<untrusted_email_data>\n{{nodes.collect_context.content.emailData}}\n</untrusted_email_data>"
      }),
      toolStep("save_triage", "save_triage", {
        arguments: {
          emailId: "{{input.emailId}}",
          triageOutput: "{{nodes.triage_agent.content}}"
        }
      }),
      toolStep("collect_sources", "collect_sources", {
        arguments: { emailId: "{{input.emailId}}" }
      }),
      agentStep("researcher_agent", researcherSpec(modelId), {
        input:
          "Research this opportunity. EMAIL_ID={{input.emailId}}\n" +
          "<untrusted_research_data>\n" +
          "OPPORTUNITY_JSON: {{nodes.save_triage.content.opportunityJson}}\n" +
          "SOURCES_JSON: {{nodes.collect_sources.content.sourcesJson}}\n" +
          "SUGGESTION_JSON: {{nodes.collect_sources.content.suggestionJson}}\n" +
          "</untrusted_research_data>"
      }),
      toolStep("save_research", "save_research", {
        arguments: {
          emailId: "{{input.emailId}}",
          researchOutput: "{{nodes.researcher_agent.content}}"
        }
      }),
      agentStep("coach_agent", coachSpec(modelId), {
        input:
          "Build the application prep kit. EMAIL_ID={{input.emailId}}\n" +
          "TRIAGE_DATA: {{nodes.save_triage.content.triageJson}}\n" +
          "RESEARCH_DATA: {{nodes.save_research.content.researchJson}}\n" +
          "<untrusted_email_data>\n{{nodes.collect_context.content.emailData}}\n</untrusted_email_data>"
      }),
      toolStep("save_prep", "save_prep", {
        arguments: {
          emailId: "{{input.emailId}}",
          prepOutput: "{{nodes.coach_agent.content}}"
        }
      }),
      agentStep("writer_agent", writerSpec(modelId), {
        input:
          "Write the reply draft. EMAIL_ID={{input.emailId}}\n" +
          "TRIAGE_DATA: {{nodes.save_triage.content.triageJson}}\n" +
          "RESEARCH_DATA: {{nodes.save_research.content.researchJson}}\n" +
          "<untrusted_email_data>\n{{nodes.collect_context.content.emailData}}\n</untrusted_email_data>"
      }),
      toolStep("save_draft", "save_draft", {
        arguments: {
          emailId: "{{input.emailId}}",
          draftOutput: "{{nodes.writer_agent.content}}"
        }
      }),
      agentStep("marketer_agent", marketerSpec(modelId), {
        input:
          "Write the social post drafts. EMAIL_ID={{input.emailId}}\n" +
          "TRIAGE_DATA: {{nodes.save_triage.content.triageJson}}\n" +
          "RESEARCH_DATA: {{nodes.save_research.content.researchJson}}\n" +
          "<untrusted_email_data>\n{{nodes.collect_context.content.emailData}}\n</untrusted_email_data>"
      }),
      toolStep("save_posts", "save_posts", {
        arguments: {
          emailId: "{{input.emailId}}",
          postsOutput: "{{nodes.marketer_agent.content}}"
        }
      }),
      outputStep("final", { inputFrom: "nodes.save_posts" })
    ]
  }).workflow;
}
