# Piazza: scope

## Purpose

Everything a signed-in student or instructor does on Piazza, from an agent session instead of a browser: read a class's feed,
posts, answers and followups, search, files, statistics and settings; write posts, answers, followups, edits, marks, polls and
drafts; run a class as its instructor. Piazza publishes no API for this, so the tool speaks the one the page uses.

Beyond the page: the timeline of a post, one list of all files of a class, a copy of a class on disk, a post drawn as HTML, PDF or PNG.

## Terms

| Term on the page | What it is |
|---|---|
| class (network, `nid`) | A course space; the API calls it a network |
| post (`cid`, number `@N`) | A question, note or poll in a class feed |
| feed | The list of posts on the left, grouped by week |
| student answer / instructor answer | The two answer slots of a question (`s_answer`, `i_answer`) |
| followup discussion | Threads under a post (`followup`), with replies (`feedback`) |
| folder | A tag a post is filed under |
| Resources | The class's files and links, by section |
| Class at a Glance | The class landing page |

## Test area

The notes and rows speak of two classes: the **read class**, an inactive class in which the developer is a student and only reads,
and the **write class**, an active class of the developer's own with nobody else in it, in which the developer is the instructor.
An instructor account can open such a class.

- Test content is titled `deneme` ("test"), holds nothing private and is deleted at the end.
- Nothing is written on another person's post. Unread posts of the read class stay unread.
- Never live: whatever reaches other people (enrolling, inviting), changes the account itself (name, email, password, membership),
  costs money, or closes or deletes a class.
