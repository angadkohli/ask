// Deterministic judgment router (spec §4.1). The LLM produces a structured
// judgment; THIS code decides what happens to it. event.event_type is
// consumed FIRST.
export type Channel = 'journal' | 'digest' | 'instant';

export interface JudgmentShape {
  relevance: 'high' | 'medium' | 'low' | 'noise';
  trigger_matched: string;
  thesis_impact: 'confirms' | 'challenges' | 'breaks' | 'neutral';
  one_line: string;
  suggested_action: 'none' | 'watch' | 'review_entry_zones' | 'review_thesis';
  confidence: 'low' | 'medium' | 'high';
  policy_channel: 'tax' | 'tariff' | 'subsidy' | 'regulation' | 'capex' | null;
  event: {
    entity: string;
    event_type: string;
    amount: number | null;
    currency: string | null;
    direction: string | null;
    already_anticipated: boolean;
    source_rung: number;
  };
}

export interface RouteDecision {
  channel: Channel;
  /** side intakes triggered by event_type */
  toCorporateActions: boolean;
  toEventCalendar: boolean;
  /** 'breaks' engages state machinery (Part 6) — flagged for the caller */
  engagesStateMachinery: boolean;
}

export function routeJudgment(j: JudgmentShape): RouteDecision {
  const et = j.event?.event_type ?? 'OTHER';
  const toCorporateActions = et === 'CORP_ACTION';
  const toEventCalendar = et === 'RESULT' || et === 'REGULATION';
  let channel: Channel;
  switch (j.relevance) {
    case 'high':
      channel = 'instant';
      break;
    case 'medium':
      channel = 'digest';
      break;
    default:
      channel = 'journal';
  }
  const engagesStateMachinery = j.thesis_impact === 'breaks';
  if (engagesStateMachinery) channel = 'instant';
  return { channel, toCorporateActions, toEventCalendar, engagesStateMachinery };
}

/** Validate the LLM's JSON against the output contract; returns null if invalid. */
export function parseJudgment(raw: string): JudgmentShape | null {
  let obj: unknown;
  try {
    // tolerate code fences
    const cleaned = raw.trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
    obj = JSON.parse(cleaned);
  } catch {
    return null;
  }
  const j = obj as JudgmentShape;
  const relOk = ['high', 'medium', 'low', 'noise'].includes(j?.relevance);
  const impOk = ['confirms', 'challenges', 'breaks', 'neutral'].includes(j?.thesis_impact);
  const actOk = ['none', 'watch', 'review_entry_zones', 'review_thesis'].includes(j?.suggested_action);
  const confOk = ['low', 'medium', 'high'].includes(j?.confidence);
  if (!relOk || !impOk || !actOk || !confOk || typeof j.one_line !== 'string') return null;
  if (!j.event || typeof j.event.event_type !== 'string') return null;
  // one_line ≤ 30 words per contract; trim rather than reject
  const words = j.one_line.split(/\s+/);
  if (words.length > 30) j.one_line = words.slice(0, 30).join(' ') + '…';
  return j;
}
