# 0.10.0

- **Leave a place to return to** keeps where you stopped, with one press, in any note. **Leave a place, in your own words** lets you say what you want to come back to. Both are in the command palette and the right-click menu, and can go in the phone toolbar. No model is called and nothing has to be set up.
- When you come back to today's daily note, half an hour later or weeks later, it offers the place with your words: **Go there**, **Later** or **Drop it**. It does not come while you write in a note, in its title or properties, or in the form for a place, and it goes away when you start to type. It asks at most once a day, on three days at most on each device. After that the place waits in the draw and in **Return to the place you left**.
- **Go there** puts the cursor at the end of the words you stopped at, in the pane that already has the note open if there is one. After a question, a quote, code, a table or a heading, it puts the cursor on an empty line of its own, and adds empty lines when there are too few.
- One place waits at a time: the newest. When you leave a new one, an older one is not offered again, also not after you take the new one, unless you delete the property of the new one. Words of your own that you wrote for an earlier place in the same note stay in its properties.
- The place is found by its words or its id after you edit, rename or move the note. If the paragraph is gone, you still see the words you left.
- The answer to a closing question such as "where should we pick up?" is now always kept as the place. Until now it was lost without a message in a vault with no `me.md` when the day was not about one note. A bookmark you already have is still offered, until you leave a place.
- When an answer is linked, the other properties of the note stay as you typed them: comments, quotes, order and lists. Until now comments were deleted.
- When the properties of a note cannot be read, nothing is written and the message says so. Until now the answer got an id without its link, and an error in code was shown.
- After you draw a question into a note, the cursor is on the empty line under the new question. Until now it could be on the question itself, and typing broke it.
- One undo takes back a finished answer, and a second one the place that a closing answer left. What you type after you finish is an undo step of its own, except the end of a word that an input method was still building. Until now a finished answer took two undos.
- An answer followed directly by a table is no longer called "not kept" when it was.

Known limits. The first two are the same in 0.9.1:

- When a sync tool writes into a note in the same moment in which you finish an answer there, lines from the sync can be lost. In a test that wrote at exactly that moment, this happened in 12 of 320 runs.
- When a note is open in two panes, the last letters that you type in one pane just before you finish an answer in the other can be lost.
- After **Go there**, wait until the other note is on the screen before you type. Keys that you press before that go to the note you were in.

Tested with simulated input methods, and in phone emulation. Not tested with a real phone or a real Hindi or Malayalam keyboard.

Requires Obsidian 1.13.0 or later.

# 0.9.1

- Fixed: the source did not install with npm 11, so Obsidian's automated plugin review could not build it. The plugin works as 0.9.0 does.

# 0.9.0

- **Finish for now** marks an answer done and stops there. The model is not called and no question comes after it. It is in the command palette, in the right-click menu of a daily note, and can go in the phone toolbar.
- Change your mind on any later day: right-click the finished answer and choose **Ask a follow-up**. **Mark this answer done, and follow up** works as before and keeps the hotkey you gave it. Finishing while a follow-up is being composed stops it, and no call to the model leaves after that.
- An answer can be marked done as soon as you stop typing. Until now, doing it in the first two seconds, before Obsidian saved, could fail with "No answer under this Ask yet."
- Answers that were refused are now kept: a short answer whose words are also elsewhere in the note, and a line followed directly by a list, a rule, a formula or HTML. The cursor can also be on the question.
- When an answer cannot be linked, the message gives the reason and what to change: it opens with a quote, a table, code or a heading, or a line of dashes turns it into a heading.
- If another device writes the note while you finish, the mark still goes to your answer. If your answer cannot be found with certainty, nothing is called kept.
- When one question is asked twice in a note, a follow-up reads the answer you asked about.
- In the phone toolbar, **Draw a question**, **Finish for now** and **Mark this answer done, and follow up** each have their own icon.
- With AI questions off, the right-click menu shows only **Finish for now**. The answer actions show only in daily notes.

Requires Obsidian 1.13.0 or later.

# 0.8.0

- **Ask my own…** is the last row of every draw, even an empty one. Search every question in every bank, answered ones included and marked with the note that answered them, and pick one. Or type a new question: it is added, as you typed it, to `Bank/Custom.md` and asked at once.
- `Bank/Custom.md` needs no ids. Any list line you type there, from any device, is a question: searchable, drawable, and retired when answered. Change its words and it is a new question.
- **Check and repair the question banks** gives an id to bank lines that have none, which until now were silently skipped, and a new id to a repeated one. An answer to a Custom question you have since reworded is linked to what it became. What it cannot decide alone, it lists.

Requires Obsidian 1.13.0 or later.

# 0.7.0

- **Set up keep-writing** replaces the first-run offer to fill the question bank. It finds your daily notes folder, lists the folders that hold your writing with how many paragraphs each has, offers the banks, and checks for an AI server. Nothing changes until you start, and it ends by drawing your first question. Run it again from the command palette.
- If Obsidian's Daily notes plugin writes into your questions folder, today's note is made by that plugin, in your date format and with your template. Settings offers to use its folder.
- Settings → **Check the server** lists your server's models and turns **Model name** into a choice. It also finds Ollama and LM Studio on this device, and offers to switch to one when your server is not answering.
- When the AI server cannot be reached, the message says where to fix it.
- **Ask about writing in** shows how many paragraphs each folder holds, and how many questions can come from in all.

Requires Obsidian 1.13.0 or later.

# 0.6.0

- Paragraphs without a block id are drawn. Until now only a paragraph that already carried an id could be, so a vault without them got no questions from its own writing. Nothing is written into the paragraph: it is linked by an address computed from its words (`^kw-…`), and answering it retires it like any other.
- **Ask about the selection** no longer adds a block id to the paragraph you selected.
- Every question from your writing now has the paragraph it came from quoted under it, as text. A drawn paragraph was not shown before, and a chosen one was embedded.
- When a draw finds nothing, it says why: nothing in the folders you chose and the bank, or everything answered.
- Settings → **The AI's instructions**: who is asking, and where the AI looks when you mark an answer, point at a paragraph, or draw one. Each box holds the whole list it steers by, up to 250 words, with a **Restore** row to put the default back. The reply format stays fixed. An instruction you edited in 0.5.0 keeps working: the list it was added to is put in front of it.

Requires Obsidian 1.13.0 or later.

# 0.5.0

- 1,202 new questions: 767 in autobiographical, 60 in learning, and 375 prompts in invention. The bundled banks now hold 3,576.
- Banks you already installed can receive them. The first time Obsidian loads this version, it shows how many new questions each installed bank would gain and adds nothing unless you agree. **Add new questions to installed banks**, and **Add new questions** in settings, do the same at any time. New questions go into the section of their register. Nothing you wrote or changed is edited, and a question you deleted does not come back.
- Each bank note now carries a `shipped` property: the highest question number of each kind it has received. It is how an update knows what is new. Leave it in place.
- Settings → **What the AI looks for** holds two instructions you can edit, up to 100 words each: one for questions about a paragraph you choose, one for questions drawn from your older writing. Clear a box to restore the default. Notes in a `Lenses` folder are no longer read.
- Follow-ups can be asked for again: marking an answer again usually finds other questions, and **Different questions** in the chooser leaves out every question it has already shown.
- A follow-up is now written with the questions and answers that led to it in the same thread. Questions about a paragraph you point at have their own instructions to the model, instead of borrowing the follow-up's.

Requires Obsidian 1.13.0 or later. Existing bank notes are kept as they are until you choose to add the new questions.

# 0.4.0

- The bank list starts closed behind **Installed banks**, with a count. Open that page to adjust frequencies or open a bank note.
- Rewrote settings descriptions to explain what each control changes. Opening a bank note now closes Settings so the note is visible.
- Added 100 ordinary-life questions, reviewed against the personal Bank test. Short, particular answers are welcome; no project is needed.
- Settings now let you choose bundled banks, copy agent instructions for a new bank, and set draw weights per bank. Imported Markdown banks appear automatically. Weights apply to both opening questions and manual draws; 0 pauses a bank.
- The default bank mix is ordinary life 30, autobiographical 25, autoethnographic 20, learning 15, and invention 10. Custom banks start at 10. Empty and fully answered banks yield their share to the others.
- The folder dropdowns in settings list every folder in the vault, including folders made or renamed while Obsidian is open. In 0.3.0 they offered only the folder already chosen, and no **Add a folder** list, until the plugin was reloaded.
- The default model name is now `qwen3.8-27b`. Existing configured model names are kept.

Requires Obsidian 1.13.0 or later. Existing bank notes are preserved; install the ordinary-life bank from settings.

# 0.3.0

- A draw reads only the notes it chooses. Over 250,000 synthetic notes a draw takes 58 ms, where it took 6 s. The plugin no longer does work each time any note is saved.
- Marking an answer writes `answers` on the answer only. It no longer writes `answered-by` on the source, or `registers` on the answer. Properties already in your notes are not changed.
- Removed: **Reopen latest follow-ups**, **Unmark this answer** and **Open the menu**. The right-click submenu stays, and offers **Graduate threads to pieces** in a daily note. To get follow-ups again, mark the answer again. To take back a mark, delete it from `answers`.
- New: **Graduate threads to pieces**. A question and its follow-ups move out of a daily note into a new piece, word for word, with the questions as headings. Every link to a moved paragraph follows it. The model can summarize a thread to help you name it, and suggest headings when you ask; neither is written unless you pick it.
- The chooser's paragraph count includes blocks it has not read yet, so it can be higher than before. Two tellings of one paragraph are now two blocks.

Requires Obsidian 1.13.0 or later. A saved follow-up offer from 0.2.9 is dropped from plugin data on the next settings write.

# 0.2.9

- Accepting a saved follow-up no longer writes the paragraph's block id a second time when it already has one. The one body edit the plugin makes is now covered by tests that drive the writer that ships; until now they drove a twin nothing called.
- The saved follow-ups (the ones **Reopen latest follow-ups** shows) keep their rules in one place: a question leaves the offer only once its Ask is written, two clicks write once, and an offer replaced by a newer one accepts nothing. Same behaviour, now tested.
- Internal: answered-ness and the jar cache move out of the Bank module; what a reach decides (Lens, composer, embedding) is one table; the bank share default and its clamp are declared once; unmark reads the property names from the modules that own them; the cooperative work budget counts its own steps.

Requires Obsidian 1.13.0 or later. No change to stored data or settings.

# 0.2.8

- Preserve the selected source across delayed acceptance. Refuse changed or ambiguous paragraphs without writing to unrelated prose.
- Revalidate answers before marking them when text changes during an asynchronous operation.
- Scope targeted draws before deduplication and reuse unchanged extraction. Keep cache invalidation and disposal tied to the current file generation.
- Yield during large draws and replace repeated heading scans with indexed lookup.
- Preserve the saved follow-ups, secret storage, safe unmarking and bank-share controls from 0.2.7.
- Verify package, lockfile, manifest and tag versions before publication.

Requires Obsidian 1.13.0 or later. Synthetic large-vault checks do not establish mobile or device-specific performance.
