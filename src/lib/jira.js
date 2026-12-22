/**
 * Reading letters from a Jira / JSM request.
 * Sources are: the request description, plus PDF and .txt attachments.
 * Each source is split into pages so the brief can show page numbers.
 */
import api, { route } from '@forge/api';
import { adfToText } from './text.js';

const MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024; // 8 MB
const MAX_CHARS_PER_SOURCE = 60000;

export async function getIssue(issueKey) {
  const res = await api.asUser().requestJira(
    route`/rest/api/3/issue/${issueKey}?fields=summary,description,attachment,duedate`
  );
  if (!res.ok) throw new Error(`Could not read ${issueKey} (HTTP ${res.status}).`);
  return res.json();
}

/** Extract text from a PDF, page by page. Scanned pages have no text layer. */
async function pdfPages(buffer) {
  const { getDocumentProxy, extractText } = await import('unpdf');
  const pdf = await getDocumentProxy(new Uint8Array(buffer));
  const { text } = await extractText(pdf, { mergePages: false });
  return (Array.isArray(text) ? text : [text]).map((t, i) => ({ number: i + 1, text: t || '' }));
}

async function downloadAttachment(id) {
  const res = await api.asUser().requestJira(route`/rest/api/3/attachment/content/${id}?redirect=false`);
  if (!res.ok) throw new Error(`download failed (HTTP ${res.status})`);
  return res.arrayBuffer();
}

/** Build the list of sources (letters) for a request. */
export async function collectSources(issue) {
  const sources = [];
  const description = adfToText(issue.fields.description).trim();
  if (description.length > 20) {
    sources.push({ id: 'desc', label: 'Request description', kind: 'text', pages: [{ number: 1, text: description }], problems: [] });
  }

  const attachments = issue.fields.attachment || [];
  let n = 0;
  for (const a of attachments) {
    const name = a.filename || 'attachment';
    const isPdf = (a.mimeType || '').includes('pdf') || name.toLowerCase().endsWith('.pdf');
    const isTxt = (a.mimeType || '').startsWith('text/') || name.toLowerCase().endsWith('.txt');
    if (!isPdf && !isTxt) continue;
    n += 1;
    const source = { id: `a${n}`, label: name, kind: isPdf ? 'pdf' : 'text', pages: [], problems: [] };
    if (a.size > MAX_ATTACHMENT_BYTES) {
      source.problems.push('file is too large to read (over 8 MB)');
      sources.push(source);
      continue;
    }
    try {
      const buffer = await downloadAttachment(a.id);
      source.pages = isPdf
        ? await pdfPages(buffer)
        : [{ number: 1, text: Buffer.from(buffer).toString('utf8') }];
      const empty = source.pages.filter((p) => p.text.trim().length < 20).map((p) => p.number);
      if (empty.length) source.problems.push(`page ${empty.join(', ')} has no readable text (possibly a scanned image)`);
      let total = 0;
      source.pages = source.pages.map((p) => {
        const room = Math.max(0, MAX_CHARS_PER_SOURCE - total);
        if (p.text.length > room) source.problems.push(`text after page ${p.number} was cut because the file is very long`);
        const text = p.text.slice(0, room);
        total += text.length;
        return { number: p.number, text };
      }).filter((p) => p.text.length > 0);
    } catch (e) {
      source.problems.push(`could not be read (${e.message})`);
    }
    sources.push(source);
  }
  return sources;
}

/** Add an INTERNAL comment (visible to agents only on JSM) summarising the approved brief. */
export async function addInternalComment(issueKey, lines) {
  const body = {
    type: 'doc',
    version: 1,
    content: lines.map((line) => ({ type: 'paragraph', content: [{ type: 'text', text: line }] })),
  };
  const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ body, properties: [{ key: 'sd.public.comment', value: { internal: true } }] }),
  });
  return res.ok;
}

/** Set the Jira due date. Returns false if the field is not available on this request type. */
export async function setDueDate(issueKey, isoDate) {
  const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: { duedate: isoDate } }),
  });
  return res.ok;
}
