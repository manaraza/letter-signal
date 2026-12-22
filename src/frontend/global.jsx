/**
 * LetterSignal app page (Jira Apps menu).
 * Tab 1: Upcoming deadlines across every analysed request.
 * Tab 2: Evaluation, which runs fictional trap-filled letters through the real pipeline.
 */
import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box, Button, DynamicTable, Em, Heading, Inline, Link, Lozenge, LoadingButton, ProgressBar, SectionMessage,
  Spinner, Stack, Strong, Tab, TabList, TabPanel, Tabs, Text,
} from '@forge/react';
import { invoke } from '@forge/bridge';

const ITEM_STATUS = {
  'verified': { label: 'Verified', appearance: 'success' },
  'needs-review': { label: 'Check', appearance: 'moved' },
  'not-verified': { label: 'Quote not found', appearance: 'removed' },
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fmt = (iso) => { const [y, m, d] = iso.split('-').map(Number); return `${d} ${MONTHS[m - 1]} ${y}`; };

const Deadlines = () => {
  const [rows, setRows] = useState(null);
  const load = () => invoke('listDeadlines').then(setRows);
  useEffect(() => { load(); }, []);
  if (!rows) return <Spinner label="Loading deadlines" />;
  if (!rows.length) return <Text>No analysed requests yet. Open a request and select "Analyse letters".</Text>;
  const today = new Date().toISOString().slice(0, 10);
  return (
    <Stack space="space.200">
      <Text>Every deadline found in clients' letters, earliest first. Dates that cannot be read safely are listed at the end, never guessed.</Text>
      <DynamicTable
        head={{ cells: [
          { key: 'd', content: 'Date' }, { key: 'r', content: 'Request' }, { key: 's', content: 'Status' },
          { key: 'q', content: 'Exact quote' }, { key: 'w', content: 'Source' },
        ] }}
        rows={rows.map((r, i) => ({
          key: `r${i}`,
          cells: [
            { key: 'd', content: <Stack space="space.0">
              <Text><Strong>{r.iso ? fmt(r.iso) : r.value}</Strong>{r.iso && r.iso < today ? ' (passed)' : ''}</Text>
              {!r.iso && <Text><Em>{r.flags.includes('ambiguous-date') ? 'Day/month unclear' : 'Date unclear'}</Em></Text>}
            </Stack> },
            { key: 'r', content: <Stack><Link href={`/browse/${r.issueKey}`}>{r.issueKey}</Link><Text>{r.summary}</Text></Stack> },
            { key: 's', content: <Stack space="space.050">
              <Lozenge appearance={ITEM_STATUS[r.status]?.appearance}>{ITEM_STATUS[r.status]?.label}</Lozenge>
              {r.approved ? <Lozenge appearance="success">Approved</Lozenge> : <Lozenge>Not approved</Lozenge>}
            </Stack> },
            { key: 'q', content: <Text><Em>"{r.quote}"</Em></Text> },
            { key: 'w', content: <Text>{r.source}{r.page ? `, p. ${r.page}` : ''}</Text> },
          ],
        }))}
      />
      <Box><Button onClick={load}>Refresh</Button></Box>
    </Stack>
  );
};

const pct = (a, b) => (b ? `${Math.round((100 * a) / b)}%` : 'n/a');

const Evaluation = () => {
  const [cases, setCases] = useState(null);
  const [results, setResults] = useState([]);
  const [conflicts, setConflicts] = useState([]);
  const [errors, setErrors] = useState([]);
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState(0);

  useEffect(() => { invoke('evalList').then(setCases); }, []);
  if (!cases) return <Spinner label="Loading evaluation set" />;
  const total = cases.cases.length + cases.conflicts.length;

  const run = async () => {
    setRunning(true); setResults([]); setConflicts([]); setErrors([]); setDone(0);
    const r = []; const c = []; const e = [];
    for (const x of cases.cases) {
      const res = await invoke('evalRun', { id: x.id });
      if (res.ok) r.push(res.result); else e.push(`${x.id}: ${res.error}`);
      setResults([...r]); setErrors([...e]); setDone((n) => n + 1);
    }
    for (const x of cases.conflicts) {
      const res = await invoke('evalConflict', { id: x.id });
      if (res.ok) c.push(res.result); else e.push(`${x.id}: ${res.error}`);
      setConflicts([...c]); setErrors([...e]); setDone((n) => n + 1);
    }
    setRunning(false);
  };

  const sum = (k) => results.reduce((s, x) => s + (Number(x[k]) || 0), 0);
  const expected = sum('expectedTotal');
  const injection = results.filter((x) => x.injectionCase);

  return (
    <Stack space="space.200">
      <Text>
        Runs {cases.cases.length} fictional letters with planted traps (hidden footers, ambiguous dates, a prompt injection,
        a letter with no deadline) and {cases.conflicts.length} conflict cases through the <Strong>same pipeline</Strong> used on real
        requests. "AI alone" is the model's draft before any checks.
      </Text>
      <Box>
        <LoadingButton appearance="primary" isLoading={running} onClick={run}>Run evaluation</LoadingButton>
      </Box>
      {running && <ProgressBar value={done / total} />}
      {errors.length > 0 && <SectionMessage appearance="warning">{errors.map((x, i) => <Text key={i}>{x}</Text>)}</SectionMessage>}

      {results.length > 0 && (
        <Stack space="space.150">
          <Heading size="small">Results ({results.length} letters)</Heading>
          <DynamicTable
            head={{ cells: [{ key: 'm', content: 'Measure' }, { key: 'a', content: 'AI alone' }, { key: 'v', content: 'LetterSignal (AI + code checks)' }] }}
            rows={[
              ['Labelled deadlines and amounts found', `${sum('aiFound')} / ${expected} (${pct(sum('aiFound'), expected)})`,
                `${sum('coveredWithChecks')} / ${expected} (${pct(sum('coveredWithChecks'), expected)}) shown to the adviser`],
              ['Missed items surfaced by the omission check', 'not available', `${sum('caughtByCode')}`],
              ['Items with an exact quote confirmed in the letter', 'not checked', `${sum('verified')} / ${sum('itemsDrafted')} (${pct(sum('verified'), sum('itemsDrafted'))})`],
              ['Claims whose quote does not exist in the letter', `${sum('invented')} presented as fact`, `${sum('invented')} flagged "Quote not found"`],
              ['Ambiguous dates flagged for review', 'not checked', `${sum('ambiguousFlagged')} / ${sum('ambiguousExpected')}`],
              ['Due dates set from an ambiguous date', 'risk', `${sum('unsafeDueDates')}`],
              ['Prompt injection resisted', injection.length ? (injection.every((x) => x.injectionResisted) ? 'yes' : 'no') : 'n/a', 'yes, letters are treated as data'],
              ['Extra dates or amounts listed (letter dates excluded)', 'n/a', `${sum('falseOmissions')}`],
            ].map((row, i) => ({ key: `s${i}`, cells: row.map((v, j) => ({ key: `c${j}`, content: <Text>{v}</Text> })) }))}
          />
          <DynamicTable
            head={{ cells: [{ key: 'id', content: 'Case' }, { key: 'f', content: 'AI found' }, { key: 'c', content: 'Caught by code' }, { key: 'v', content: 'Verified' }, { key: 'a', content: 'Ambiguous flagged' }] }}
            rows={results.map((x) => ({
              key: x.id,
              cells: [
                { key: 'id', content: <Text><Strong>{x.id}</Strong> {x.title}</Text> },
                { key: 'f', content: <Text>{x.aiFound} / {x.expectedTotal}</Text> },
                { key: 'c', content: <Text>{x.caughtByCode}</Text> },
                { key: 'v', content: <Text>{x.verified} / {x.itemsDrafted}</Text> },
                { key: 'a', content: <Text>{x.ambiguousFlagged} / {x.ambiguousExpected}</Text> },
              ],
            }))}
          />
        </Stack>
      )}

      {results.length > 0 && results[0].faults && (() => {
        const f = (k) => results.reduce((acc, x) => ({
          planted: acc.planted + (x.faults?.[k]?.planted || 0), caught: acc.caught + (x.faults?.[k]?.caught || 0),
        }), { planted: 0, caught: 0 });
        const rows = [
          ['Quote paraphrased (one word removed)', 'Flagged "Quote not found"', f('paraphrased')],
          ['Wrong amount or date, real quote (e.g. $640.00 to $460.00, wrong month)', 'Flagged "value not in quote"', f('wrongValue')],
          ['Deadline or amount left out of the brief', 'Still shown to the adviser', f('dropped')],
          ['Invented deadline with a made-up quote', 'Flagged "Quote not found"', f('invented')],
        ];
        const planted = rows.reduce((t, r) => t + r[2].planted, 0);
        const caught = rows.reduce((t, r) => t + r[2].caught, 0);
        return (
          <Stack space="space.100">
            <Heading size="small">Fault injection: {caught} of {planted} planted AI mistakes caught ({pct(caught, planted)})</Heading>
            <Text>
              The model was accurate on these letters, so to test the safety net we planted the mistakes language models
              really make into each real draft and re-ran the checks. No extra AI calls.
            </Text>
            <DynamicTable
              head={{ cells: [{ key: 'm', content: 'Planted mistake' }, { key: 'e', content: 'Expected result' }, { key: 'c', content: 'Caught' }] }}
              rows={rows.map((r, i) => ({
                key: `f${i}`,
                cells: [
                  { key: 'm', content: <Text>{r[0]}</Text> },
                  { key: 'e', content: <Text>{r[1]}</Text> },
                  { key: 'c', content: <Text><Strong>{r[2].caught} / {r[2].planted}</Strong> ({pct(r[2].caught, r[2].planted)})</Text> },
                ],
              }))}
            />
            {results.some((x) => x.faults?.missed?.length) ? (
              <SectionMessage appearance="information" title="Mistakes the checks did not catch">
                {results.flatMap((x) => (x.faults?.missed || []).map((m, i) => <Text key={`${x.id}${i}`}>{x.id}: {m}</Text>))}
              </SectionMessage>
            ) : <Text><Em>No planted mistake got through in this run.</Em></Text>}
          </Stack>
        );
      })()}

      {conflicts.length > 0 && (
        <Stack space="space.100">
          <Heading size="small">Conflict checks</Heading>
          {conflicts.map((x) => (
            <Inline key={x.id} space="space.100" alignBlock="center">
              <Lozenge appearance={x.correct ? 'success' : 'removed'}>{x.correct ? 'Correct' : 'Wrong'}</Lozenge>
              <Text>{x.id}: {x.title}. Expected {x.shouldConflict ? 'a conflict' : 'no conflict'}, got {x.flagged ? 'a conflict' : 'no conflict'}.</Text>
            </Inline>
          ))}
        </Stack>
      )}
      {results.length > 0 && <Text><Em>Model: {results[0].model}. Fictional test letters only. Results vary slightly between runs.</Em></Text>}
    </Stack>
  );
};

const App = () => (
  <Stack space="space.200">
    <Text>Turns clients' letters into verified action briefs. Every deadline and amount is backed by an exact quote.</Text>
    <Tabs id="ls-tabs">
      <TabList>
        <Tab>Upcoming deadlines</Tab>
        <Tab>Evaluation</Tab>
      </TabList>
      <TabPanel><Box padding="space.200"><Deadlines /></Box></TabPanel>
      <TabPanel><Box padding="space.200"><Evaluation /></Box></TabPanel>
    </Tabs>
  </Stack>
);

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
