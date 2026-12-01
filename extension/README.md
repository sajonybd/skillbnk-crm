# skillBNK Research Assistant (Chrome extension)

Takes the next lead from the CRM, asks ChatGPT inside the skillBNK project, shows you the answer to review, and saves it to the CRM in one click.
It prepares drafts. It never sends a message, email or form by itself. Since 0.17.0 there is one exception you control: the **Do it on LinkedIn** buttons (below) act on LinkedIn only when you press one for that lead.

## Install (once)
1. Chrome > `chrome://extensions` > turn on **Developer mode** > **Load unpacked** > choose this `extension` folder.
2. Click the extension icon to open the side panel > **Settings**.
3. Make an API key in the CRM (your account's API keys) and paste it. Paste the link of your ChatGPT **skillBNK project page**.
4. Press **Copy master prompt** and paste it into the project's instructions once. If the box says it is too long, save it as a .txt file and upload it to the project files, with a short instruction to follow it.
5. Sign in to ChatGPT in the same Chrome.

## Update or replace the extension
- Use **Reload** in `chrome://extensions` for an update in the same installed folder. The fixed manifest key keeps the extension ID stable, so Chrome storage survives updates and reloads.
- Before uninstalling or moving to a different unpacked folder, open Settings and press **Export settings backup**. After installing the replacement, press **Import settings backup**. Chrome deletes `storage.local` when an extension is uninstalled, so the backup is needed to restore settings.
- The backup contains the CRM token, calendar secret URL, any OpenAI or Anthropic API keys, and engagement memory used to avoid rechecking leads. Keep it private and delete it securely when no longer needed.

## Daily use
1. **Load leads** (To research, My leads, or another list).
2. Optional per lead: open the lead's website and press **Scan open website** (finds booking links, Contact Us page, emails); open the LinkedIn profile or inbox and press **Read open LinkedIn page** (it only reads text you already have open).
3. **Research this lead**, or **Research all** to go through the list one by one with a pause between leads (a human-like pace).
4. Review the preview, edit anything, press **Save to CRM**. Then use the quick links (Gmail draft, profile, post, form) to do the human step yourself.
5. Send leads that qualified (PURSUE or QUALIFY) to the CEO from the lead panel in the CRM.

## Daily sweep (one look instead of every lead)
Press **Run daily sweep**. It reads the sent-invitations page, the LinkedIn messaging list and the webmail inbox, matches them to your leads, and marks leads that changed (accepted, new message, new email) as "needs review". Then choose **Changed since last check** and press Load leads: only those leads go to ChatGPT, in their own saved chat, with just what is new.

## Automatic check per lead (Settings > "Check website, LinkedIn, webmail")
Before asking ChatGPT, the extension reads: up to 4 pages of the lead's website (booking links, Contact Us page, platform and payment links, emails), the LinkedIn profile (1st, 2nd or 3rd degree), the message thread when the lead is a 1st-degree connection, and a webmail search for the lead (who wrote last). It pauses between pages like a person. What it cannot read is reported as "not checked", never guessed. **Check only** runs just this step so you can see what it found.

## If something breaks
ChatGPT changes its page now and then. If the message box or Send button is not found, only `chatgpt.js` needs a small fix.
If LinkedIn reports that the extension cannot access page contents, open `chrome://extensions` > **skillBNK Research** > **Details** > **Site access**, allow `linkedin.com` (or all sites), then reload the extension. Auto-engage uses the browser's scripting permission to read the page; it does not proceed with likes or comments when page access is blocked.

## Do it on LinkedIn (v0.17.0, you press each button)
Open **Do it on LinkedIn** under any lead. Nothing runs by itself, every action is for that one lead, and the CRM is written to only when the LinkedIn page proves it happened.
- **Fit check**: reads the profile and company page (read-only). Shows the degree, whether an invite is already pending, whether the profile shows Michigan, the role, the company size from LinkedIn and whether the size and authority rules say likely SKIP.
- **Connect with note**: 1) **Check profile** (confirms Michigan and that no invite is pending or accepted). 2) Type one real fact and one curious question; the note is built as "Hi <first>, I'm Shiblu, a fellow Michigander and founder based in Warren. I saw <fact>. <question> Glad to connect." and checked live: 300 characters or fewer, one question, no offer or meeting words, no emoji, no dashes, no signature, and "fellow Michigander" only if the profile shows Michigan. 3) **Send invitation** asks you to confirm the exact text, sends it, then looks for it on the Sent invitations page. Only then it logs "linkedin_connect".
- **Like latest post**: likes the lead's own post from the last month, only if it is not liked yet; logs "linkedin_like" after the page shows it is liked. Old posts are never liked.
- **Follow**: follows from the profile top card; logs "linkedin_follow" after the page shows Following or the follower count rises. (LinkedIn already follows some profiles when an invite is sent.)
- Daily safety limits: 25 invites, 60 likes, 40 follows. They are a brake, not a target.
- If LinkedIn changes its page and a button stops working, nothing is logged and the panel says what it could not find. The page code is in `actions.js` (`pageActLike`, `pageActFollow`, `pageActInvite`, `pageActSentCheck`).
- The rule checker has unit tests: `node --test test/actions.test.js`.

## Auto-engage: likes and comments all day (v0.18.0)
Open **Auto-engage** in the side panel and press **Start auto-engage**. Keep the panel open on the always-on computer, signed in to LinkedIn and ChatGPT.
- **What it does**: takes fit leads from the CRM ("To engage": not SKIP, no reply waiting), opens each lead's recent activity, and looks for their own post from the last 14 days. Old posts, reposts, already liked posts, and already handled posts are filtered before the AI/API call. Remaining posts are checked for relevance (training, onboarding, skills, hiring, developing people), safety, and a comment draft.
- **Every comment must pass the rule check** (`lintComment` in `engage.js`): 30 to 45 words, 1 or 2 short sentences, at most one question, uses a real word from the post, no emoji, no dashes, no links, hashtags or @mentions, no name or signature, no offer or meeting words, never skillBNK or a product, no "great post / thanks for sharing / congrats". One automatic rewrite is tried. If there is no valid comment, neither a comment nor a like is posted. A like requires the AI to explicitly choose it and the comment to be confirmed first.
- **Never engaged**: sensitive posts (grief, illness, layoffs, legal trouble, politics, war), scanned in the post AND in the replies under it; posts ChatGPT marks competitor or promo; posts already liked or already commented on by Shiblu; any post seen before.
- **Limits** (settings in the panel): 30 likes and 10 comments a day, 10 leads a round, 20 to 40 minutes between rounds, Monday to Friday 7:00 to 18:00 Michigan time, one comment per lead per 7 days.
- **Dry run is the default.** It reads, asks ChatGPT, and shows what it WOULD like and comment, and checks that the buttons exist, but clicks nothing and writes nothing. Run a dry run first, read the proposed comments, then tick **LIVE**.
- **CRM logging**: after a like or comment the extension looks at the page; only when the page proves it, it logs `linkedin_like` or `linkedin_comment` on the lead (with the exact comment, the post link and ChatGPT's reason). Skipped posts are logged as a note with the reason. Each note carries `[post:<link>]` so the same post is never touched twice. Daily target counts update from these logs.
- **Safety**: if LinkedIn shows a warning, a limit page or a sign-in, or a comment cannot be confirmed on the page, it stops and pauses itself for 24 hours (**Clear pause** after checking by hand). The post is marked as handled BEFORE the comment is posted, so a crash can never double-post. Three errors in a row also stop it.
- Tests: `node --test test/engage.test.js`. If LinkedIn changes its page, only `pageReadPosts` and `pageEngagePost` in `engage.js` need a fix; the comment box is found by its label "Text editor for creating comment" and the Post button sits next to the emoji and photo buttons.

## 0.21.2: any error in Auto-engage now stops it where it happened and waits for you: a browser notification, a red badge and a box over the panel with the details, and three choices (Try this lead again when that is safe, Skip this lead, Stop). The Stop button and the stuck watchdog still work; waiting for you is not counted as stuck. The last 30 errors are kept in the extension storage (engageErrors). A rejected comment is included in the log row and CRM note when the post is skipped.

## 0.21.3: Auto-engage skips old, promo and sensitive posts before calling the AI/API, logs the reason and AI decision per lead, and uses comment-first behavior: no like unless a valid comment is ready, and the comment must be confirmed before a like is clicked. The 14-day post-age limit is stated accurately. Settings and engagement memory can be exported and restored across an uninstall/reinstall; the backup includes credentials and must be kept private.

## 0.21.4: lead selection paginates past already-checked CRM rows so they cannot block unchecked leads later in the list. The queue log reports how many rows were scanned and already checked today. Settings backup also keeps the daily-check memory and seen-post memory, so restoring it after reinstall avoids rechecking the same leads.

## 0.21.5: request access for LinkedIn's base domain and subdomains, and replace Chrome's raw host-permission error with exact Site access instructions. No LinkedIn action runs when page injection is blocked.

## 0.21.1: fixed extension ID (manifest key) so updating from any folder keeps the saved settings; daily like/comment counts also read from the CRM; leads with nothing to engage with are not re-checked for 5 days; quick research only for leads that have a post; memory writes are safe; Start refuses while already running.

## 0.21.0: Auto-engage and research run side by side. Auto-engage has its own status card, Stop, Restart, watchdog, window and LinkedIn tab (needs an API key; without one both would need the ChatGPT tab, so they cannot overlap).

## 0.20.1: research and drafts go back to the ChatGPT tab (chat memory) by default; only likes and comments use the API. Switch in the Auto-engage box.

## 0.20.0: research and follow-ups use the API too (web search), clear AI logs, stuck alert with Restart, tab-drag retry

## 0.19.1: Auto-engage skips posts older than 14 days and job ads or event promos, and comments must be 30 to 45 words

## 0.19.0: Auto-engage can use an AI API directly
Side panel, Auto-engage box: paste an OpenAI and/or Anthropic key (stored only in this browser, `chrome.storage.local`). With a key set, post checks and comments are decided by the API in seconds and the ChatGPT tab is not opened. If one API fails the other is tried; with no key it falls back to the ChatGPT tab. Reload the extension at chrome://extensions after updating (new host permissions: api.openai.com, api.anthropic.com).
