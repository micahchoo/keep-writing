# keep-writing: the guide

Everything past the [README](../README.md).

## Setting up

**Set up keep-writing** runs once, when the plugin first loads, and stays in the command palette. It shows four things, each with a suggestion, and changes nothing until you start:

- **Your daily notes.** If Obsidian's Daily notes plugin writes to a folder, questions go there, and today's note is made by that plugin with your date format and template. Daily notes at the top of the vault cannot be shared: questions need a folder.
- **Your writing.** Your top-level folders, with how many paragraphs each holds. None is ticked for you: tick the ones that hold your own words, not clippings.
- **Question banks.** The ones you do not have yet are ticked.
- **AI questions.** It asks your server, and Ollama and LM Studio on this device, which models they have. When nothing answers, AI questions start off, so nothing fails the first time you mark an answer.

It ends by drawing your first question.

## Where questions come from

Two jars. Seven draws in ten come from the first.

| Jar | What's in it | How it's asked |
|---|---|---|
| **The bank** | Questions other people wrote — every list item with a block id in a note in your bank folder whose frontmatter says `kind: bank` | As written |
| **Your writing** | Every paragraph in the folders you name in settings, with a block id or without | The model builds a question about it |

The bundled banks hold 3,576 questions across 22 answer registers. Choose which of these five notes to install:

| Note | Questions | What it asks for |
|---|---|---|
| `ordinary-life.md` | 100 | Familiar places, small encounters, objects, meals, and things you notice; no project needed |
| `autobiographical.md` | 1,685 | A life you already lived — one occasion, a thing that happened again and again, a stretch of years, a plain fact, what you take yourself to be, what you mean to do, what you hold worth it, why you think it happened, what you hold true, how it felt, what a change left behind |
| `autoethnographic.md` | 1,023 | The same life read as a culture, and an account of the telling |
| `learning.md` | 342 | What you understand, what your hands can do, and what you would have to go and find out |
| `invention.md` | 426 | Not retrieval at all: a prompt, whose answer does not exist until you write it |

Personal questions pass the Bank test: a stranger cannot supply your actual answer. A brief answer is welcome when its particulars belong to you. The ordinary-life bank was reviewed against that same test. Invention prompts use a separate rubric for distinctive focus, depth, openness, freedom of form, and clear wording.

They arrive as notes, not as data inside the plugin, and that is load-bearing. A question is answered when a block links to it, so a question with no address in your vault could never be retired. Once written they are yours — edit them, delete them, add your own.

A bank note is ordinary Markdown: one question per list item, a `#register/…` tag saying what kind of answer it calls for, and a block id so the question can be cited.

```markdown
---
kind: bank
---

- what do you get complimented on the most? #register/value ^b17850831
- what did you make this week? #register/episode ^b17850832
```

A question is *answered* when any block in the vault carries an `answers` link to it. Answered questions leave the jar, as do ones already asked in the note you are writing in.

## Choose, import, or create a bank

Open **Settings → keep-writing → Question banks**.

![Open Installed banks from the compact settings page, change a frequency, then return with Back.](img/banks.gif)

- **Install banks** lists the included banks with descriptions and question counts. Select the ones you want, then choose **Install selected**. Existing notes are never overwritten.
- **Add new questions** brings a later version's questions into the banks you already installed. It shows how many each bank would gain and adds nothing until you agree. New questions go into the section of their register. Nothing you wrote or changed is edited, and a question you deleted does not come back. The first time Obsidian loads a version that has new questions, it offers this once by itself; the command **Add new questions to installed banks** is there any time after.
- To import a bank from elsewhere, put its `.md` file in the **Question bank folder** (default `Bank`). It needs `kind: bank` in its frontmatter and the question syntax shown above. It appears under **Installed banks** after Obsidian indexes the note. Subfolders work too.
- **Create a bank** lets you name a subject and **Copy instructions** for your AI assistant or coding agent. The instructions include the file location, syntax, stable IDs, and both rubrics. **Create and open note** makes an empty bank containing those instructions. Ask your agent to replace that scaffold with its reviewed questions. Reopen the dialog to get the instructions again.

A ready-to-import personal bank looks like this:

```markdown
---
kind: bank
title: Garden
---

- what have you grown from something someone gave you? #register/episode ^garden-001
- which tool do you always reach for first? #register/artifact ^garden-002
```

Use a different filename and ID prefix for each bank. Keep IDs stable after you start answering: saved answers link to those IDs. An ordinary Markdown note without `kind: bank` is not a question bank.

## Ask your own question

**Draw a question** always ends with **Ask my own…**, even when the draw finds nothing. It searches every question in every bank, including paused banks and questions you have answered. Answered ones come last, with the note that answered them, because asking again is a fair thing to want. Pick one and it lands like any drawn question, with [what you wrote before](#answer-a-question-again) folded in it.

When nothing fits, **New question** is below the rows that were found. Your words go, as you typed them, on one line at the end of `Bank/Custom.md`, and are asked at once. The note is made the first time. **On another day**, the last row, keeps your question in the same way and [asks it on the day that you pick](#ask-a-question-on-another-day).

`Bank/Custom.md` is the one bank where a line needs no id:

```markdown
- what did my father never say out loud?
- what do my hands remember? #register/embodiment
```

Type a line there from anywhere, on your phone or in the middle of an answer, and it is a question: searchable now, and drawn like any other. Its address is its words. A tag added later keeps it; a changed word makes it a new question. Keep the name and the place: renamed or moved, its lines stop counting.

## Collect questions from your old notes

"Why did I stop drawing?" You wrote that in a daily note two years ago, between the rain and the shopping. It is a better question than most in a bank, because it is yours, and nobody asked it again. **Collect questions from your old notes** finds such questions. It is in the command palette, and **Questions you asked yourself…** is the first line of **Ask my own…**.

The list shows three questions, each with its note and the words around it. They come in no order, one from each note first. **Show three more** goes on, and the search looks through all of them. After a first start Obsidian needs some time to read a large vault. Until it has, the list says that your notes are being read, and more questions can come.

- **Press a question** to answer it today. It goes into today's note like a drawn question. The paragraph that it stood in is quoted under it, with a link to the old note.
- **Keep for later** puts it at the end of `Bank/Custom.md`. A draw can ask it then, and so can a new daily note. **Take it back** removes that line again. When that note ends in code or a comment that is not ended, no draw would find the line. The plugin then says so and writes nothing.
- **Not this one** when it is no question for you. It is not offered again, also when it stands in another note. **Put it back** is in the same row until you close the list. Later, type the question in **Ask my own…** when you want it after all.

The old note is never changed. A kept question is one line, with the place it came from:

```markdown
- Why did I stop drawing? (from [[Sittings/2024-03-01]]) ^kw-1w6m23c
```

When you rename the old note in Obsidian, the link follows. When you delete the old note, the question stays, and comes without the old words. When you change the question in the old note, the kept one stays as it was.

These are the rules:

- Only daily notes from before today are read. Folders that you excluded in Obsidian, notes with `status: page`, clippings, templates and the copies of a sync are not.
- A question ends with a question mark, in any script: `?`, `？`, `؟`, and `;` after a Greek word.
- It must have three words or more. Longer than 240 characters is left out.
- Headings, tasks, quotations, callouts, tables, code, comments, links and words in brackets are left out. So is a question that your daily note template asks each day.
- A question that you answered in the next words ("Why? Because…", "Did it help? Yes.") is left out. So is one that was said to or by another person, as far as the words show it: "Tom asked me why", "Can you call me?", "Anna: where were you?"
- A question that a bank has already is not offered.
- Questions without "I", "me" or "my" come last, because many of them are errands.

**It is not always right.** It looks at signs, and it does not understand the text. On test notes with 51 sentences, written after the rules were made, it found all 23 questions that somebody asked themselves. It also took 12 of the 28 others, and put 4 of these before the last group. Press **Not this one** for those. It knows the signs of English best. A question without a question mark is not found.

Refused questions are kept in the plugin's settings as short codes made from their words, and not as words. The list is made when you open it. Nothing is sent. When you ask the model for a follow-up to your new answer, the quoted old paragraph does not go with it.

## Check and repair the banks

A line with no id in any other bank is not a question, and nothing says so. Ask my own tells you how many there are. **Check and repair the question banks** fixes what has one right answer:

- A line with no id outside `Bank/Custom.md` gets one.
- An id repeated on later lines of one note: the later lines get new ones.
- An answer to a `Bank/Custom.md` question whose words you changed is linked to the line it became, when one line is clearly closest.

Everything else is listed, and picking an item opens the note there: an id repeated on lines that already have an answer, a repeat in an installed bank, an edited question with two close candidates, a renamed `Custom`, and banks paused at 0. There is no undo, which is why it fixes only what has one answer.

## Choose how often each bank appears

Open **Question banks → Installed banks** to see the individual controls. The main settings page shows only the bank count until you open this page.

Each installed bank has a frequency from 0 to 100. A bank set to 20 appears twice as often as one set to 10, independent of bank size. Setting 0 pauses a bank without deleting its note. Within the chosen bank, each available question has the same chance.

The defaults give ordinary life a little more room:

| Bank | Default frequency |
|---|---|
| Ordinary life | 30 |
| Autobiographical | 25 |
| Autoethnographic | 20 |
| Learning | 15 |
| Invention | 10 |
| Each custom bank | 10 |

With all five included banks available, these numbers are also percentages of saved questions. If you install fewer banks, pause one, or answer all its questions, the remaining banks share the draws. The percentages in settings assume all installed banks have unanswered questions. **Restore default frequencies** restores this mix.

**Use saved questions (%)** separately controls saved questions versus questions about your own writing, with a default of 70%. If every bank is paused or exhausted, draws can still use your writing. An automatic opening question needs an available bank question.

## Spending a day on one thing

Put `about: "[[some note]]"` in a daily note's frontmatter and the bank closes: only that note's paragraphs are drawn.

## Leave a place to return to

When you stop, leave a place, and the next sitting can start there. It works in any note, with nothing to set up and no model.

- **Leave a place to return to** takes one press. The place is the paragraph the cursor is in, or the nearest one above it.
- **Leave a place, in your own words** opens a small form first. Write what you want to come back to: "her hands on the latch, then what my uncle said".

The message **Place left** comes only after the note is read back from disk, twice, with the place in it. If it cannot be saved, the message says why, and the form keeps your words.

**When you come back** to today's daily note, half an hour later or weeks later, a notice shows your words and where you left them. It does not come while you write: half an hour must have passed since you last typed in today's note or in the note that holds the place. Typing in their titles or properties counts too, and so does the form for a place.

- **Go there** goes to the pane that has the note open, or opens it, with the cursor at the end of that paragraph. If you stopped at a question you had answered, it is at the end of the answer. After an open question, a quote, code, a table or a heading, it is on an empty line of its own, so that what you type does not become part of them. When there are too few empty lines, they are added; one undo takes them out.
- **Later** puts it off. So does starting to type. It is offered at most once a day, and on three days at most on each device. A notice that was there for less than four seconds does not count.
- **Drop it** ends it.

A place you put off is still the first row of **Draw a question**, and **Return to the place you left** shows it at any time. If you pick it in the draw, you get a question about that paragraph, as before.

Today's daily note is a note in your daily notes folder, or in the folder of Obsidian's Daily notes plugin, that has today's date in its name. Where none of your daily notes has a date in its name, it is one that was made today. If your daily notes are at the top of the vault, the name must hold the date as 2026-12-22. Without a daily note, use **Return to the place you left**.

One place waits at a time: the newest. When you leave a new one, it takes over, wherever the old one was. The old one is not offered again, also not after you take or drop the new one. If you delete the `return-to` property of the new one, the old one waits again.

The place is kept in the properties of the note you were in, so it goes wherever the note goes:

```yaml
return-to:
  - "[[Sittings/2026-12-22#^kw-0x3f9a1|The latch was always cold]]"
  - "2026-12-22T18:40:05+05:30"
  - "waiting"
  - "her hands on the latch"
```

The paragraph itself gets no mark. It is found by its id if it has one, or by its words, so you can write on in it, move it, or rename the note. If it is gone, you still see the words you left. A place you took or dropped stays there with `taken` or `dropped`; you can delete the property. If you leave another place in the same note, the words you wrote for the earlier one move to the end of the list, so they are not lost.

**The closing question.** Tag one bank question `#role/bookmark`, such as "where should we pick up?", and keep it at the end of your daily note template. When you finish its answer, the answer becomes the place. Until 0.10.0 this was written as `next` on `me.md` or on the note the day was `about`, and without either it was not kept. A `next` you already have is still offered, until you leave a newer place.

On a day with `about`, a place left on an earlier day about the same note comes first.

## See the questions you left open

A question that you did not answer stays in its daily note, and after a week nobody sees it. **Show the questions you left open** brings such questions back. It is in the command palette, and **One you left open…** is the last line when you draw.

The list shows three questions, the newest first. It does not say how many there are. **Show three more** goes further back, and the search looks through all of them: in the question, the name of the note, and the first words of the text it asks about.

- **Press a question.** Its note opens, and the cursor is under the question. When there is no room to write, the plugin adds empty lines there. It adds nothing else.
- **Let it go** when you will not answer it. The question stays in its note, with one more line:

```markdown
> [!ask] who taught you to swim?
> from [[Bank/autobiographical#^b2]]
> let go: 2026-03-01
```

**Put it back** is in the same row until you close the list. Later, delete that line in the note, and the question is open again.

A question is open when nothing is written under it. These are the rules:

- One word or one number is an answer, and so is a picture. You do not have to run **Finish for now**. A half answer is not in this list; to come back to one, [leave a place](#leave-a-place-to-return-to).
- A heading, an empty bullet, an empty number of a list (`1.`), a comment or a line across the page is not an answer. Words under a small heading (`###`) below the question are.
- The same question in two notes is one row. When you answered it on the same day or later, it is closed. When you drew it again after you answered it, the new one is open. A finished answer closes its question for good, also when you delete the answer later.
- The copy that a sync tool makes of a note adds no row.
- The question at the end of the day, from a bank line with `#role/bookmark`, is not in the list. Your template asks it each day.
- Only your daily notes folder is read. Templates, code and comments are not.
- A question without a `from` line was not put there by the plugin, and is not in the list.
- A question that [has a day](#ask-a-question-on-another-day) is in the list too, and its row says when it comes back.

A row stays where it is while the list is open. When you answer the question on another device meanwhile, its row says so.

Letting a question go does not take it out of its bank. A draw can bring it again. To stop that, delete its line in the bank.

The list is made when you open it, from the notes as they are then, with what you typed and did not save yet. The plugin keeps no list of its own, and nothing is sent.

## Ask a question on another day

"Is the new job good?" has no answer in the first week. **Ask me this on another day** lets you leave such a question until you can say something.

Put the cursor on a question that has nothing under it and run the command, from the palette or from the right-click menu. Pick **Tomorrow**, **In a week** or **In a month**, or type a day: `in 3 weeks`, `monday`, `12 march`, `the 1st`, `in a fortnight`, `2027-03-12`. The list says which day that is before you choose it. The question stays in its note, with one more line:

```markdown
> [!ask] is the new job good?
> from [[Bank/Custom#^kw-1x2y3z]]
> due: 2027-03-12
```

For a question that you have not asked yet, draw, choose **Ask my own…**, type it, and choose **On another day**. It goes into the daily note with its day, and your cursor stays where it was.

On that day:

- When you make your daily note, this question opens it, in place of a question by chance. The words that it asks about come with it, and so does [what you answered before](#answer-a-question-again).
- When your daily note is there already, **Draw a question** shows it as one of its rows.
- When you want to answer it now, write under it. When you do not, leave it. It does not come a second time by itself, as long as it stands in that note. When you delete it there, it comes with the next daily note: let it go instead. You can give it another day, or [let it go](#see-the-questions-you-left-open).

These are the rules:

- One question comes back with each new daily note. After a month away, the one with the latest day comes first, and the next one comes with your next note. Nothing says how many there are.
- Until its day comes, the question is not drawn by chance. You can still write under it at any time. A question that you answered or let go does not come back.
- To take the day away, run the command again and choose **On no day**, or delete the line.
- When you begin to write in the new note before the question is there, no question is put in. The one with a day is then in the draw, and comes with your next note.
- When your old notes take more than half a second to look through, the note gets a question by chance. The one with a day is then in the draw.
- The same question twice in one note has one day: the one that you gave last.
- On a day that you [spend on one thing](#spending-a-day-on-one-thing), nothing comes back. It comes with a later note.
- [Graduating](#grow-a-piece-out-of-a-day) leaves a question with a day in the daily note, because the plugin looks for it there.

A line in a bank can have a day of its own. `- how did it go? due: +7d` means: when you leave this question open, it comes back after seven days. A date, as in `due: 2027-03-12`, does the same for that date.

## Read an old text again

You know what you wrote. For that reason you do not see it any more. **Read an old text again** gives you one of your own texts as if somebody else had written it: only the words, in other letters than in your editor. Its name, its date, its links and the question it answered are left out. The command is in the palette, and **Read an old text of yours…** is in the list when you draw.

What you can do with it:

- **Write about it.** First type what you would ask the person who wrote it, or leave the field empty. The question goes into today's note, or into the daily note that you are in, with the text quoted under it, and the cursor is below. When the field is empty, the question is “what do you want to say to the person who wrote this?”.
- **Another text** shows another one. **The one before** goes back.
- **Where is it from?** shows the note, its day and the question. **Open the note** opens it. When the text answered a question, **Answer that question again** [asks it in today's note](#answer-a-question-again).
- **Let the model ask** is there only when **Generate questions with AI** is on. It sends the words that are on the page to the server in your settings, with [the AI's instructions](#change-how-it-asks). What the page leaves out is not sent: name, day, link addresses, comments, and the question that the text answered. The questions come as with [a follow-up](#write-on-while-the-model-works). Nothing is sent before you press it.
- **Escape** closes the page. Nothing was written, and the old note is as it was.

Which text comes is chance. These are the rules:

- It is from the folders in **Ask about writing in**, and it is three weeks old or older. The plugin reads the day from the `date` property, then from the name of the note. When neither has a day, it uses the time when the file was last changed.
- Each note has the same chance, a long one and a short one. From a long note comes one part, up to some 200 words, cut between paragraphs. A paragraph is never cut, so one that is longer comes whole.
- A note that is open does not come. A note that you opened lately, a very short text, and a note without a known day come only when there is nothing else.
- A note that a sync or a copy made new, and that says no day, counts as new until its file is three weeks old. When there is nothing else, it can come from the next day on.
- What somebody else wrote does not come: a note with a web address in the property `source`, or with the tag `clippings`, as the web clippers write them. A folder that you excluded in Obsidian's settings, under **Files and links**, does not come either.
- A text that you answered a question about does not come again. Templates, notes with `status: page` and the copies of a sync do not come.

No text is due, and there is no count and no reminder. The plugin does not store what you read. Until you close Obsidian it remembers which texts it showed, so that the same one does not come twice before the others.

## Answer a question again

You answered a question last year. Today you would answer it otherwise. **Answer this question again** asks it once more in today's note. Your old answer goes with it, folded, and both answers stay.

There are three ways to start:

- Put the cursor in the old answer, or on its question, in the old daily note. Run **Answer this question again**, from the palette or from the right-click menu.
- **Draw a question**, choose **Ask my own…**, and pick a question that you answered. This also finds an answer that left with a piece.
- On the page of [Read an old text again](#read-an-old-text-again), press **Where is it from?** and then **Answer that question again**.

This is what is written in today's note:

```markdown
> [!ask] which chair is nearest?
> from [[Bank/lab#^b1]]
>
> > [!quote]- What you wrote in [[Sittings/2025-03-01#^aaa111|2025-03-01]]
> > The green chair by the stove.
> >
> > It has one short leg.

▏
```

The part with **What you wrote in** is a fold of Obsidian's own. It is closed, so you can write first and look later. Press its arrow to open it, or its link to go to the old note. It works without this plugin too.

- **The old note is not changed.** Its words are copied. When you change the old answer later, the copy stays as it was on the day you asked again. The old note shows the new one in its backlinks.
- **A third answer** carries both earlier ones, the oldest first, each in its own fold. With more than three, three come with their words: the latest ones, or the answer that you started from and the latest two. The others are links in one more fold, ten at most, and it says how many older ones there are.
- **A question about your own words** brings those words too, so that you know what it asks about.
- **Asked twice on one day**, it is there once: the cursor goes to it.
- **Finish for now** keeps the new answer as any other.
- **Mark this answer done, and follow up** sends the question and your new answer. The old one is not sent.
- **When you graduate the new answer**, the piece gets the new answer only. The fold goes out of the daily note with the question, and comes back when you take the graduation back. When you graduate the old answer, the link in the fold follows it.
- **The questions you left open** show it until you write something. The row says that you answered it before, and does not show the old words.
- **The draw** does not bring an answered question back by itself.

An answer that you never finished comes along too, when it stands in a daily note.

## Read a thread across days

A question in March, a follow-up to your answer in May, a follow-up to that in September, and the first question again the next year. They belong together, but you see them one day at a time. **Read this thread across days** puts them on one page.

Run it from the palette, a hotkey or the right-click menu, with the cursor in one of these:

- a question or its answer, in a daily note or in a piece;
- a line of a question bank;
- a paragraph that you were asked about.

In reading view there is no cursor. When the note has more than one question, the page asks which one.

The page goes from the first day to the last:

- The title is the first question. When it was asked about words of yours, they come first.
- Each answer has its day and the name of its note. Press the name to go there.
- A follow-up has its own question above the answer, and says which day it grew from.
- What you quoted stands apart from your own words. A picture is named, not shown. A long answer shows its beginning, with a button for the rest.
- When nothing was written for a month or more, a line says how long.
- A question with nothing under it is there too, and says when it comes back if it has a day.
- The page opens at the answer you came from, with a line at its side.

**Answer it again today** asks the question you came from once more in today's note, as [Answer a question again](#answer-a-question-again) does. That is the only thing here that writes, and it writes only in today's note.

**What is in a thread.** Only what the links say. Two questions are in one thread when they came from the same line of a bank or the same paragraph, or when one was asked about the other's answer. From any of them you get the same page. A question that only reads like another one is not in it. The question that ends a day, such as "where do you stop today?", is asked on every day and does not join the days.

**When something changed.**

- You renamed a note, or edited an answer: the page shows the note as it is now.
- The words left with a piece: they are read in the piece, on the day you wrote them.
- You deleted a note: its answer is gone. If you answered the question again later, that day has a copy, and the page shows the copy and says so. Without a copy, the follow-ups to that answer are a thread of their own.
- You deleted or changed the words that a question was asked about: the page says so, and shows the copy that stands in the question.
- You changed a paragraph that has no id: the questions about it no longer lead to it.

Comments (`%%` and `<!-- -->`) are not shown. Two such signs in words between back ticks count as a comment too, so what is between them is hidden. In a block of code they are shown. An answer in a note that Obsidian leaves out of its search, or that was clipped from the web, is not shown either: the page says how many there are. When the first question was asked about such a note, the page gives its name, and only the words that your question quotes.

When you open Obsidian for the first time on a device, it reads all your notes. Until that is done, the page waits, and says how many notes are read.

Nothing is sent, and nothing is kept. The page shows the notes as they were when you opened it.

## The three model jobs

JSON out. One request is enough when the reply can be used. When it cannot, the plugin asks again: at most four requests for follow-ups, and two for any other questions. When the server fails, follow-ups are asked for once more, and other questions are not. All of this together gets 20 minutes. Then nothing more is sent, and a message says so. Every call runs at temperature 0 except the Follow-up, which is sampled so that marking again finds other questions.

- **Follow-up** — reads the question and your whole answer, offers up to three next questions. Candidates that hand your answer back, re-ask what you just answered, or refer to the conversation are dropped in code before you see them.
- **Revisit** — for a paragraph you pointed at. Reads it with one line of framing (`in 2021, in "Koramangala"`) and asks about it.
- **Invitation** — for a paragraph the draw found. Reads it with *no* framing, finds the concern under it, and asks something you can answer from today.

Given the same list about georeferencing a map in QGIS, the Revisit asked *"what specific data layer did you align the PNG against?"* and the Invitation asked *"what does it cost to make a thing fit the map it was never drawn for?"*

![The list of follow-up questions about an answer on a door handle: the first words of the answer, three questions about the handle, the keys and the flat, then Different questions, Let these go, and a line that says how long the questions wait.](https://raw.githubusercontent.com/micahchoo/keep-writing/main/docs/img/followup.png)

The model abstaining is a legal answer and is never worked around. Calls are logged to the developer console under `[keep-writing]` — the job, how long it took and how it ended, never the request or your key.

## Change how it asks

Settings → **The AI's instructions** holds the parts of each prompt that decide how the model asks. They are text you control, not strings in the source:

| Box | What it steers |
|---|---|
| **Who is asking** | The interviewer, in one sentence. Used by the Follow-up and the Revisit. |
| **When you mark an answer** | Where the Follow-up looks in your answer. |
| **When you ask about a paragraph** | Where the Revisit looks in a paragraph you chose. |
| **When a paragraph is drawn** | How the Invitation turns an old paragraph into a question about now. |

Each box opens with the text the plugin ships, so you edit the real thing, not a blank. The reply format and the rules every question keeps — one question, under 25 words, never "you said" — are not in the boxes, and the code checks every reply against them. An edit can change what you are asked; it cannot stop questions from arriving.

When a box differs from the default, a **Restore** row appears under it. Clearing the box does the same. A box you have not edited follows the default, so a release that improves it reaches you.

## Reading your vault in graph view

Every answer is linked, so after a few months the graph is a picture of the interview. One thing spoils it out of the box, and one filter fixes it.

**Filter the bank out.** Seven draws in ten come from your question bank, and bank questions live in a small group of notes, so many links converge on those notes. In graph view's filter box:

```
-path:Bank
```

What is left is the part worth looking at: each day's writing tied to the older paragraphs that provoked it. A piece you keep returning to grows visible edges, because every answer's `answers` property links to what provoked it. The biggest node is the writing that keeps paying out.

One thing the graph cannot show: follow-up chains. A follow-up cites the answer it came from in the same note, and Obsidian draws no link from a note to itself.

## Grow a piece out of a day

A daily note holds threads: a question you drew, and the follow-ups that came from answering it. A new draw is a new thread. When one of them is turning into writing, run **Graduate threads to pieces** in that note.

1. Tick the threads to graduate. Each becomes its own piece.
2. Give each piece a title. With the model on, three lines beside the field say what you wrote about, so you have something to name it by. They are not saved.
3. Leave **Suggest headings** off, and each question becomes its section's heading. Tick it to get a suggested heading per section, which you can keep, edit, or put back to the question.

Your paragraphs move as you wrote them, into the folder you chose. An answer without a block id gets one (` ^a1b2c3`), so that you can take the graduation back later. It does not mean that the answer is finished. A table, a quote or code cannot carry one and gets none. Every wikilink to them, in any other note, is pointed at their new place. A Markdown link, `[words](note.md#^id)`, is not. The daily note keeps the rest of the day and lists the pieces under `graduated`.

A graduated piece has no `status`, so it is drawn as the piece you are writing, and questions about it name it by its title.

## Take back a graduation

The thread left too early, or into the wrong piece. Open the piece, or the daily note it came from, and run **Take back a graduation**. It is also in the right-click menu of both notes, and for 15 seconds in the message after you graduate.

The words go back into the daily note, each answer under its question and in its old place. Links in other notes to these paragraphs point to the daily note again. The piece goes to the trash. When Obsidian is set to delete files permanently, the piece is left where it is, and you delete it yourself. If you wrote nothing since, your words and links are where they were before you graduated. The block ids that graduating added stay behind the answers.

There is no time limit. What is needed to go back is one line in the properties of the daily note, `graduated-asks`: the questions, where they stood, and the properties as they were. It goes where the note goes, so you can take back a graduation next year or on another device. Do not edit that line. When you delete it, that graduation cannot be taken back any more, and your words stay in the piece.

**When you wrote on since**, nothing of it is lost, and you first see a list of what will happen:

- What you changed or added under a question goes back as it is now, under the same question. The list says how much that is, and shows how it begins.
- What you wrote in the daily note stays where it is.
- A heading of a lower level that you put in an answer goes back with it, and so do the words below. The list names it.
- An opening, a section of your own, a heading that you rewrote and a property that you added did not leave the daily note, so they do not go there. A paragraph that you moved under a heading of your own stays with it. A line of words with `===` or `---` right under it is a heading too. The piece then stays in the vault with those, and without the words that went back.
- When you merged the piece into another note, that note keeps its own words. When two pieces are in one note, you choose which goes back.
- A link to a paragraph that goes back follows it. A link to the whole piece, such as `[[The river]]`, to a heading in it, or to a block id that it does not have, is not changed: it can be older than the piece, or meant for another note. The list says how many there are, and where.

**It refuses, and changes nothing**, when the piece is not in the vault, when the same block id stands in both notes, when the properties of the daily note cannot be read, or when it is not certain which words answer a question. The message says which question. That is so, for example, when a code block above a question was not ended, because Obsidian then reads the question as code. It also refuses when the note has none of the block ids that left with the piece. A new note with the name of an old piece is such a note, and so is a copy without the ids. To take that piece back all the same, move the words by hand: their questions are in the property `graduated-asks` of the daily note. It also refuses when you merged the piece into its own daily note, because the words stand there already. It also refuses when two daily notes name the piece, because a sync tool made a copy. Delete the property `graduated-asks` in the copy, then try again. If you deleted the piece, put it back from the trash first. If you renamed or moved it outside Obsidian, undo that first.

**When Obsidian was closed in the middle of a graduation**, by a crash or a phone that ended the app, the plugin finishes it at the next start, and a message says so. That is so for the words, and for links in other notes that still lead to the daily note. A link that you changed since stays as you wrote it. When the answer, its question or the piece was changed since and the words stand in both notes, the plugin changes nothing. The message then names the daily note and the pieces to compare. When a note with such a link cannot be saved, the message names it, and the plugin tries again at the next start.

**When a graduation was stopped by an error**, such as a full disk, a piece can be left while the daily note still has all its words. Graduate again with the same title to go on. Or look whether all the words stand in the daily note, and delete the piece yourself. The command does not do that for you: no note says that this is the piece, and a note that only has the same words can be yours.

**When taking it back was stopped halfway**, run it again in the daily note. It goes on from there.

Undo (Ctrl+Z) does not take back a graduation. It would change one note and not the others.

A canvas is not changed. When a canvas shows the piece, the list says so.

## What it will not do

The plugin never writes a sentence into your notes that you did not type. Its entire write surface is five things:

1. **Its own frontmatter properties**: `answers`, `return-to`, `graduated`, `graduated-asks`, and `shipped` in a bank. Every other property, comment and quote mark stays as you typed it. If the properties at the top of the note cannot be read, nothing is written and the message says so.
2. **A block id** appended to your answer (` ^a1b2c3`), in your daily note when you finish an answer, or in the piece when you graduate. No existing character changes.
3. **A `> [!ask]` callout**, at the end of the `## Asked` section, with the text it asks about, and what you answered before, quoted under it. What you typed as your question to an old text stands in it as you typed it.
4. **Your own question**, as you typed it, at the end of `Bank/Custom.md` — only when you choose **New question**, or when you press or keep one from an old note. That line has a link to the old note.
5. **A block id on a bank line** — only when you run **Check and repair the question banks**, and never in `Bank/Custom.md`.

The paragraph a question came from is never written, not even an id. A paragraph without one is linked by an address computed from its words (`[[note#^kw-3f9a1c]]`). The link works and shows in backlinks; it opens the note at the top rather than at the paragraph. Edit the paragraph and it counts as a new one.

There is no code path that inserts, edits or rewords prose. The body of a note is yours. Nothing is written without you picking it first, and Escape writes nothing.


## Finish for now

When you have written enough, put the cursor in the answer, or on its question, and run **Finish for now**. The message **Answer kept, and linked to its question** says that it is done. The answer gets a block id, and the note gets a link to the question under `answers`. The model is not called, whether AI questions are on or off, and no question comes after.

- You do not have to wait for Obsidian to save. What you typed a moment ago is part of the answer.
- If the closing question is the one you answered, the answer becomes the place your next sitting can start from.
- On an answer that is already kept, it says so and leaves the answer as it is.
- With nothing written, it says so, and the question stays open.
- If follow-ups for this answer are still being made, finishing stops them. Follow-ups for other answers go on, and questions that wait already stay.
- A heading ends an answer. Words below a heading, or an answer that starts with one, cannot be kept until you put a line of words above it. The message says so.
- If another device changes the note in the same moment, your answer is found again by its question and its words. If that is not certain, the message asks you to try again.

You can keep typing in a finished answer. The link stays with it, because the block id stays behind your last words: the End key, or a click right of the line, puts the cursor in front of the id. When you press Enter and go on in the next line, the id moves there. After an empty line a new paragraph begins, and the id stays with the first one. The arrow keys still go through the id, so you can change it or delete it.

Until 0.12.0, words typed at the end of the line came behind the id, and links to the answer then found nothing. The plugin does not repair such notes by itself. Put the id back at the end of the paragraph.

With AI questions off, the right-click menu shows only **Finish for now**, because a follow-up needs the model. The command **Mark this answer done, and follow up** stays in the palette, so a hotkey you gave it still keeps the answer.

## Write on while the model works

A model on your own computer can take seconds or minutes. You do not have to wait for it. When you ask for a follow-up, or for questions about a paragraph, a message says that they are being made. Close the note, open another one, write.

- **Nothing opens by itself.** When the questions are ready, a message says so for 12 seconds. On a computer, the status bar then says **Questions wait** for as long as they do.
- **See them when you want.** Click the status bar, or run **Show the questions you asked for**, from any note. With one set you get the list, and with more you get a row for each. Escape closes the list, and the questions still wait.
- **Different questions** in the list of follow-ups asks again and leaves out the ones you saw. The old ones stay until others come. **Let these go** drops them.
- **One at a time.** Ask about a second answer, and it stands in line until the first has come.
- **Stop** is in the first message, in the right-click menu of the answer, in the list of what you asked for, and in the command **Stop making questions**. After it nothing more is sent for this request, and the reply is not used. It cannot call back what it sent: your server may still work on it for a while.
- **When your answer has changed** since the model read it, the list says so. When the answer is gone, its questions cannot be asked. They can again when the answer is back. When words stand behind its block id, so that it is no id any more, the answer gets a new one as you pick a question.
- **They are not stored.** Questions that wait, and requests under way, are gone when you close Obsidian or turn the plugin off. Your answer is in the note, so you can ask again.

A question you pick goes into the daily note it was made for, also when you are in another note.

## Ask for a follow-up later

Put the cursor back in the answer and run **Mark this answer done, and follow up** again. When questions for this answer wait, you see them. When none wait, the model makes new ones. This also works on an answer you finished without one, on any later day. In the right-click menu of a kept answer it is called **Ask a follow-up**. The link is already there, so nothing is written twice.

To take back a mark, delete the entry from the note's `answers` property. The source then comes back into the draw.

## Draw settings

**Use saved questions (%)** ranges from 0 (questions about your writing) to 100 (saved questions), with a default of 70.
When one jar is empty, draws use the other. A target still restricts draws to that note's paragraphs.
A draw reads Obsidian's own index of links and paragraphs, then reads only the notes it chose. Editing ordinary writing does not trigger a vault scan. Changes to bank notes refresh the bank list in settings.

## API key storage

API keys use Obsidian secret storage on the current device and are excluded from plugin `data.json`.
An existing plaintext key migrates on startup. The old value is removed only after secret storage succeeds.
An existing stored secret takes precedence. Old backups can still contain the previous plaintext key.
Remote endpoints still receive the text sent for composing questions; secret storage does not change that behavior.
