import {
  AgentWorkflowRunner,
  OmegaRuntime,
  ProviderRegistry,
  ToolRegistry,
  type ModelProvider
} from "@future-agi/omega-core";
import {
  coachSpec,
  marketerSpec,
  reporterSpec,
  researcherSpec,
  triageSpec,
  writerSpec
} from "../agents.ts";
import type { AppConfig } from "../config.ts";
import type { DeskDb } from "../db.ts";
import type { EffectRecorder } from "../effects.ts";
import type { RunLogger } from "../logger.ts";
import type { SearchProvider } from "../search.ts";
import type { TelegramTransport } from "../telegram.ts";
import { createCheckpointSaver } from "./checkpoints.ts";
import { buildDigestWorkflow } from "./digest.ts";
import { buildEmailWorkflow } from "./pipeline.ts";
import { createDigestTools, createPipelineTools } from "./tools.ts";

export interface WorkflowEnv {
  config: AppConfig;
  db: DeskDb;
  search: SearchProvider;
  effects: EffectRecorder;
  logger: RunLogger;
  model: ModelProvider;
  telegram: TelegramTransport | null;
  now: () => Date;
}

export interface EmailRuntimeBundle {
  runner: AgentWorkflowRunner;
  workflow: ReturnType<typeof buildEmailWorkflow>;
}

export function createEmailRuntime(env: WorkflowEnv, checkpointFile: string): EmailRuntimeBundle {
  const tools = new ToolRegistry();
  for (const definition of createPipelineTools({
    db: env.db,
    search: env.search,
    effects: env.effects,
    logger: env.logger,
    now: env.now
  })) {
    tools.register(definition);
  }
  const runtime = new OmegaRuntime({
    tools,
    providers: new ProviderRegistry().register(env.model)
  });
  const agents = [
    triageSpec(env.model.id),
    researcherSpec(env.model.id),
    coachSpec(env.model.id),
    writerSpec(env.model.id),
    marketerSpec(env.model.id)
  ];
  const workflow = buildEmailWorkflow(env.model.id);
  const runner = new AgentWorkflowRunner({
    runtime,
    agents,
    onEvent: createCheckpointSaver(checkpointFile, env.logger)
  });
  return { runner, workflow };
}

export interface DigestRuntimeBundle {
  runner: AgentWorkflowRunner;
  workflow: ReturnType<typeof buildDigestWorkflow>;
}

export function createDigestRuntime(env: WorkflowEnv, checkpointFile: string): DigestRuntimeBundle {
  const tools = new ToolRegistry();
  for (const definition of createDigestTools({
    config: env.config,
    db: env.db,
    effects: env.effects,
    logger: env.logger,
    telegram: env.telegram,
    now: env.now
  })) {
    tools.register(definition);
  }
  const runtime = new OmegaRuntime({
    tools,
    providers: new ProviderRegistry().register(env.model)
  });
  const agents = [reporterSpec(env.model.id)];
  const workflow = buildDigestWorkflow(env.model.id);
  const runner = new AgentWorkflowRunner({
    runtime,
    agents,
    onEvent: createCheckpointSaver(checkpointFile, env.logger)
  });
  return { runner, workflow };
}
