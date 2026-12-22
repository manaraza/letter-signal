/**
 * LetterSignal panel (UI Kit). Shown on every Jira / JSM request.
 * Flow: Analyse letters -> review the verified brief -> Approve.
 */
import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box, Button, DynamicTable, Em, Heading, Inline, Lozenge, LoadingButton, SectionMessage,
  Spinner, Stack, Strong, Text, User, Badge,
} from '@forge/react';
import { invoke } from '@forge/bridge';

const STATUS = {
  'ready': { label: 'Ready for approval', appearance: 'success' },
  'needs-review': { label: 'Needs review', appearance: 'moved' },
  'review-incomplete': { label: 'Review incomplete', appearance: 'removed' },
};
const ITEM_STATUS = {
  'verified': { label: 'Verified', appearance: 'success' },
  'needs-review': { label: 'Check', appearance: 'moved' },
  'not-verified': { label: 'Quote not found', appearance: 'removed' },
};
const FLAG_TEXT = {
  'quote-not-found': 'quote not found in the letter',
  'value-not-in-quote': 'value is not in the quote',
  'ambiguous-date': 'date format ambiguous (day/month?)',
  'date-not-parsed': 'date could not be read',
};
const TYPE_LABEL = { deadline: 'Deadline', amount: 'Amount', action: 'Action', reference: 'Reference' };

/** Deadlines with clear dates first (earliest first), then ambiguous dates, then everything else. */
function sortItems(items) {
  const rank = (i) => (i.type === 'deadline' ? (i.iso ? 0 : 1) : i.type === 'amount' ? 2 : i.type === 'action' ? 3 : 4);
  return [...items].sort((a, b) => rank(a) - rank(b) || String(a.iso || '').localeCompare(String(b.iso || '')));
}

const App = () => {
  const [brief, setBrief] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(null); // 'analyse' | 'approve'
  const [error, setError] = useState(null);

  useEffect(() => {
    invoke('getBrief').then((r) => setBrief(r?.brief || null)).catch((e) => setError(e.message)).finally(() => setLoading(false));
  }, []);

  const run = async (name) => {
    setBusy(name);
    setError(null);
    try {
      const r = await invoke(name);
      if (r?.ok) setBrief(r.brief);
      else setError(r?.error || 'Something went wrong.');
    } catch (e) {
      setError(e.message || String(e));
    } finally {
      setBusy(null);
    }
  };

  if (loading) return <Spinner label="Loading LetterSignal" />;

  if (!brief) {
    return (
      <Stack space="space.200">
        <Text>
          LetterSignal reads the letters on this request (description, PDF and .txt attachments) and builds a brief of
          deadlines, amounts and required actions. <Strong>Every item is checked against an exact quote from the letter.</Strong>
        </Text>
        {error && <SectionMessage appearance="error"><Text>{error}</Text></SectionMessage>}
        <Box>
          <LoadingButton appearance="primary" isLoading={busy === 'analyse'} onClick={() => run('analyse')}>
            Analyse letters
          </LoadingButton>
        </Box>
      </Stack>
    );
  }

  const status = STATUS[brief.status] || STATUS['needs-review'];
  const items = sortItems(brief.items || []);
  const actionRows = items.filter((i) => i.type !== 'reference').map((i) => ({
    key: i.id,
    cells: [
      { key: 'type', content: <Text>{TYPE_LABEL[i.type] || i.type}</Text> },
      { key: 'value', content: <Text><Strong>{i.value}</Strong></Text> },
      { key: 'status', content: <Lozenge appearance={ITEM_STATUS[i.status]?.appearance}>{ITEM_STATUS[i.status]?.label}</Lozenge> },
      { key: 'quote', content: <Text><Em>"{i.quote}"</Em></Text> },
      { key: 'where', content: <Text>{i.sourceLabel}{i.page ? `, p. ${i.page}` : ''}</Text> },
    ],
  }));
  const refs = items.filter((i) => i.type === 'reference');
  const review = items.filter((i) => i.status !== 'verified');

  return (
    <Stack space="space.200">
      <Inline space="space.100" alignBlock="center" shouldWrap>
        <Lozenge appearance={status.appearance} isBold>{status.label}</Lozenge>
        <Badge>{brief.counts.items}</Badge><Text>items</Text>
        <Badge appearance="added">{brief.counts.verified}</Badge><Text>verified</Text>
        <Badge appearance="important">{brief.items.filter((i) => i.status !== 'verified').length}</Badge><Text>need review</Text>
        {brief.conflicts?.length > 0 && <><Badge appearance="important">{brief.conflicts.length}</Badge><Text>{brief.conflicts.length === 1 ? 'conflict' : 'conflicts'}</Text></>}
        <Badge>{brief.counts.omissions}</Badge><Text>not in brief</Text>
      </Inline>

      {error && <SectionMessage appearance="error"><Text>{error}</Text></SectionMessage>}

      {brief.reviewReasons.length > 0 && (
        <SectionMessage appearance="warning" title="Review incomplete: some information may be missing">
          {brief.reviewReasons.map((r, i) => <Text key={i}>• {r}</Text>)}
        </SectionMessage>
      )}

      {brief.conflicts.length > 0 && (
        <SectionMessage appearance="error" title="Letters disagree">
          {brief.conflicts.map((c, i) => (
            <Stack key={i} space="space.050">
              <Text><Strong>{c.reference}, {c.period}</Strong></Text>
              {c.entries.map((e, j) => (
                <Text key={j}>• {e.value} in {e.sourceLabel}{e.issueKey && e.issueKey !== brief.issueKey ? ` (${e.issueKey})` : ''}: <Em>"{e.quote}"</Em></Text>
              ))}
              <Text>A later letter may replace an earlier one. Check with the sender which is current.</Text>
            </Stack>
          ))}
        </SectionMessage>
      )}

      <Heading size="small">Action summary</Heading>
      {actionRows.length ? (
        <DynamicTable
          head={{ cells: [
            { key: 'type', content: 'Type' }, { key: 'value', content: 'Value' }, { key: 'status', content: 'Status' },
            { key: 'quote', content: 'Exact quote' }, { key: 'where', content: 'Source' },
          ] }}
          rows={actionRows}
        />
      ) : <Text>No deadlines, amounts or actions were found.</Text>}

      {review.length > 0 && (
        <SectionMessage appearance="information" title="Needs checking against the original letter">
          {review.map((i) => <Text key={i.id}>• {i.value}: {(i.flags || []).map((f) => FLAG_TEXT[f] || f).join(', ')}</Text>)}
        </SectionMessage>
      )}

      {refs.length > 0 && (
        <Text><Strong>Reference numbers: </Strong>{[...new Set(refs.map((r) => r.value.trim()))].join(', ')}</Text>
      )}

      <Heading size="small">Dates and amounts not in the brief</Heading>
      {brief.omissions.length ? (
        <DynamicTable
          head={{ cells: [{ key: 'v', content: 'Found' }, { key: 'w', content: 'Where' }, { key: 'c', content: 'Sentence' }] }}
          rows={brief.omissions.map((o, i) => ({
            key: `o${i}`,
            cells: [
              { key: 'v', content: <Text><Strong>{o.text}</Strong>{o.ambiguous ? ' (ambiguous)' : ''}</Text> },
              { key: 'w', content: <Text>{o.sourceLabel}, p. {o.page}</Text> },
              { key: 'c', content: <Text><Em>"{o.context}"</Em></Text> },
            ],
          }))}
        />
      ) : <Text>Every date and amount in the letters is covered by the brief.</Text>}

      {brief.approval ? (
        <SectionMessage appearance="success" title="Approved">
          <Inline space="space.050" alignBlock="center" shouldWrap>
            <Text>Approved by</Text><User accountId={brief.approval.by} /><Text>on {new Date(brief.approval.at).toLocaleString()}.</Text>
          </Inline>
          <Text>
            {brief.approval.commented ? 'An internal comment with the brief was added. ' : ''}
            {brief.approval.dueDate ? `Due date set to ${brief.approval.dueDate}.` : ''}
          </Text>
        </SectionMessage>
      ) : (
        <Inline space="space.100">
          <LoadingButton appearance="primary" isLoading={busy === 'approve'} isDisabled={Boolean(busy)} onClick={() => run('approve')}>
            Approve brief
          </LoadingButton>
          <LoadingButton isLoading={busy === 'analyse'} isDisabled={Boolean(busy)} onClick={() => run('analyse')}>
            Re-analyse
          </LoadingButton>
        </Inline>
      )}
      {brief.approval && (
        <Box><Button onClick={() => run('analyse')} isDisabled={Boolean(busy)}>Re-analyse letters</Button></Box>
      )}

      <Text>
        <Em>
          Drafted by {brief.model || 'AI'}; every quote, page, date and amount was checked by code. This brief summarises
          what the letters say. It is not legal or financial advice.
          {brief.analysedAt ? ` Analysed ${new Date(brief.analysedAt).toLocaleString()} (engine ${brief.engine || 'v2.0'}).` : ''}
        </Em>
      </Text>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
