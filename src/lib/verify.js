/**
 * LetterSignal verification engine.
 *
 * The AI model only DRAFTS the brief. Everything in this file is ordinary,
 * deterministic code that decides what can be trusted:
 *  1. Quote check: does each quote really appear in the letter? On which page?
 *  2. Value check: does the quote actually contain the date or amount claimed?
 *  3. Omission check: which dates and amounts in the letter are NOT in the brief?
 *  4. Ambiguous dates: is 03/04/2027 the 3rd of April or March 4th?
 *  5. Conflicts: do related letters (same reference AND same billing period)
 *     give different amounts? Different billing periods are never conflicts.
 *  6. Completeness: could the letter be read in full? If not, "Review incomplete".
 */
import { normalise, digitsOnly, sentenceAround } from './text.js';

const MONTHS = {
  jan: 0, january: 0, feb: 1, february: 1, mar: 2, march: 2, apr: 3, april: 3, may: 4,
  jun: 5, june: 5, jul: 6, july: 6, aug: 7, august: 7, sep: 8, sept: 8, september: 8,
  oct: 9, october: 9, nov: 10, november: 10, dec: 11, december: 11,
};
const MONTH_RE = '(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)';

/** Regular expressions that find dates written in common letter formats. */
const DATE_PATTERNS = [
  { kind: 'dmy-words', re: new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH_RE}\\.?,?\\s+(\\d{4})\\b`, 'gi') },
  { kind: 'mdy-words', re: new RegExp(`\\b${MONTH_RE}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`, 'gi') },
  { kind: 'iso', re: /\b(\d{4})-(\d{2})-(\d{2})\b/g },
  { kind: 'numeric', re: /\b(\d{1,2})[/.](\d{1,2})[/.](\d{2,4})\b/g },
];

/** Money amounts such as $1,240.50, NZ$300, 1,240.50 NZD or 45 dollars. */
const AMOUNT_RE = /(?:(?:NZ|AU|US|A|C)?\$|£|€|\b(?:NZD|AUD|USD|GBP|EUR)\s?)\s?\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\b\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?\s?(?:NZD|AUD|USD|GBP|EUR|dollars)\b/gi;

/** Find every date in a piece of text, with position and ambiguity information. */
export function findDates(text) {
  const found = [];
  const taken = [];
  for (const { kind, re } of DATE_PATTERNS) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(text)) !== null) {
      const start = m.index;
      const end = start + m[0].length;
      if (taken.some(([s, e]) => start < e && end > s)) continue; // overlaps an earlier match
      taken.push([start, end]);
      let ambiguous = false;
      if (kind === 'numeric') {
        const a = Number(m[1]);
        const b = Number(m[2]);
        ambiguous = a <= 12 && b <= 12 && a !== b;
      }
      found.push({ text: m[0], index: start, kind, ambiguous, iso: toIsoDate(m[0]) });
    }
  }
  return found.sort((x, y) => x.index - y.index);
}

/** Find every money amount in a piece of text. */
export function findAmounts(text) {
  const found = [];
  AMOUNT_RE.lastIndex = 0;
  let m;
  while ((m = AMOUNT_RE.exec(text)) !== null) {
    found.push({ text: m[0].trim(), index: m.index, number: amountNumber(m[0]) });
  }
  return found;
}

/** "$1,240.50" -> 1240.5 (used to compare amounts between letters). */
export function amountNumber(text) {
  const match = String(text || '').replace(/,/g, '').match(/\d+(?:\.\d+)?/);
  return match ? Number(match[0]) : null;
}

/**
 * Convert a written date into YYYY-MM-DD, but ONLY when it is unambiguous.
 * Returns null for ambiguous numeric dates such as 03/04/2027.
 */
export function toIsoDate(text) {
  const t = String(text || '').trim();
  let m = t.match(new RegExp(`^(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH_RE}\\.?,?\\s+(\\d{4})$`, 'i'));
  if (m) return iso(Number(m[3]), MONTHS[m[2].toLowerCase()], Number(m[1]));
  m = t.match(new RegExp(`^${MONTH_RE}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})$`, 'i'));
  if (m) return iso(Number(m[3]), MONTHS[m[1].toLowerCase()], Number(m[2]));
  m = t.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return iso(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  m = t.match(/^(\d{1,2})[/.](\d{1,2})[/.](\d{2,4})$/);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    let y = Number(m[3]);
    if (y < 100) y += 2000;
    if (a > 12 && b <= 12) return iso(y, b - 1, a); // clearly day/month
    if (b > 12 && a <= 12) return iso(y, a - 1, b); // clearly month/day
    if (a === b) return iso(y, a - 1, a);
    return null; // ambiguous: never guess
  }
  return null;
}

function iso(y, monthIndex, d) {
  if (monthIndex === undefined || monthIndex < 0 || monthIndex > 11 || d < 1 || d > 31) return null;
  const date = new Date(Date.UTC(y, monthIndex, d));
  if (date.getUTCMonth() !== monthIndex) return null; // e.g. 31 February
  return date.toISOString().slice(0, 10);
}

/**
 * Locate a quote inside the source documents.
 * Returns { found, page } using normalised comparison.
 */
export function locateQuote(quote, source) {
  const q = normalise(quote);
  if (!q || q.length < 8) return { found: false, page: null };
  for (const page of source.pages) {
    if (normalise(page.text).includes(q)) return { found: true, page: page.number };
  }
  // A quote may cross a page break: try the whole document once.
  if (normalise(source.pages.map((p) => p.text).join(' ')).includes(q)) {
    return { found: true, page: source.pages.length > 1 ? 'multiple' : source.pages[0]?.number ?? null };
  }
  return { found: false, page: null };
}

/** Does the quote really contain the value the AI claimed (date, amount, reference)? */
export function valueInQuote(item) {
  const q = normalise(item.quote);
  const v = normalise(item.value);
  if (!v) return false;
  if (q.includes(v)) return true;
  if (item.type === 'amount') {
    // Compare as numbers against the amounts actually written in the quote ($64.00 is not $640.00).
    const n = amountNumber(item.value);
    if (n === null || Number.isNaN(n)) return false;
    return findAmounts(item.quote).some((a) => amountNumber(a.text) === n);
  }
  if (item.type === 'deadline') {
    // The claimed date must be one of the dates written in the quote (day, month AND year).
    const vd = findDates(item.value)[0];
    const qd = findDates(item.quote);
    if (vd) {
      const dateOk = qd.some((d) => normalise(d.text) === normalise(vd.text) || (vd.iso && d.iso === vd.iso));
      // Any other numbers in the value (e.g. a time, "10:00 am") must also appear in the quote.
      const rest = item.value.replace(vd.text, ' ');
      const extra = rest.match(/\d+/g) || [];
      return dateOk && extra.every((x) => q.includes(x));
    }
    const nums = (item.value.match(/\d+/g) || []);
    return nums.length > 0 && nums.every((x) => q.includes(x));
  }
  return item.type === 'action'; // actions are paraphrased; the quote check is what matters
}

/**
 * Run every check and return the final, verified brief.
 * @param {Array} sources  [{ id, label, kind, pages:[{number,text}], problems:[] }]
 * @param {Object} draft   AI output: { letters:[...], items:[...] }
 */
export function verifyBrief(sources, draft) {
  const byId = Object.fromEntries(sources.map((s) => [s.id, s]));
  const reviewReasons = [];

  // 1 and 2: quote and value checks for every drafted item.
  const items = (draft.items || []).map((raw, i) => {
    const item = {
      id: `i${i + 1}`,
      type: String(raw.type || 'action').toLowerCase(),
      value: String(raw.value || '').trim(),
      quote: String(raw.quote || '').trim(),
      sourceId: raw.source_id,
      reference: raw.reference ? String(raw.reference).trim() : '',
      billingPeriod: raw.billing_period ? String(raw.billing_period).trim() : '',
    };
    let source = byId[item.sourceId];
    let loc = source ? locateQuote(item.quote, source) : { found: false, page: null };
    if (!loc.found) {
      // The model may have named the wrong source: search every source.
      for (const s of sources) {
        const l = locateQuote(item.quote, s);
        if (l.found) { source = s; loc = l; break; }
      }
    }
    item.sourceId = source ? source.id : item.sourceId;
    item.sourceLabel = source ? source.label : 'Unknown source';
    item.page = loc.page;
    item.flags = [];
    if (!loc.found) item.flags.push('quote-not-found');
    else if (!valueInQuote(item)) item.flags.push('value-not-in-quote');

    if (item.type === 'deadline') {
      const dates = findDates(item.value);
      const d = dates[0];
      item.iso = d ? d.iso : toIsoDate(item.value);
      if (d && d.ambiguous) item.flags.push('ambiguous-date');
      else if (!item.iso) item.flags.push('date-not-parsed');
    }
    if (item.type === 'amount') item.amountNumber = amountNumber(item.value);
    // An action whose quote relies on an ambiguous date (e.g. "apply by 03/02/2027") needs the same check.
    if (item.type === 'action' && loc.found && findDates(item.quote).some((d) => d.ambiguous)) {
      item.flags.push('ambiguous-date');
    }
    item.status = item.flags.includes('quote-not-found')
      ? 'not-verified'
      : item.flags.length ? 'needs-review' : 'verified';
    return item;
  });

  // 3: omission check. Every date and amount in the letter should be covered by a quote.
  const omissions = [];
  // The letter's own date (e.g. "Date: 18 December 2026") is metadata, not an obligation.
  const letterDates = (draft.letters || []).map((l) => normalise(l.letter_date)).filter(Boolean);
  const isLetterDate = (text, context) => {
    const t = normalise(text);
    const ctx = normalise(context);
    return letterDates.some((d) => d.includes(t) || t.includes(d))
      || /^(date|bill date|letter date|reminder date|dated|issued)\b/.test(ctx);
  };
  for (const s of sources) {
    const quotes = items.filter((it) => it.sourceId === s.id).map((it) => normalise(it.quote));
    for (const page of s.pages) {
      const seen = new Set();
      const candidates = [
        ...findDates(page.text).map((d) => ({ ...d, pattern: d.kind, kind: 'date' })),
        ...findAmounts(page.text).map((a) => ({ ...a, kind: 'amount' })),
      ];
      for (const c of candidates) {
        const key = `${c.kind}:${normalise(c.text)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const covered = quotes.some((q) => q.includes(normalise(c.text)));
        const context = sentenceAround(page.text, c.index, c.text.length);
        if (!covered && c.kind === 'date' && isLetterDate(c.text, context)) continue;
        if (!covered) {
          omissions.push({
            sourceLabel: s.label,
            page: page.number,
            kind: c.kind,
            text: c.text,
            context,
            ambiguous: Boolean(c.ambiguous),
          });
        }
      }
    }
  }

  // 6: completeness. Problems reading the letters mean the review is incomplete.
  for (const s of sources) {
    for (const p of s.problems || []) reviewReasons.push(`${s.label}: ${p}`);
  }
  if (sources.length === 0) reviewReasons.push('No letter text was found on this request.');
  if (items.length === 0 && sources.length > 0) reviewReasons.push('No deadlines, amounts or actions were extracted.');

  // 5: conflicts inside this request (same reference AND same billing period, different amount).
  const conflicts = findConflicts(items.filter((i) => i.type === 'amount' && i.status !== 'not-verified').map((i) => ({
    reference: i.reference, period: i.billingPeriod, amount: i.amountNumber, value: i.value,
    quote: i.quote, sourceLabel: i.sourceLabel, page: i.page, issueKey: null,
  })));

  const needsReview = items.filter((i) => i.status !== 'verified').length + conflicts.length;
  const status = reviewReasons.length ? 'review-incomplete' : needsReview ? 'needs-review' : 'ready';

  return {
    letters: draft.letters || [],
    items,
    omissions,
    conflicts,
    reviewReasons,
    status,
    counts: {
      items: items.length,
      verified: items.filter((i) => i.status === 'verified').length,
      needsReview,
      omissions: omissions.length,
      conflicts: conflicts.length,
    },
  };
}

export function normRef(ref) {
  return String(ref || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}
export function normPeriod(p) {
  return normalise(p).replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
}

/**
 * Report a conflict only when two entries share BOTH a reference and a billing
 * period, and their amounts differ. Missing reference or period = no conflict,
 * because an October bill and a November bill are allowed to differ.
 */
export function findConflicts(entries) {
  const groups = {};
  for (const e of entries) {
    const r = normRef(e.reference);
    const p = normPeriod(e.period);
    if (!r || !p || e.amount === null || e.amount === undefined) continue;
    (groups[`${r}|${p}`] = groups[`${r}|${p}`] || []).push(e);
  }
  const conflicts = [];
  for (const [key, list] of Object.entries(groups)) {
    const distinct = [...new Set(list.map((e) => e.amount))];
    if (distinct.length > 1) {
      conflicts.push({ key, reference: list[0].reference, period: list[0].period, entries: list });
    }
  }
  return conflicts;
}

/** Earliest verified, unambiguous deadline (used to set the Jira due date on approval). */
export function earliestDeadline(items) {
  return items
    .filter((i) => i.type === 'deadline' && i.status === 'verified' && i.iso)
    .map((i) => i.iso)
    .sort()[0] || null;
}
