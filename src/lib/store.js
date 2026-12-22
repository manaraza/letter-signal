/**
 * Storage (Forge Key-Value Store, data stays on Atlassian).
 *  brief:<KEY>      the verified brief for one request
 *  refidx:<REF>     amounts seen for a reference number, across requests (for conflict checks)
 *  briefs:index     list of request keys that have a brief (for "upcoming deadlines")
 */
import { kvs } from '@forge/kvs';
import { normRef } from './verify.js';

export const getBrief = (issueKey) => kvs.get(`brief:${issueKey}`);
export const saveBrief = (issueKey, brief) => kvs.set(`brief:${issueKey}`, brief);

export async function addToIndex(issueKey) {
  const list = (await kvs.get('briefs:index')) || [];
  if (!list.includes(issueKey)) {
    list.push(issueKey);
    await kvs.set('briefs:index', list.slice(-500));
  }
}
export async function listIndexed() {
  return (await kvs.get('briefs:index')) || [];
}

/** Replace this request's entries for each reference and return entries from OTHER requests. */
export async function updateReferenceIndex(issueKey, entries) {
  const others = [];
  const refs = [...new Set(entries.map((e) => normRef(e.reference)).filter(Boolean))];
  for (const r of refs) {
    const key = `refidx:${r}`;
    const existing = ((await kvs.get(key)) || []).filter((e) => e.issueKey !== issueKey);
    others.push(...existing);
    const mine = entries.filter((e) => normRef(e.reference) === r);
    await kvs.set(key, [...existing, ...mine].slice(-200));
  }
  return others;
}
