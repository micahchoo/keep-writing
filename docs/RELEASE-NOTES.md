# 0.18.0

- **Read this thread across days** is a new command. You answered a question in March, a follow-up in May, and the same question again a year later. Until now you saw them one day at a time. Now they stand on one page, from the first day to the last, each with its day and its note.
- Run it with the cursor in a question, in an answer, or on a line of a question bank. From each of them you get the same page. It works in a piece and in reading view too.
- Only what the links say is in a thread. Nothing is guessed from similar words.
- When you deleted a note, the page shows the copy of its answer that a later question has, and says that it is a copy.
- **Answer it again today** goes on from the answer you came from, in today's note. Reading changes no note. It works without AI, and nothing is sent.
- **Ask my own…**, **Answer this question again** and a question from **Collect questions from your old notes** now bring an old answer that you never finished. Until now, only finished answers came along.
- A daily note that lost the day in its name is no longer taken for today's note. Until now, a question could go into it when its file was made today, as every file is on a new device. Where none of your daily notes has a day in its name, a note that was made today still counts.

Known limits:

- The page shows the notes as they were when you opened it. Open it again to see what changed.
- When you change a paragraph that has no id, the questions about it no longer lead to it.
- When you delete an answer and no later question has a copy of it, the follow-ups to it are a thread of their own.
- Pictures are named, not shown.
- Letters that a keyboard puts together, as for Chinese or on many phones, are not held back in the first moment after you choose a question. They can still go to the top of the note.
- When a sync writes a note in the very moment in which Obsidian saves it, a line from that sync can be lost. This occurs in Obsidian without the plugin too.

Tested in phone emulation. Not tested with a real phone or with a real screen reader.

# 0.17.0

- **Collect questions from your old notes** is a new command. "Why did I stop drawing?" You asked yourself that in a daily note two years ago, and forgot it. The plugin now finds such questions and shows them to you, three at a time, each with its day and the words around it.
- Press one, and it is in today's note, with the old paragraph quoted under it and a link to the day. **Keep for later** puts it in `Bank/Custom.md`, where a draw can ask it. **Not this one** takes it away for good.
- Nothing is asked before you press, and the old note is never changed. It works without AI, and nothing is sent.
- Not every question mark is a question to yourself. Quotations, tasks, titles, links, code, and questions that you answered in the next words are left out. Some errands and some questions to other people still come, most of them at the end of the list. The guide says how often.
- The way there is also the first line of **Ask my own…**.
- When Obsidian is closed in the middle of a graduation, by a crash or by a phone that ends the app, the plugin finishes it at the next start and says so. Until now, the words then stood in the daily note and in the piece, or links in other notes led to nothing. When you changed the answer or the piece since, it changes nothing and names the notes to compare.
- When another plugin fills a new daily note in the first seconds, the opening question is no longer lost. When you undo the question, it stays away.
- Text that you paste directly after you choose a question now stands under that question. Until now it went to the top of the note.
- Letters that you type directly after you give a question a day no longer stop the day from being written.
- More ways to say a day: "tomorrow!", "this monday", "2 weeks from now", "in a fortnight".

Known limits:

- The plugin looks at signs, such as "Because" after the question. It knows them best in English. A question without a question mark is not found.
- A refused question can be put back only while the list is open. Later, type it in **Ask my own…**.
- 0.16.0 can ask a question that you kept with 0.17.0, but shows its link in the question.
- Letters that a keyboard puts together, as for Chinese or on many phones, are not held back in the first moment after you choose a question. They can still go to the top of the note.
- When you type in the very moment in which an empty new daily note opens, the first letter can be lost. This occurs in Obsidian without the plugin too.
- When a sync writes the daily note in the moment in which Obsidian saves it, a line from that sync can still be lost. This occurs in Obsidian without the plugin too.
- You type the day in English words or as 2027-03-12.

Tested in phone emulation. Not tested with a real phone or with a real screen reader.

# 0.16.0

- **Ask me this on another day** is a new command. Some questions come too early: "is the new job good?" is a question for the spring. Put the cursor on a question with nothing under it, run the command, and pick a day or type one, such as "in 3 weeks", "monday" or "12 march". On that day the question opens your new daily note, in place of a question by chance.
- **Ask my own…** has the same for a new question. Type it and choose **On another day**. The question goes into the daily note with its day, and your cursor stays where you write.
- Nothing piles up while you are away. One question comes back with each new daily note, the one with the latest day first. There is no count and no reminder. In the draw, one such question is a row of its own.
- A question comes back one time. When you leave it open again, it is a question like any other: give it another day, let it go, or do nothing. When you answer it before its day, it does not come. When you do not want it, let it go: if you only delete it from the daily note, it comes with the next one.
- The day is one line in the question, `> due: 2027-03-12`. It works without AI, and you can read it and change it without this plugin.
- Until now, the plugin wrote such a line when a line of a bank had `due: +7d` or a date in it, and nothing read it. Those days count now. If you have open questions with a day that is over, they come back one at a time.
- The list of questions you left open says when a question comes back.
- The question that opens a daily note no longer comes when you have begun to write there. **Draw a question** gives you one. Until now, it could land in the middle of the word that you typed. When you wait, it stands below the line that your cursor is on.
- When you graduate a thread, a question that waits for its day stays in the daily note.
- When a sync wrote a line while the plugin saved the same note, the editor could stay behind the file, and the next save wrote over that line. The plugin now makes sure that the editor has read the file before it saves.
- When today's note takes some seconds to open, the plugin now waits until it is read. Until now, after 3 seconds it said that the question was there already, asked nothing, and could put the text of the note that you came from into today's note.
- What you type while a note opens is not lost when that note does not open, or when you close it: a message shows your words.
- The Delete key, in the moment before the cursor is in place, no longer takes the first letter of today's note.
- Links and pictures in a text that is quoted from a note in another folder now lead to the same place as before. This is so for old answers in a fold and for paragraphs that you are asked about.
- `10 m ^2` at the end of a paragraph is now quoted whole, and so is each line of code and of a formula.

Known limits:

- An old answer that you never finished has no link to its question. It comes along only when you start from it.
- When you change the old answer later, its copy in the fold does not change.
- When a sync writes the daily note in the moment in which Obsidian saves it, a line from that sync can still be lost. This occurs in Obsidian without the plugin too.
- Letters that a keyboard puts together, as for Chinese or on many phones, are not held back in the first moment. They can still go to the top of the note. The same is so for text that you paste in that moment.
- You type the day in English words or as 2027-03-12.

Tested in phone emulation. Not tested with a real phone or with a real screen reader.

# 0.15.0

- **Answer this question again** is a new command. Put the cursor in an old answer and run it: the same question goes into today's note, and what you wrote before is folded in it. The fold is closed, so you can write first and look later. Until now an answered question was done, and to answer it again you had to find and copy your old words by hand.
- Both answers stay. The old note is not changed, and the link in the fold leads to it. The fold is plain Markdown and also works without this plugin. With a third answer, both earlier ones are there.
- **Ask my own…**: a question that you answered now brings that answer with it, also when it left the daily note with a piece.
- **Read an old text again**: when the text answered a question, **Where is it from?** now shows **Answer that question again**.
- When a follow-up is made for the new answer, the old one is not sent.
- What you type directly after you choose a question now stands under that question. Until now, letters typed in the first moment went to the top of the note. This was so for a drawn question, **Ask my own…**, a question that you left open, **Write about it**, and a question that the model made.
- When you hold the Enter key to choose a drawn question, no empty lines are added to the note.
- The Tab key stays in the list of open questions and on the page with an old text. Until now it went to the note behind.
- The draw now offers paragraphs in Chinese, Japanese, Thai, Lao, Khmer and Burmese. Until now it counted words by their spaces, and took such a paragraph for one word.
- **Read an old text again** no longer shows clippings (a web address in `source`, or the tag `clippings`) or folders that you excluded in Obsidian.
- `10 m ^2` at the end of a line inside a paragraph is quoted whole. At the end of the paragraph, `^2` is still left out, because Obsidian reads it as a block id there. Until now `^2` was taken for a block id and left out.
- A paragraph with its block id alone below an empty line can now be asked about. Until now the plugin said that the paragraph had changed.

Known limits:

- An old answer that you never finished has no link to its question. It comes along only when you start from it.
- When you change the old answer later, its copy in the fold does not change.
- Links in the fold are copied as they are. When your old note is in another folder, a link that begins with `../` or `./` can lead to another place. The old note itself is not changed.
- When a sync writes the daily note in the moment in which you press **Finish**, a line from that sync can be lost. In a test that writes within 0.16 seconds of the press, this was 2 of 60 when all was saved, and 8 of 60 when you had just typed.
- Letters that a keyboard puts together, as for Chinese or on many phones, are not held back in the first moment. They can still go to the top of the note.

Tested in phone emulation. Not tested with a real phone or with a real screen reader.

# 0.14.0

- **Read an old text again** is a new command. It shows you one of your own texts, three weeks old or older, without its name, its date, its links and the question it answered. Without these you can read it as if somebody else had written it. Until now, old writing came back only as a row in the draw, with its name and date beside it, and only to be answered.
- From the text, one press leads to writing. Type what you would ask the person who wrote it, or leave that empty, and press **Write about it**. The question goes into today's note with the text under it.
- **Another text** shows another one, and **Where is it from?** shows its note, its day and its question. Chance chooses the text. Nothing is due, nothing is counted, and what you read is not stored. Reading changes no note.
- It works without AI. When AI questions are on, **Let the model ask** sends the words on the page to the server in your settings. What the page leaves out is not sent, and nothing is sent before you press it.
- **Read an old text of yours…** is also in the list when you draw. **One you left open…** is still the last line there.
- **Graduate** while another program writes the same daily note: the plugin now finds your answer again in the changed note and goes on. Until now it stopped, and the answer stood in both notes. A line from the other program is also lost less often. In a test that writes at that moment, 26 of 600 runs were wrong with 0.13.0, and 3 of 600 are now. Obsidian's own way to change a file, without this plugin, lost a line in 46 of 400 such runs.
- When the answer that you graduate changes at that moment, its new words stay in the daily note, and a message says that the piece is a copy.
- The list of questions you left open now sees three more kinds of answer: a number with a full stop, as in `1987.`; words with `---` in the line below them; and words behind the `from` line. It also sees an answer under a small heading when the question itself stands under a small heading.
- A paragraph with a block id can now be asked about when there is no blank line between it and a heading, a list, code or the properties. Until now the plugin said that the paragraph had changed.
- When a second settings file cannot be read, it is kept as `data-unreadable-2.json`. Until now it replaced the first one that was kept.
- The lists and pages that the plugin opens for open questions and old texts have a name and a role for screen readers.
- On a phone, a tap on the list of open questions does nothing while the list still slides in. Until now such a tap could let the wrong question go.

Known limits:

- When another program writes the daily note in the last moment before Obsidian saves it, a line from that program can still be lost. The plugin reads the note again directly before that moment, and Obsidian has no way to lock a file.
- When a graduation does not end, the next one in the same daily note waits ten seconds, and then says so and does nothing. Other notes are not held up.
- When Obsidian is stopped while you graduate, the answer can stand in the piece and in the daily note. Graduate again to go on.
- A text without a day in its note is as old as its file. A sync can make a file newer than its words.
- When you change an old text while you read it, **Write about it** says so and asks nothing. Take another text.
- When you press **Write about it** and write nothing, the question stays in today's note. Undo takes it out, and the list of questions you left open shows it.

Tested in phone emulation. Not tested with a real phone or with a real screen reader.

# 0.13.0

- **Show the questions you left open** is a new command. It lists the questions in your daily notes that have nothing written under them: three at a time, the newest first, with a search through all of them. Until now you had to find them by hand, because an open question looks like an answered one in Obsidian's search.
- Press a question, and its note opens with the cursor under it, ready to write. This also works from reading view, in a folded part of a note, and when the note is in its own window.
- **Let it go** marks a question that you will not answer, with one line in the question: `> let go: 2026-03-01`. The question stays in the note. **Put it back** takes the line out again.
- When you draw, the last line is now **One you left open…**.
- The list does not say how many questions are open. It is there to help you write one answer.
- A setting that cannot be read no longer stops the plugin. Until now, a folder name in `data.json` that was not text did. The plugin now uses the default for that one setting, keeps all others, and says which one it was. The file keeps what stood there until you change that setting.
- A daily note of a day that is over no longer gets an opening question when it comes into the vault. Until now, each such note that a sync brought got one when it had none under `## Asked`: the notes of a whole year on a new device, and the copies of a sync conflict. The plugin reads the day from the name of the note, in the form that is set in Daily notes. A note with another form of name counts as new. Such a question stays there until you delete it, and the new list shows it. When you make a note for an earlier day yourself, use **Draw a question**.
- When the whole settings file cannot be read, it is kept as `data-unreadable.json` before new settings are saved. Until now it was written over with the defaults at the next start after an update.

Known limits:

- A question with a few words under it is not in the list, also when you did not finish it.
- A question that left its daily note with a graduated piece is not in the list while it is in the piece.
- A question that you let go can come again in a draw, because its bank still has it.
- When you press a question and write nothing, the empty lines that were made for your answer stay in the note.
- When another program writes a daily note in the same moment in which you let a question go, the lines from that program can be lost. In a test that wrote at that moment this happened in 1 of 25 runs. Obsidian's own way to change a file, without this plugin, lost 13 of 200 in a similar test.
- When a property stands twice in a note, Obsidian cannot read the properties of that note, and does not change the links in them when you rename a note. This is so for each property, also for `return-to`. Delete one of the two lines.

Tested in phone emulation. Not tested with a real phone or with a real screen reader.

# 0.12.0

- When you ask for a follow-up, you can write on while the model works. No list opens by itself. Until now, a list opened when the questions came, and the letters that you typed at that moment went into its search box.
- A message says when the questions are ready. They wait until you pick one, let them go, or close Obsidian. On a computer, the status bar shows that they wait.
- **Show the questions you asked for** is a new command. It works from any note. Pick a question, and it goes into the daily note that it was made for.
- Escape closes the list and keeps the questions. Until now they were lost, and seeing them again took a new request.
- **You can write on at the end of a finished answer.** The End key and a click right of the line now put the cursor in front of the block id. When you go on in the next line, the id moves to its end. Until now your words came behind the id, so it was no id any more: links to the answer found nothing.
- A slow model gets up to 20 minutes for questions, all tries together. Until now the plugin gave up after 30 seconds, sent the same request again, and did not use the replies that came later.
- **Stop** is in the message, in the right-click menu, in the list of what you asked for, and in the new command **Stop making questions**. After it, nothing more is sent for that request, and its reply is not used.
- One request goes out at a time. A second one stands in line. When you stop it there, it is never sent.
- Each list says which answer it is about. When you changed that answer since, the list says so. When the answer is gone, the question is not asked. Until now it was written with a link to nothing.
- When you change the server or turn AI questions off, requests under way are stopped. Until now a second request could still go out.
- The same is true for questions about a selection and about a paragraph that the draw found.
- The questions that are sent to your server have not changed. One header has: `Connection` is now `close`. Until now, when a connection broke, the app could send a request a second time, also after you stopped it.

Known limits:

- In a note from an older version, words can stand behind a block id. The plugin does not repair this by itself. Move the id to the end of the paragraph. When questions wait for such an answer, picking one gives the answer a new id.
- With vim keys, `$` puts the cursor on the last letter of the id. `A`, `o` and `$a` write in front of the id. `J` in such a line can leave the id in the middle of the paragraph.
- A request that was sent cannot be called back. Your server may still work on it for a while after you stop it. The next one can then take longer.
- Questions that wait are not stored. When you close Obsidian or turn the plugin off, they are gone, and requests under way too. Your answers are in your notes.
- A phone has no status bar. When you miss the message there, run **Show the questions you asked for**. A phone can also end a request when you leave the app. This was not tested.
- The lines and headings that the model makes in the form of **Graduate threads to pieces** still have 30 seconds.
- As before, when a sync tool writes into the daily note in the same moment in which a question is put there, a line from the sync can be lost. In tests that wrote at that moment this happened in 2 of 280 runs.
- As before, a note can be empty when the app is ended in the instant in which Obsidian writes it. Obsidian's **File recovery** has the earlier text.

Tested in phone emulation. Not tested with a real phone or a real model.

# 0.11.0

- **Take back a graduation** puts the words of a piece back into the daily note, each answer under its question and in its old place. Links to these paragraphs point to the daily note again, and the piece goes to the trash. Run it in the piece or in the daily note, from the command palette or the right-click menu. The message after you graduate also has the button, for 15 seconds.
- Graduating now adds a block id (` ^a1b2c3`) to each answer that has none, so that the way back can find it. The id stays behind the answer when you take the graduation back. It does not mean that the answer is finished.
- When you wrote nothing since, all your words and links are back where they were. What can differ is such a block id, and one empty line, see the limits.
- When you wrote on since, in the piece or in the daily note, all of it is kept. You first see a list of what will happen, with how much was written since and its first words, and you can leave it.
- There is no time limit. It works after a restart and on another device, because what it needs is in the daily note itself, in one new property: `graduated-asks`. You see this property as one long line. Leave it as it is.
- Only what left the daily note goes back, with what you wrote under the same question. An opening, a section of your own, a heading that you rewrote and a property that you added stay in the piece, and then the piece stays too. This is also so when you merged the piece into another note: that note keeps its own words.
- A note is put in the trash only when the daily note names it as the piece and it holds a block id that left with the piece. A name, a title, a heading or the same words are not enough.
- A heading of a lower level (`###`) in an answer, with the words below it, now belongs to the answer: it leaves when you graduate, and it comes back. Until now, graduating left these words behind in the daily note. A heading in the daily note that ended an answer before, because it is of a lower level than its section, now goes along too.
- An answer with code in a list or a quote, a `#` line in a code block, a comment, a formula or HTML now leaves and comes back as a whole. Until now a `#` line in a code block ended the answer, and a new question could be put into the code.
- Links to a table, a list or a quote whose block id is on its own line now follow when you graduate. Until now they did not.
- When an answer begins a code block and does not end it, it does not graduate with another question below it, and the message says so. In the piece, the next question would be a part of the code.
- When a graduation is stopped halfway, by a full disk or because the app was ended, you can now go on with the same title, or delete the piece that is left. Until now the title was then taken, and an unfinished piece could stay without a word about it.
- When a graduation fails, no piece is put in the trash any more. A sync tool could have been writing in it.
- Repaired: **Leave a place** in an open note with Windows line endings, while you typed, could double the whole note or scatter letters. When keep-writing writes in such a note while it is open, the note now gets plain line endings. Obsidian does the same when you type a letter in it.
- Repaired: when a note was open in two panes and you typed in one while an act ran in the other, the typed letters could stand in the note twice. This was so since 0.10.0.
- When a link in another note cannot be saved, the others are still changed, and the message names that note.
- Undo (Ctrl+Z) no longer takes back one half of a graduation. Until now it put the words back into the daily note while the piece had them too.
- When you graduate, the other properties of the daily note keep their comments and quotes.

Known limits:

- A graduation made with 0.10.0 or earlier cannot be taken back with this command. Those versions did not keep the questions.
- If you deleted the piece, put it back from the trash first.
- A link to the whole piece, such as `[[The river]]`, to a heading in it, or to a block id that it does not have, is not changed. The plugin cannot know what you meant by it. The list says how many there are, and in which notes.
- An unfinished answer that went out and came back has a block id. When you later finish another question of the same daily note that comes from the same place in your bank or notes, the first answer counts as finished too.
- When it is not certain which words in the piece answer a question, nothing is changed, and the message names the question. This is also so when Obsidian and the plugin do not find the same headings in the piece.
- A piece can be taken back only by its block ids. When you deleted all of them, nothing is changed, and the message says how to move the words back by hand. This is also so for a piece in which no answer can carry a block id, for example only a table or only code.
- When you renamed or moved a piece outside Obsidian, undo that first. When you merged a piece into its own daily note, its words stand there already, and nothing is changed.
- When you took a question's heading out of the piece, or renamed the headings, and it is then not certain which words answer which question, nothing is changed. Put the heading back above its words, then try again.
- When you renamed a note that is linked in a question, Obsidian changes the link in the piece, but not in the kept question. The question comes back with the old link, which then finds nothing, and the piece stays with the new heading.
- When you take the threads of one day back one by one, and a quote, a list or HTML stood right above a question with no empty line between, one empty line can be added there. Without it, the question would be a part of the quote while another thread is still out.
- When a sync tool made a second copy of the daily note, both say that they graduated to the piece. Nothing is changed until you delete the property `graduated-asks` in the copy.
- When Obsidian is set to delete files permanently, the piece is left in the vault with its words, and you delete it yourself. The list says so first.
- When you rename or move a piece, Obsidian writes the properties of the daily note again, and comments and quotes there are gone. They come back when you take the graduation back, if you changed no property in between.
- A canvas that shows the piece is not changed. The list names it before you agree.
- If the app is ended in the moment between the change of the daily note and the change of the links, links in other notes find nothing until you take the graduation back.
- When a sync tool writes into the daily note in the same moment in which a graduation is taken back, a line from the sync can be lost. In tests that wrote at that moment, this happened in 21 of 375 runs with the daily note open, and in 1 of 255 with it closed. Obsidian's own renaming of a linked note lost such a line in 20 of 90 runs. A line that a sync writes into the piece in that same moment can be in the trash with the piece.
- When a sync tool puts an older daily note back in the few milliseconds in which the piece goes to the trash, the words are only in the trash. The message says so, and what to do.
- If the app is ended in the instant in which Obsidian writes the daily note, that note can be empty. This is so for every save in Obsidian. It happened once when the app was killed 64 times during a graduation or its way back. Obsidian's **File recovery** has the earlier text.
- When a sync tool has written only the first part of the daily note, and the graduation is taken back at that moment, nothing is changed if the plugin had just read the whole note. If the part was there before the plugin read the note, it cannot know that more is to come.
- After an act that was stopped halfway, a link can come back with the full path of the daily note where it had only the name.

Tested in phone emulation. Not tested with a real phone or a real sync service.

Requires Obsidian 1.13.0 or later.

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
