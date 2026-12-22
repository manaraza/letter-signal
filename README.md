# LetterSignal for Jira Service Management

Turns clients' letters into verified action briefs. Every deadline and amount is backed by an exact quote, checked by code.

Built with Atlassian Forge for Codegeist 2026 (Apps for Business Teams, Best Agents). Runs on Atlassian.

## How it works
1. **Read**: the request description and attached PDF and .txt letters, page by page (`src/lib/jira.js`).
2. **Draft**: Forge LLM drafts deadlines, amounts, actions and references, each with a word-for-word quote (`src/lib/llm.js`).
3. **Verify**: deterministic code checks every item (`src/lib/verify.js`): the quote exists and gives the page; the value is in its quote; ambiguous dates are flagged and never used as due dates; every date and amount in the letters is covered (omission check); letters that disagree on the same account and billing period are flagged; unreadable letters make the brief "Review incomplete".
4. **Approve**: the adviser approves; an internal comment is added, the due date is set to the earliest verified deadline, and an audit record is kept (`src/resolvers/index.js`).
5. **Ask**: a Rovo agent answers questions from verified briefs only (`src/rovo.js`).
6. **Evaluate**: the app page runs fictional trap letters through the same pipeline and plants realistic AI mistakes to test the checks (`src/lib/evaluate.js`, `src/lib/faults.js`).

## Try it
See [TESTING.md](TESTING.md). Fictional sample letters are in [`samples/`](samples/).

## Develop
```
npm install
forge deploy
forge install
```

## Disclaimer
LetterSignal summarises what letters say. It is not legal or financial advice. All sample letters are fictional.
