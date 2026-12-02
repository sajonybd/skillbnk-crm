# skillBNK rules: one source for the CRM, the extension, ChatGPT and Claude

Edit the files in this folder. Nothing else holds a second copy by hand.

| File | What it is | Where it goes |
|---|---|---|
| writing.md | First-touch writing standard (voice, expert pilot invite, sample videos, name, meetings) | CRM research prompt, extension drafting and style check |
| routes.md | How to contact a qualified lead (email, form, connection, InMail) | CRM setup prompt |
| qualification.md | Fit, established-company and core-business tests | CRM setup prompt |
| email-draft.md | Details behind writing.md (meetings, output format, checks) | Claude skills |
| qualification-details.md | Booking-link step, three-offer package, Quick Skill link, Gary-type questions | Claude skills |
| version.txt | One line shown in the extension so a stale copy is visible | CRM and extension |

## When a rule changes or is added
1. Edit the file here (and add a dated line to the decision log in the project).
2. Run `npm run sync-rules` (it rewrites server/data/rules-text.js and extension/rules-text.js).
3. Run `npm test`. test/rules-sync.test.js fails if a generated copy is stale or an old rule is still in the prompt.
4. Commit, push to main. Render deploys the CRM prompt; reload the extension in chrome://extensions.

## Claude and ChatGPT
- ChatGPT and the extension get these rules through the CRM prompt, so a deploy updates them.
- The Claude skills (skillbnk-lead-qualification, skillbnk-first-email-draft, shiblu-voice-writing, skillbnk-daily-linkedin-engagement) only say how to do the work and tell Claude to read these files from the repo first. A rule change here reaches Claude with no skill upload.
