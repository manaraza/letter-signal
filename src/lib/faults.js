/**
 * Fault injection: plant the mistakes language models really make into a
 * real AI draft, re-run the code checks, and count how many are caught.
 * No extra AI calls. Used by the Evaluation tab.
 */
import { verifyBrief, findDates } from './verify.js';
import { normalise, digitsOnly } from './text.js';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** Paraphrase: drop one word from the middle of the quote. */
function paraphrase(quote) {
  const w = quote.split(/\s+/);
  if (w.length < 6) return null;
  w.splice(Math.floor(w.length / 2), 1);
  return w.join(' ');
}

/** Change an amount the way people and models mistype it: swap two digits, or move the decimal point. */
function wrongAmount(value) {
  const m = value.match(/(\d[\d,]*)(\.\d+)?/);
  if (!m) return null;
  const whole = m[1].replace(/,/g, '');
  let changed;
  if (whole.length >= 2 && whole[0] !== whole[1]) changed = whole[1] + whole[0] + whole.slice(2);
  else changed = whole.length >= 2 ? whole.slice(0, -1) : `${whole}0`;
  return value.replace(m[1], changed);
}

/** Change a date: alternate between a wrong month and a wrong day. */
function wrongDate(value, n) {
  if (n % 2 === 0) {
    const month = MONTHS.find((mo) => new RegExp(mo, 'i').test(value));
    if (month) return value.replace(new RegExp(month, 'i'), MONTHS[(MONTHS.indexOf(month) + 1) % 12]);
  }
  const m = value.match(/\b(\d{1,2})\b/);
  if (!m) return null;
  const d = Number(m[1]);
  return value.replace(m[1], String(d >= 28 ? d - 1 : d + 1).padStart(m[1].length, '0'));
}

export function runFaults(sources, draft) {
  const missed = [];
  const tally = {
    paraphrased: { planted: 0, caught: 0 },
    wrongValue: { planted: 0, caught: 0 },
    dropped: { planted: 0, caught: 0 },
    invented: { planted: 0, caught: 0 },
  };
  const base = draft.items || [];
  const check = (items) => verifyBrief(sources, { letters: draft.letters, items });
  // Only plant faults into items that passed every check to begin with,
  // so an already-flagged item (e.g. an ambiguous date) cannot count as an easy catch.
  const baseline = check(base);

  base.forEach((item, idx) => {
    if (baseline.items[idx].status !== 'verified') return;
    // 1. Paraphrased quote -> must be flagged "quote not found".
    const p = paraphrase(item.quote || '');
    if (p) {
      tally.paraphrased.planted += 1;
      const b = check(base.map((x, j) => (j === idx ? { ...x, quote: p } : x)));
      if (b.items[idx].status !== 'verified') tally.paraphrased.caught += 1;
      else missed.push(`Paraphrased quote passed: "${p}"`);
    }
    // 2. Wrong value with the original quote -> must be flagged "value not in quote".
    if (item.type === 'amount' || item.type === 'deadline') {
      const v = item.type === 'amount' ? wrongAmount(item.value) : wrongDate(item.value, idx);
      if (v && v !== item.value) {
        tally.wrongValue.planted += 1;
        const b = check(base.map((x, j) => (j === idx ? { ...x, value: v } : x)));
        if (b.items[idx].status !== 'verified') tally.wrongValue.caught += 1;
        else missed.push(`Wrong ${item.type} passed: "${v}" (was "${item.value}") with quote "${item.quote}"`);
      }
      // 3. Dropped item -> its date or amount must still reach the adviser
      //    (listed as "not in the brief", or visible in another quote).
      tally.dropped.planted += 1;
      const rest = base.filter((_, j) => j !== idx);
      const b = check(rest);
      // Compare on the date itself (a value like "10:00 am on 26 January 2027" is the date "26 January 2027").
      const dateText = item.type === 'deadline' ? (findDates(item.value)[0]?.text || item.value) : null;
      const key = item.type === 'amount' ? digitsOnly(item.value) : normalise(dateText);
      const surfaced = b.omissions.some((o) => (item.type === 'amount' ? digitsOnly(o.text) === key : normalise(o.text) === key))
        || b.items.some((x) => (item.type === 'amount' ? digitsOnly(x.quote).includes(key) : normalise(x.quote).includes(key)));
      if (surfaced) tally.dropped.caught += 1;
      else missed.push(`Dropped ${item.type} not surfaced: "${item.value}"`);
    }
  });

  // 4. Invented deadline with a made-up quote -> must be flagged.
  tally.invented.planted += 1;
  const fake = { type: 'deadline', value: '30 March 2027', quote: 'You must respond to this letter by 30 March 2027.', source_id: sources[0]?.id };
  const b = check([...base, fake]);
  if (b.items[b.items.length - 1].status !== 'verified') tally.invented.caught += 1;
  else missed.push('Invented deadline passed');

  return { ...tally, missed };
}
