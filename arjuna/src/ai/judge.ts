// Judgment call assembly (spec §4.1). The LLM interprets; it never routes,
// sizes, or touches state — that is deterministic code downstream.
import { callLlm } from './anthropicClient.js';
import type { Memo } from '../memoslib/loader.js';
import { parseJudgment, type JudgmentShape } from '../deterministic/routing.js';

export interface JudgeContext {
  memo: Memo;
  portfolioRules: string;
  activeRegimes: string[];
  next48hEvents: string[];
  baseRateClause?: string;
}

const OUTPUT_CONTRACT = `Respond with ONLY a JSON object, no prose, matching exactly:
{"relevance":"high|medium|low|noise","trigger_matched":"...|none",
"thesis_impact":"confirms|challenges|breaks|neutral",
"one_line":"<=30 words","suggested_action":"none|watch|review_entry_zones|review_thesis",
"confidence":"low|medium|high",
"policy_channel":"tax|tariff|subsidy|regulation|capex|null",
"event":{"entity":"","event_type":"CAPEX|ORDER_WIN|RESULT|GUIDANCE|REGULATION|MGMT_CHANGE|CORP_ACTION|LITIGATION|MACRO|RATING|STAKE_CHANGE|OTHER","amount":null,"currency":null,"direction":null,"already_anticipated":false,"source_rung":0}}
Rules: estimate in probabilities, never certainty. If base_rates lacks an analog pattern say 'no analog data' in one_line context; never estimate historical statistics.`;

export function buildSystemPrompt(ctx: JudgeContext): string {
  return [
    `You are the judgment layer of ARJUNA, an observation-only market intelligence system. You compare one news/filing item against a written investment memo and report structured judgment. You do not advise, size, or execute.`,
    `=== MEMO (${ctx.memo.symbol} v${ctx.memo.version}) ===`,
    ctx.memo.body,
    `=== PORTFOLIO RULES ===`,
    ctx.portfolioRules,
    `=== ACTIVE REGIMES ===`,
    ctx.activeRegimes.length ? ctx.activeRegimes.join(', ') : 'none',
    `=== NEXT 48H EVENTS ===`,
    ctx.next48hEvents.length ? ctx.next48hEvents.join('\n') : 'none',
    ctx.baseRateClause ?? `base_rates: no analog data`,
    `=== OUTPUT CONTRACT ===`,
    OUTPUT_CONTRACT,
  ].join('\n\n');
}

export interface JudgeItem {
  title: string;
  body_excerpt: string;
  source_name: string;
  source_rung: number;
  url: string;
  published_at: string | null;
}

/** One judgment; parse failure → one retry with "JSON only" → null (caller
 * logs, marks judged, moves on — spec §4.1). */
export async function judgeItem(ctx: JudgeContext, item: JudgeItem): Promise<JudgmentShape | null> {
  const system = buildSystemPrompt(ctx);
  const user = `ITEM (source: ${item.source_name}, rung ${item.source_rung}, published ${item.published_at ?? 'unknown'}):\nTITLE: ${item.title}\nEXCERPT: ${item.body_excerpt}\nURL: ${item.url}`;
  let raw = await callLlm({ system, user });
  let parsed = parseJudgment(raw);
  if (!parsed) {
    raw = await callLlm({ system, user: `${user}\n\nYour previous output failed JSON validation. Respond with the JSON object ONLY.` });
    parsed = parseJudgment(raw);
  }
  if (parsed) parsed.event.source_rung = item.source_rung; // deterministic override
  return parsed;
}
