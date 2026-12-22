/**
 * Rovo agent actions. They only READ verified briefs, so the agent can
 * never present an unverified AI guess as fact.
 */
import { getBrief, listIndexed } from './lib/store.js';

const STATUS_TEXT = {
  'ready': 'Ready: every item was verified against the letters',
  'needs-review': 'Needs review: the letters were read in full, but some items must be checked against the original',
  'review-incomplete': 'REVIEW INCOMPLETE: some letters could not be read, so information may be missing',
};

function conflictLines(brief, issueKey) {
  return (brief.conflicts || []).map((c) => `- ${c.reference}, ${c.period}: ${c.entries.map((e) => `${e.value} in ${e.sourceLabel}${e.issueKey && e.issueKey !== issueKey ? ` (${e.issueKey})` : ''}: "${e.quote}"`).join(' VERSUS ')}`);
}

function itemLine(i) {
  const page = i.page ? `page ${i.page}` : 'page unknown';
  const flags = i.flags?.length ? ` (${i.flags.join(', ')})` : '';
  return `- [${i.status}${flags}] ${i.type}: ${i.value}. Quote: "${i.quote}" (${i.sourceLabel}, ${page})`;
}

export async function getCaseBrief(payload) {
  const issueKey = payload?.issueKey || payload?.context?.jira?.issueKey;
  if (!issueKey) return 'Please tell me which request to look at, for example SUP-12.';
  const brief = await getBrief(issueKey);
  if (!brief) return `There is no LetterSignal brief for ${issueKey} yet. Open the request and select "Analyse letters" first.`;
  const parts = [
    `LetterSignal brief for ${issueKey} (${brief.summary || ''}). Status: ${STATUS_TEXT[brief.status] || brief.status}.`,
    brief.reviewReasons.length ? '' : 'Review complete: all attached letters were read. Do NOT describe this brief as "review incomplete".',
    brief.approval ? `Approved by an adviser on ${brief.approval.at.replace('T', ' ').slice(0, 16)} UTC.` : 'Not yet approved by an adviser.',
    brief.reviewReasons.length ? `REVIEW INCOMPLETE, some information may be missing: ${brief.reviewReasons.join('; ')}` : '',
    'Items:',
    ...brief.items.map(itemLine),
    brief.conflicts.length ? 'WARNING, the letters disagree. Show both values and ask the caseworker to confirm which is current:' : '',
    ...conflictLines(brief, issueKey),
    brief.omissions.length ? 'Dates and amounts in the letters that are not in the brief:' : '',
    ...brief.omissions.map((o) => `- ${o.text} (${o.sourceLabel}, page ${o.page}): "${o.context}"`),
  ];
  return parts.filter(Boolean).join('\n');
}

export async function listUpcomingDeadlines(payload) {
  const days = Number(payload?.days) > 0 ? Number(payload.days) : 14;
  const today = new Date().toISOString().slice(0, 10);
  const limit = new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
  const rows = [];
  const unclear = [];
  const warnings = [];
  for (const key of await listIndexed()) {
    const brief = await getBrief(key);
    if (!brief) continue;
    if (brief.conflicts?.length) {
      warnings.push(`- ${key} (${brief.summary || ''}): the letters disagree, so the amount to pay is not confirmed.`, ...conflictLines(brief, key));
    }
    for (const i of brief.items.filter((x) => x.type === 'deadline')) {
      if (i.status === 'verified' && i.iso && i.iso >= today && i.iso <= limit) {
        rows.push({ iso: i.iso, line: `- ${i.iso} | ${key}: ${i.value}. Quote: "${i.quote}" (${i.sourceLabel}, page ${i.page})` });
      } else if (i.status !== 'verified') {
        unclear.push(`- ${key}: ${i.value} [${i.status}: ${(i.flags || []).join(', ')}] "${i.quote}"`);
      }
    }
  }
  rows.sort((a, b) => a.iso.localeCompare(b.iso));
  return [
    rows.length ? `Verified deadlines in the next ${days} days:` : `No verified deadlines in the next ${days} days.`,
    ...rows.map((r) => r.line),
    unclear.length ? 'Deadlines that need checking against the original letter:' : '',
    ...unclear,
    warnings.length ? 'WARNING, letters disagree on these requests. Mention this next to their deadlines:' : '',
    ...warnings,
  ].filter(Boolean).join('\n');
}
