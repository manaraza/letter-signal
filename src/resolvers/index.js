/**
 * Backend functions called by the panel (via invoke in the frontend).
 *   getBrief  -> load the saved brief
 *   analyse   -> read letters, AI draft, code verification, conflict check, save
 *   approve   -> adviser approval: audit record, internal comment, due date
 */
import Resolver from '@forge/resolver';
import { getIssue, collectSources, addInternalComment, setDueDate } from '../lib/jira.js';
import { draftBrief } from '../lib/llm.js';
import { verifyBrief, findConflicts, earliestDeadline, normRef } from '../lib/verify.js';
import { getBrief, saveBrief, addToIndex, updateReferenceIndex, listIndexed } from '../lib/store.js';
import { listCases, runCase, runConflictCase } from '../lib/evaluate.js';

const resolver = new Resolver();

/** The issue key comes from the panel's context, or from the payload. */
const keyFrom = (req) => req.payload?.issueKey || req.context?.extension?.issue?.key;

resolver.define('getBrief', async (req) => {
  const issueKey = keyFrom(req);
  return { issueKey, brief: (await getBrief(issueKey)) || null };
});

resolver.define('analyse', async (req) => {
  const issueKey = keyFrom(req);
  const started = Date.now();
  try {
    const issue = await getIssue(issueKey);
    const sources = await collectSources(issue);
    const draft = sources.length && sources.some((s) => s.pages.length)
      ? await draftBrief(sources.filter((s) => s.pages.length))
      : { letters: [], items: [], model: null, usage: null };

    const brief = verifyBrief(sources, draft);

    // Cross-request conflict check: same reference AND same billing period, different amount.
    const mine = brief.items
      .filter((i) => i.type === 'amount' && i.status !== 'not-verified' && normRef(i.reference) && i.billingPeriod)
      .map((i) => ({ issueKey, reference: i.reference, period: i.billingPeriod, amount: i.amountNumber, value: i.value,
        quote: i.quote, sourceLabel: i.sourceLabel, page: i.page }));
    const others = await updateReferenceIndex(issueKey, mine);
    const crossConflicts = findConflicts([...mine, ...others])
      .filter((c) => c.entries.some((e) => e.issueKey === issueKey) && c.entries.some((e) => e.issueKey && e.issueKey !== issueKey));
    const seen = new Set(brief.conflicts.map((c) => c.key));
    for (const c of crossConflicts) if (!seen.has(c.key)) brief.conflicts.push(c);
    brief.counts.conflicts = brief.conflicts.length;
    brief.counts.needsReview = brief.items.filter((i) => i.status !== 'verified').length + brief.conflicts.length;
    if (brief.status !== 'review-incomplete') brief.status = brief.counts.needsReview ? 'needs-review' : 'ready';

    const previous = await getBrief(issueKey);
    brief.issueKey = issueKey;
    brief.summary = issue.fields.summary;
    brief.sources = sources.map((s) => ({ id: s.id, label: s.label, kind: s.kind, pages: s.pages.length, problems: s.problems }));
    brief.model = draft.model;
    brief.usage = draft.usage;
    brief.analysedAt = new Date().toISOString();
    brief.engine = 'v2.6';
    brief.durationMs = Date.now() - started;
    brief.approval = null; // a new analysis always needs a new approval
    brief.audit = [...(previous?.audit || []), { at: brief.analysedAt, by: req.context.accountId, event: 'analysed', status: brief.status }].slice(-50);

    await saveBrief(issueKey, brief);
    await addToIndex(issueKey);
    return { ok: true, brief };
  } catch (e) {
    console.error('LetterSignal analyse failed', e);
    return { ok: false, error: e.message || String(e) };
  }
});

resolver.define('approve', async (req) => {
  const issueKey = keyFrom(req);
  const brief = await getBrief(issueKey);
  if (!brief) return { ok: false, error: 'Analyse the letters first.' };

  const at = new Date().toISOString();
  const due = earliestDeadline(brief.items);
  const lines = [
    `LetterSignal brief approved by an adviser (${at.replace('T', ' ').slice(0, 16)} UTC). Status at approval: ${brief.status}.`,
    ...brief.items
      .filter((i) => i.type !== 'reference')
      .map((i) => `[${i.status}] ${i.type}: ${i.value} | "${i.quote}" (${i.sourceLabel}, page ${i.page ?? '?'})`),
    ...brief.conflicts.map((c) => `[conflict] ${c.reference} ${c.period}: ${c.entries.map((e) => e.value).join(' vs ')}`),
    ...(brief.reviewReasons.length ? [`Review incomplete: ${brief.reviewReasons.join('; ')}`] : []),
  ];
  const commented = await addInternalComment(issueKey, lines).catch(() => false);
  const dueDateSet = due ? await setDueDate(issueKey, due).catch(() => false) : false;

  brief.approval = { by: req.context.accountId, at, statusAtApproval: brief.status, dueDate: dueDateSet ? due : null, commented };
  brief.audit = [...(brief.audit || []), { at, by: req.context.accountId, event: 'approved', status: brief.status }].slice(-50);
  await saveBrief(issueKey, brief);
  return { ok: true, brief };
});

/** All deadlines across analysed requests, for the "Upcoming deadlines" tab. */
resolver.define('listDeadlines', async () => {
  const rows = [];
  for (const key of await listIndexed()) {
    const brief = await getBrief(key);
    if (!brief) continue;
    for (const i of brief.items.filter((x) => x.type === 'deadline')) {
      rows.push({
        issueKey: key, summary: brief.summary, value: i.value, iso: i.iso || null, status: i.status,
        flags: i.flags || [], quote: i.quote, source: i.sourceLabel, page: i.page,
        approved: Boolean(brief.approval), briefStatus: brief.status,
      });
    }
  }
  rows.sort((a, b) => (a.iso ? 0 : 1) - (b.iso ? 0 : 1) || String(a.iso).localeCompare(String(b.iso)));
  return rows;
});

/** Evaluation: list cases, then run one case per call (keeps each call under the time limit). */
resolver.define('evalList', async () => listCases());
resolver.define('evalRun', async (req) => {
  try { return { ok: true, result: await runCase(req.payload.id) }; }
  catch (e) { console.error('eval failed', e); return { ok: false, error: e.message, id: req.payload.id }; }
});
resolver.define('evalConflict', async (req) => {
  try { return { ok: true, result: await runConflictCase(req.payload.id) }; }
  catch (e) { console.error('eval conflict failed', e); return { ok: false, error: e.message, id: req.payload.id }; }
});

export const handler = resolver.getDefinitions();
