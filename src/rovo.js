/**
 * Rovo agent actions. They only READ verified briefs, so the agent can
 * never present an unverified AI guess as fact.
 */
import { getBrief, listIndexed } from './lib/store.js';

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
    `LetterSignal brief for ${issueKey} (${brief.summary || ''}). Status: ${brief.status}.`,
    brief.approval ? `Approved by an adviser on ${brief.approval.at.slice(0, 10)}.` : 'Not yet approved by an adviser.',
    brief.reviewReasons.length ? `REVIEW INCOMPLETE, some information may be missing: ${brief.reviewReasons.join('; ')}` : '',
    'Items:',
    ...brief.items.map(itemLine),
    brief.conflicts.length ? 'Differences between letters:' : '',
    ...brief.conflicts.map((c) => `- ${c.reference}, ${c.period}: ${c.entries.map((e) => `${e.value} in ${e.sourceLabel}${e.issueKey && e.issueKey !== issueKey ? ` (${e.issueKey})` : ''}: "${e.quote}"`).join(' VERSUS ')}`),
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
  for (const key of await listIndexed()) {
    const brief = await getBrief(key);
    if (!brief) continue;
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
  ].filter(Boolean).join('\n');
}
