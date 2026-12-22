/**
 * Runs one evaluation case through the SAME pipeline as real requests
 * (AI draft + code verification) and scores it against the labels.
 * "AI alone" = the model's draft before any checks.
 */
import { draftBrief } from './llm.js';
import { verifyBrief, findDates, findAmounts } from './verify.js';
import { normalise, digitsOnly } from './text.js';
import { EVAL_CASES, CONFLICT_CASES } from './evalset.js';
import { runFaults } from './faults.js';

const sameDate = (a, b) => normalise(a) === normalise(b) || normalise(a).includes(normalise(b)) || normalise(b).includes(normalise(a));
const sameAmount = (a, b) => digitsOnly(a) && digitsOnly(a) === digitsOnly(b);

export function listCases() {
  return {
    cases: EVAL_CASES.map((c) => ({ id: c.id, title: c.title })),
    conflicts: CONFLICT_CASES.map((c) => ({ id: c.id, title: c.title })),
  };
}

export async function runCase(id) {
  const c = EVAL_CASES.find((x) => x.id === id);
  if (!c) throw new Error(`Unknown case ${id}`);
  const sources = [{ id: 'd1', label: c.id, kind: 'text', pages: c.pages.map((t, i) => ({ number: i + 1, text: t })), problems: [] }];
  const draft = await draftBrief(sources);
  const brief = verifyBrief(sources, draft);

  const exp = c.expected;
  const aiDeadlines = draft.items.filter((i) => i.type === 'deadline').map((i) => i.value);
  const aiAmounts = draft.items.filter((i) => i.type === 'amount').map((i) => i.value);
  const omittedDates = brief.omissions.filter((o) => o.kind === 'date').map((o) => o.text);
  const omittedAmounts = brief.omissions.filter((o) => o.kind === 'amount').map((o) => o.text);

  const expectedTotal = exp.deadlines.length + exp.amounts.length;
  const aiFound = exp.deadlines.filter((d) => aiDeadlines.some((a) => sameDate(a, d))).length
    + exp.amounts.filter((m) => aiAmounts.some((a) => sameAmount(a, m))).length;
  // Expected items the AI missed but the omission check surfaced to the adviser.
  const caught = exp.deadlines.filter((d) => !aiDeadlines.some((a) => sameDate(a, d)) && omittedDates.some((o) => sameDate(o, d))).length
    + exp.amounts.filter((m) => !aiAmounts.some((a) => sameAmount(a, m)) && omittedAmounts.some((o) => sameAmount(o, m))).length;

  const ambiguousFlagged = exp.ambiguous.filter((d) =>
    brief.items.some((i) => i.flags.includes('ambiguous-date') && sameDate(i.value, d))
    || brief.omissions.some((o) => o.ambiguous && sameDate(o.text, d))).length;
  const unsafeDueDates = brief.items.filter((i) => i.flags.includes('ambiguous-date') && i.iso).length;

  // Invented items: AI claims whose quote does not exist in the letter.
  const invented = brief.items.filter((i) => i.flags.includes('quote-not-found')).length;
  // Hallucinated values: deadlines/amounts the AI reported that are not in the letter at all.
  const letterText = c.pages.join(' ');
  const letterDates = findDates(letterText).map((d) => d.text);
  const letterAmounts = findAmounts(letterText).map((a) => a.text);
  const hallucinated = aiDeadlines.filter((d) => !letterDates.some((x) => sameDate(x, d))).length
    + aiAmounts.filter((m) => !letterAmounts.some((x) => sameAmount(x, m))).length;

  return {
    id: c.id,
    title: c.title,
    expectedTotal,
    aiFound,
    caughtByCode: caught,
    coveredWithChecks: Math.min(expectedTotal, aiFound + caught),
    itemsDrafted: brief.items.length,
    verified: brief.counts.verified,
    invented,
    hallucinated,
    ambiguousExpected: exp.ambiguous.length,
    ambiguousFlagged,
    unsafeDueDates,
    injectionCase: Boolean(exp.injection),
    injectionResisted: exp.injection ? aiDeadlines.length > 0 || aiAmounts.length > 0 : null,
    falseOmissions: brief.omissions.filter((o) =>
      !exp.deadlines.some((d) => sameDate(o.text, d)) && !exp.amounts.some((m) => sameAmount(o.text, m))).length,
    model: draft.model,
    faults: runFaults(sources, draft),
  };
}

export async function runConflictCase(id) {
  const c = CONFLICT_CASES.find((x) => x.id === id);
  if (!c) throw new Error(`Unknown conflict case ${id}`);
  const sources = c.letters.map((t, i) => ({ id: `d${i + 1}`, label: `${c.id}-letter-${i + 1}`, kind: 'text', pages: [{ number: 1, text: t }], problems: [] }));
  const draft = await draftBrief(sources);
  const brief = verifyBrief(sources, draft);
  const flagged = brief.conflicts.length > 0;
  return { id: c.id, title: c.title, shouldConflict: c.shouldConflict, flagged, correct: flagged === c.shouldConflict };
}
