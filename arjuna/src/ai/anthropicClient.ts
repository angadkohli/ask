// THE ONLY FILE that touches the Anthropic SDK. The CI wall check
// (scripts/check-llm-wall.mjs) fails the build if anything under
// src/deterministic/ imports this module or the SDK (spec §1.3).
import Anthropic from '@anthropic-ai/sdk';
import { env } from '../env.js';

const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });

export const JUDGMENT_MODEL = 'claude-sonnet-4-6';

export interface LlmCall {
  system: string;
  user: string;
  maxTokens?: number;
}

/** temperature 0 for judgments (spec §4.1). Returns raw text. */
export async function callLlm({ system, user, maxTokens = 400 }: LlmCall): Promise<string> {
  const msg = await client.messages.create({
    model: JUDGMENT_MODEL,
    max_tokens: maxTokens,
    temperature: 0,
    system,
    messages: [{ role: 'user', content: user }],
  });
  const block = msg.content.find((b) => b.type === 'text');
  return block && 'text' in block ? block.text : '';
}
