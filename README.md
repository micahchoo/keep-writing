# keep-writing

A vault that interviews you, so that you keep writing.

A blank page stops you; a question doesn't. keep-writing puts one into your daily note in [Obsidian](https://obsidian.md), you answer it in your own words, and the next questions come out of what you already wrote — so it never runs out.

![In a daily note, an answer is written under a question; "Mark this answer done, and follow up" is chosen from the right-click menu; a message says that questions are being made, and the writing goes on; a second message says that three follow-ups are ready; they are opened as a list, and the chosen one lands below the answer.](https://raw.githubusercontent.com/micahchoo/keep-writing/main/docs/img/loop.gif)

> **In the community store, and early.** Search community plugins for **keep-writing**. Needs **Obsidian 1.13 or newer**. Questions built from your own writing need a model endpoint; everything else works without one.

## What it does

- **Starts the day for you.** Adds an opening question to a new daily note when a bank has unanswered questions. Works without AI.
- **Draws a question** into today's note. Three to choose from — pick one, or press Escape and nothing is written.
- **Asks your own.** Under the three is **Ask my own…**: search every bank, answered questions included, or type a new question. An answered one brings your old answer with it. A new one is kept in `Bank/Custom.md`, where any line you type, on any device, is a question.
- **Finds the questions you asked yourself.** “Why did I stop drawing?” stands in a daily note from two years ago, and you forgot it. The plugin shows you such questions from your old daily notes, three at a time. Press one to answer it today, keep it for a later draw, or say that it is not one. Works without AI.
- **Turns your old writing into new questions.** Highlight a paragraph and you are asked about *that paragraph*. Let the draw find one and you get a question about your life *now* — most of what it can reach is years old, and a question about 2020 is a question for whoever you were then. Any paragraph in the folders you choose counts, as it is; nothing is added to it.
- **Lets you rewrite how it asks.** The AI's instructions are in settings: who is asking, and where it looks for each kind of question. The reply format stays fixed, so no edit can stop the questions, and every box has a way back to its default.
- **Lets you stop.** **Finish for now** keeps your answer and links it to its question. No model is called and no question comes after it.
- **Follows up, when you ask.** Mark an answer done, and the model reads it and makes the next questions. Write on while it works: no list opens by itself, and the questions wait until you ask to see them. You can stop it.
- **Finds the questions you left open.** Three at a time, the newest first, with a search through all of them. Press one, and the cursor is under it. Will you never answer it? Let it go. Works without AI.
- **Asks you on another day.** Some questions come too early. Give one a day, in words such as “in 3 weeks” or “12 march”, and it opens your daily note then. One comes back with each new note, so nothing piles up while you are away. Works without AI.
- **Gives you an old text to read again.** One of your own, three weeks old or older, without its name and its date, so that you can read it as if somebody else had written it. From there, one press leads to writing about it. Works without AI.
- **Lets you answer again.** A year later you would answer it otherwise. The question goes into today's note, with your old answer folded in it, closed until you open it. Both answers stay as you wrote them. Works without AI.
- **Shows a thread across days.** You answered one question in March, a follow-up in May, and the first question again a year later. One command puts all of that on one page, in the order of the days, from whichever of those notes you are in. It changes no note. Works without AI.
- **Opens where you stopped.** Leave a place to return to, with one press or in your own words, in any note. The next time you open today's note it offers that place: go there, later, or drop it. Works without AI.
- **Links every answer** to the question that caused it, which is what stops a question coming back once you have answered it.
- **Grows pieces out of days.** A question and its follow-ups can leave the daily note and become a piece of its own, with every link following the words. Changed your mind, today or next year? Take it back: the words return to their place under their questions, with all that you wrote in the piece since.
- **Never writes your prose.** It adds frontmatter, a block id on your answer, and the question itself, with the words it asks about quoted under it. The only other writes are ones you start: a question you typed or took from an old note, added to `Bank/Custom.md`, a line in a question that you let go or give a day, empty lines to write on, and ids the bank check adds to bank lines. No sentence of yours is ever edited or reworded.

## Getting started

On first run, **Set up keep-writing** finds your daily notes, lists the folders that hold your writing and how much each holds, offers the question banks — 3,576 questions across five plain Markdown notes you can edit or delete — and checks for an AI server. Nothing changes until you start, and it ends by drawing your first question.

1. Open today's daily note.
2. Run **Draw a question** — ribbon icon, command palette, or right-click.
3. Pick one. It lands in your note and the cursor goes where your answer starts:

```markdown
## Asked

> [!ask] what do you get complimented on the most?
> from [[Bank/autobiographical#^b17850831]]

▏
```

![The draw, with six rows: a paragraph that the owner wrote in an earlier daily note, marked as a revisit; two bank questions with their kind and address underneath; and then Ask my own, Read an old text of yours, and One you left open.](https://raw.githubusercontent.com/micahchoo/keep-writing/main/docs/img/draw.png)

4. Write. Then, with the cursor still in your answer, choose how to end:
   - **Finish for now** keeps the answer and stops there.
   - **Mark this answer done, and follow up** keeps it too, then the model reads what you wrote. A message says when the next questions are ready.

Either way your answer gets an id and a link back to the question. You can ask for a follow-up on a finished answer any day.

## Commands

On the editor's right-click menu under **keep-writing**, and in the command palette.

| Command | What happens |
|---|---|
| **Set up keep-writing** | Daily notes, writing folders, banks and AI server in one place. Runs on first load; run it again any time. |
| **Draw a question** | Three to choose from, and **Ask my own…** to search the banks or write a new question. A bank question is written straight in. For a paragraph of yours, the model first makes questions, and you write on until you want to see them. |
| **Finish for now** | Keeps the answer the cursor is in, links it to its question, and stops. Never calls the model. |
| **Mark this answer done, and follow up** | Keeps the answer the same way, then makes follow-ups. Run it again to see the ones that wait. When none wait, it makes new ones. |
| **Show the questions you asked for** | What the model made and what it is making still. Pick one, ask for others, stop, or let go. |
| **Stop making questions** | Ends every request that is under way. Your server may still work on the last one for a while. |
| **Show the questions you left open** | Questions in your daily notes with nothing written under them. Press one to write its answer, or **Let it go**. It is also the last line of the draw. |
| **Collect questions from your old notes** | Shows questions that you wrote in old daily notes. Press one to ask it today, or **Keep for later**, or **Not this one**. It is also the first line of **Ask my own…**. |
| **Ask me this on another day** | With the cursor on a question that has nothing under it. Pick a day or type one. The question opens your daily note on that day. |
| **Read an old text again** | Shows one old text of yours. Ask the person who wrote it something, take another text, or see where it is from. Reading changes nothing. It is in the draw too. |
| **Answer this question again** | With the cursor in an old answer. Asks the same question in today's note, with what you wrote before folded in it. |
| **Read this thread across days** | With the cursor in a question, an answer, or a line of a bank. Shows each answer to that question and to the questions that grew from it, from the first day to the last. **Answer it again today** goes on from there. |
| **Leave a place to return to** | Keeps where you are, in any note. **Leave a place, in your own words** lets you say what to come back to. |
| **Return to the place you left** | Shows the place that waits, whenever you want it. |
| **Ask about the selection** | Highlight text in **any** note and be asked about it. The question lands in today's note. |
| **Choose question banks to install** | Choose which banks to add. Existing notes keep your edits. |
| **Check and repair the question banks** | Gives an id to bank lines that have none, so they can be asked, and lists what it cannot fix by itself. |
| **Graduate threads to pieces** | In a daily note, turns a question and its follow-ups into a piece of writing of its own: your words moved as written, the questions as headings. |
| **Take back a graduation** | In the piece or in its daily note. Puts the words back under their questions, points links to those paragraphs back, and puts the piece in the trash. When you wrote on since, it first shows what it will do. |

![Graduating a daily note's thread: "Graduate threads to pieces" from the right-click menu; a form with three lines on what the thread is about, a title typed in, and suggested headings filled in; then the new piece, with its title, date, headings and the answers as they were written.](https://raw.githubusercontent.com/micahchoo/keep-writing/main/docs/img/graduate.gif)

![Obsidian's right-click menu with a keep-writing submenu open, holding Draw a question, Finish for now, Mark this answer done, and follow up, Graduate threads to pieces, Leave a place to return to, and Leave a place, in your own words.](https://raw.githubusercontent.com/micahchoo/keep-writing/main/docs/img/menu.png)

## On a phone

Where the editor menu opens on a phone, its keep-writing actions are listed flat, because a submenu wants a hover. The quickest way in is the toolbar: in Settings → Toolbar, add **keep-writing: Draw a question**, **keep-writing: Finish for now** and **keep-writing: Leave a place to return to**. Finish has a check mark and Leave a place has a bookmark. **Mark this answer done, and follow up** has a speech bubble with an arrow. A phone has no status bar, so add **keep-writing: Show the questions you asked for** too, with its two speech bubbles. **keep-writing: Show the questions you left open** has a dashed bubble, **keep-writing: Collect questions from your old notes** has lines of text with a magnifying glass, **keep-writing: Ask me this on another day** has a calendar with a clock, **keep-writing: Read an old text again** has an open book, **keep-writing: Answer this question again** has two arrows in a ring, and **keep-writing: Read this thread across days** has a calendar with bars.

## Settings

Findable from Obsidian's own settings search: type "bank folder" or "server address" anywhere in Settings.

| Setting | |
|---|---|
| **Daily notes folder** | Where your daily notes are, chosen from your folders. Default `Sittings`. |
| **Question bank folder** | Where the questions are kept, chosen from your folders. Default `Bank`. |
| **Ask about writing in** | Choose the folders you want questions about, each shown with how many paragraphs it holds. Your daily notes are included by default. |
| **Use saved questions (%)** | Default 70%. Choose how often to draw a bank question instead of your writing. If one source has nothing available, the other is used. |
| **Question banks** | Install selected banks, get authoring instructions for your agent, and open **Installed banks** to choose how often each appears. Zero pauses it. |
| **Generate questions with AI** | Off makes it bank-only, with no network call at all. |
| **The AI's instructions** | Who is asking, and where the AI looks when you mark an answer, point at a paragraph, or draw one. **Restore** puts the default back. |
| **Server address** | An OpenAI-compatible server. The default expects one already running on your device. For Ollama: `http://localhost:11434/v1` |
| **Check the server** | Lists your server's models so **Model name** becomes a choice, and finds Ollama or LM Studio on this device. |
| **Model name** | Must name a model your server has. |
| **Response length limit** | Maximum AI response size in tokens. Raise it if responses are cut short. Default `2048`. |
| **API key** | Only if your server needs one. Saved in Obsidian secret storage on this device; existing plaintext settings migrate automatically. |

![Open Installed banks to adjust a frequency, then return to the compact main settings page.](https://raw.githubusercontent.com/micahchoo/keep-writing/main/docs/img/banks.gif)

To import a finished bank or get instructions for your agent, see [Choose, import, or create a bank](docs/guide.md#choose-import-or-create-a-bank).

**Nothing you write leaves your computer** unless you point the endpoint somewhere else. That is the whole of what changes.

## More

The [guide](docs/guide.md) covers where questions come from and how the bank is built, collecting questions from your old notes, spending a day on one note, asking a question on another day, reading an old text again, answering a question again, reading a thread across days, picking up where you stopped, how the three model jobs differ, how to change how it asks, and how to read your vault in graph view.

## Licence

Two licences, because there are two kinds of thing here.

- **The code is [MIT](LICENSE).**
- **The question bank in [`starter/`](starter/) is [CC BY-SA 4.0](starter/LICENSE).** It is writing, not code. Share and adapt it, as long as you credit the source and license what you build under the same terms.

[`NOTICE`](NOTICE) says which is which. **Your answers are yours** — neither licence reaches anything you write.

## Development

```bash
npm install
npm run dev     # rebuild on change
npm test        # unit tests, no vault and no model needed
npm run build   # typecheck, then bundle
```

`test/fake-vault.ts` stands in for Obsidian's `App` — reads and the whole write surface — so the interview runs and is tested with no Obsidian and no DOM. Tests needing a live model are skipped unless `KW_LIVE=1`.

Releases are not cut by hand. Pushing a bare semver tag (`0.2.0`, never `v0.2.0`) runs [`.github/workflows/release.yml`](.github/workflows/release.yml), which checks the tag against `manifest.json` and `versions.json`, tests, builds, attests the assets and publishes them. Every release is signed against the commit it was built from, which matters here because `main.js` carries all 2,374 questions and nobody can diff those by eye:

```bash
gh attestation verify main.js --repo micahchoo/keep-writing
```
