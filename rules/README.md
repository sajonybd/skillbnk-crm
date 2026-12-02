# skillBNK rules: how the CRM, the extension, ChatGPT and Claude stay in sync

This folder is the single source for the writing and contact rules. Nobody keeps a second copy by hand. If you are a person, read "What you do". If you are an AI, read "Architecture" and "Rules for an AI that edits rules".

## Short version
1. Edit a file in `rules/`.
2. Run `npm run sync-rules`, then `npm test`.
3. Commit and push to `main`. Render redeploys the CRM.
4. Reload the Chrome extension. Everything else follows by itself (details below).

## Architecture

```
 rules/*.md  (the only place rules are edited)
      |
      |  npm run sync-rules  (scripts/sync-rules.mjs)
      v
 server/data/rules-text.js      extension/rules-text.js     <- generated, never edited by hand
      |                                |
      v                                v
 CRM server (Render)             Chrome extension (side panel)
 server/lib/ai-prompt.js         extension/followup.js (style check, follow-ups)
   buildSetup()  = setup prompt  extension/sidepanel.js (sync, research)
   buildLeadPrompt() = per-lead prompt  extension/engage.js (likes, comments)
      |                                |
      |  GET /api/leads/ai-setup       |  asks the AI, saves answer + drafts back
      +--------------------------------+
                     |
                     v
          ChatGPT (skillBNK project)  or the API
          reads: setup prompt + per-lead prompt
                     |
                     v
          drafts saved in the CRM  ->  a person reviews and approves  ->  a person sends and logs it

 Claude skills (skillbnk-lead-qualification, skillbnk-first-email-draft, shiblu-voice-writing, skillbnk-daily-linkedin-engagement)
   each run: git clone this repo, read rules/*.md, then do the work. Claude never keeps its own copy of the rules.
```

## What is in this folder

| File | What it is | Who reads it |
|---|---|---|
| writing.md | First-touch writing standard: expert pilot invite, subject formula, sample video library, full name "Shiblu Ahmad", Zoom or Google Meet only, banned phrases | CRM per-lead prompt, extension drafting and style check, Claude skills |
| routes.md | How to contact a qualified lead: email, website form, connection note, LinkedIn reminder, backups including InMail; limits | CRM setup prompt, Claude skills |
| qualification.md | Target, established-company test, core-business test, evidence rules | CRM setup prompt, Claude skills |
| qualification-details.md | Booking-link step, three-offer package, Quick Skill link, Gary-type questions, rules log | Claude skills only |
| email-draft.md | Details behind writing.md: Pattern B, experience facts, meetings, output format, checks, rules log | Claude skills only |
| version.txt | One line naming the writing standard version | CRM, extension, review blocks |

Other rule text still lives elsewhere: `server/data/rules-v8.js` (hard, soft and conditional rules H, S and C, and the optional saved copy on the CRM Playbook page) and some rules inside `server/lib/ai-prompt.js` (activity-history reading, status handling). The CRM Playbook page only replaces `rules-v8.js`. The three generated texts above always apply, so do not repeat them on the Playbook page.

## Who gets a rule change, and how

| Where | What happens | Automatic? | Your action |
|---|---|---|---|
| CRM (Render) | Builds the prompts from the generated text | Yes, after the deploy | Push to main |
| Chrome extension | Has its own generated copy for drafting and the style check. It also pulls the setup prompt from the CRM every 2 minutes | The setup part yes; the bundled writing and style check only after a reload | Reload in chrome://extensions after each deploy |
| ChatGPT project | Sees the setup prompt and each per-lead prompt. When the rules version recorded on a lead differs from the CRM's, the extension sends "RULES UPDATED" with the new rulebook ahead of the next update for that lead | Yes, per lead, the next time you work on it | First time only: paste the master prompt into the project (see below) |
| Claude skills | Clone this repo at the start of every run | Yes, once the skills are saved and the repo is pushed | None for a rule change; re-save skills only when the skill's own steps change |

The rules version is a short code (`rules_version`) that now covers the rulebook, the setup text and the writing standard together, so any change to them makes old chats ask for the update. The extension's sync box shows it: "Synced ... rules <code>, writing standard <version>, extension v<number>". If it says "writing standard MISSING", the CRM server has not been updated yet.

## What you do

### Changing or adding a rule
1. Find the right file: writing, contact or qualification (table above). A new topic can be a new `.md` file, but add it to `scripts/sync-rules.mjs` and `server/lib/ai-prompt.js` too, and to the test.
2. Edit the file. Add a dated line to the rules log in `email-draft.md` or `qualification-details.md`, and one line to the decision log in the project.
3. Bump `rules/version.txt` when the writing standard changes (for example "v9 (date: what changed)").
4. `npm run sync-rules`, then `npm test`. `test/rules-sync.test.js` fails if a generated copy is stale or an old rule (no cold email, a call offer, "Shiblu" without "Ahmad") is still in the prompt. The `api` and `ops` tests may already fail on some machines; they are separate.
5. Commit and push to `main`. Wait for Render to deploy.
6. Reload the extension. In its side panel press Sync and check the version line.

### First-time setup
1. Extension: chrome://extensions, Developer mode, Load unpacked, choose the `extension` folder (see extension/README.md).
2. Paste a CRM API key and the ChatGPT project link in the side panel Settings. Press "Copy master prompt" and paste it into the project's instructions once.
3. Save the four Claude skills (they only say how to do the work and to read `rules/`).

### Daily work
The extension researches the next lead and saves the verdict and drafts in the CRM. A person reviews each draft, edits or discards it, approves it, sends it and logs it. InMail needs Safiul's approval. Auto-engage likes and comments only when it is switched to live.

## What the system does and does not do
- Does by itself: builds the prompts, warns when a draft breaks a rule (stock phrases, a call offer, missing "no payment and no commitment", "Shiblu" without "Ahmad"), tells old chats to take the new rules, and lets a person discard drafts in bulk. A person adds Shiblu in Bcc on every email; the CRM does not add it.
- Does not: send emails, DMs, form messages or InMail. A person sends them.
- Never: guess an email address without testing it, send a second connection request, stack a message on a thread nobody has opened, or send more than two unanswered messages per cycle.

## Rules for an AI that edits rules
- Never edit `server/data/rules-text.js` or `extension/rules-text.js`. Edit `rules/*.md` and run `npm run sync-rules`.
- Never copy rule text into a skill, a prompt string or a doc. Point to the file.
- If a new instruction conflicts with a rule here, say so and name both before changing anything. Newest dated owner instruction wins; hard rules in `rules-v8.js` need the owner's yes to change.
- Keep the text short and in Shiblu's voice rules; the prompt has a length limit in the ChatGPT project instructions.

## Troubleshooting
- The extension still writes the old message: it was not reloaded, or the CRM has not deployed. Check the sync box version.
- The test says a copy is stale: run `npm run sync-rules` and commit the generated files.
- The CRM answers differently from the file: a saved Playbook page may contain an old copy of a rule. Open the Playbook page and remove the duplicate.
- A Claude skill cannot read the rules: the repo clone failed or `main` was not pushed. It must ask for the files, never guess.

## Open decisions (Shiblu)
- Does value-first (sample video and expert pilot invite) replace the question-only first touch for every fit lead?
- Does the 30-day USA pilot in rule H19 stay, now that the invite says "no payment and no commitment"?
- What is the numeric size rule for an established company?
- May the Jay Shop video be shown to leads?
