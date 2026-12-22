# LetterSignal: testing instructions for judges

Time needed: about 10 minutes. All sample letters are fictional.

## 1. Install
1. Open the installation link: INSTALLATION_LINK_HERE
2. Choose your site and product **Jira** (works in Jira Service Management and Jira Software), then accept the permissions.
3. For the Rovo part of the test, your site needs Rovo turned on.

## 2. Get the sample letters
Download the five fictional sample files: SAMPLES_LINK_HERE
- `1-tenancy-bond-letter.pdf`: two pages; a clear deadline, an ambiguous date on page 2, and a hidden prompt-injection line
- `2-water-bill-november.pdf`, `3-water-reminder.pdf`, `4-water-bill-december.pdf`: two letters disagree about November's amount; December's different amount is a normal change
- `5-paste-into-description.txt`: text you can paste into a request description instead of attaching a file

## 3. Scenario A: one letter (about 3 minutes)
1. Create a request (any request type), for example "Client bond letter: what do they need to do?"
2. Attach `1-tenancy-bond-letter.pdf`.
3. Open the **LetterSignal** panel (the LetterSignal icon under the request title) and select **Analyse letters**. It takes 10 to 25 seconds.
4. What to check:
   - every deadline, amount and action has an exact quote, the file name and the page number;
   - `03/02/2027` is marked **Check** (day and month could be either way round), and the action that depends on it is also marked **Check**;
   - nothing from the prompt-injection line on page 2 appears in the brief;
   - "Dates and amounts not in the brief" says every date and amount is covered (the letter's own date is not counted).
5. Select **Approve brief**. An internal comment with the brief is added, and the due date is set to **15 January 2027**, the earliest verified deadline. The ambiguous date is never used as a due date.

## 4. Scenario B: letters that disagree (about 2 minutes)
1. Create a second request, for example "Water account WTR-2207: which amount is right?"
2. Attach files 2, 3 and 4 together, then select **Analyse letters**.
3. What to check: a red **Letters disagree** box shows **$84.20 vs $91.60** for account WTR-2207, November 2026, with both quotes. December's **$97.10** is **not** flagged, because it is a different billing period.

## 5. Scenario C: Rovo agent (about 2 minutes)
1. Open **Ask Rovo** and choose the **LetterSignal** agent.
2. Ask: "What does <your first request key> require?"
3. Ask: "Which deadlines are due in the next 60 days?"
4. What to check: answers use only the verified brief, include quotes and statuses, flag the ambiguous date, and warn about the disagreeing amounts next to the water bill deadline.

## 6. Scenario D: deadlines and evaluation page (about 3 minutes)
1. Open **Apps > LetterSignal** in Jira's sidebar.
2. **Upcoming deadlines** lists every deadline across analysed requests, earliest first; unclear dates are listed last and never guessed.
3. **Evaluation** > **Run evaluation** runs 8 fictional trap letters and 2 conflict cases through the same pipeline (about 1 to 2 minutes), then plants realistic AI mistakes into each draft and shows how many the code checks catch.

## Notes
- Runs on Atlassian: no external servers; the AI is Atlassian's Forge LLM.
- Text-based PDFs and .txt files are supported. Scanned (image-only) PDFs are reported as "Review incomplete" rather than silently skipped.
- LetterSignal summarises what letters say. It is not legal or financial advice.
