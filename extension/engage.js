// Auto-engage: likes and comments on relevant posts of fit leads, all day, with every action logged in the CRM.
//   1. Picks fit leads from the CRM ("To engage"), inside working hours, under daily caps.
//   2. Opens the lead's recent activity on LinkedIn and filters to their own post from the last 14 days.
//   3. Skips old, promo and sensitive posts before AI; asks whether remaining posts are relevant and what to comment.
//   4. Every comment must pass the rule check below (no pitch, no emoji, no dashes, one question at most, uses a word from the post).
//   5. Posts a valid comment first; only then may it like (if the AI explicitly chose a like). The CRM is written ONLY when the page proves it.
//   Safety: dry run is the default (reads, asks, shows what it would do, changes nothing), working hours only, daily caps,
//   one comment per lead per 7 days, never the same post twice, 24-hour pause if LinkedIn warns or refuses anything.
// Needs the globals of sidepanel.js, sweep.js and actions.js (cfg, el, $, crm, log, sleep, checkStop, liveNote,
//   openBg, runIn, slugOf, humanPause, allSites, chatTab, refreshTargets, actCount, actBump, firstOf, fullOf).

// ───────── pure helpers (no browser needed, unit tested in test/engage.test.js) ─────────
const ENG = { maxLikes: 30, maxComments: 10, perRun: 10, commentCooldownDays: 7, hoursFrom: 7, hoursTo: 18, tz: 'America/Detroit', pauseHours: 24, minScore: 7, me: 'Shiblu Ahmad' };

function detroitNow(now = new Date(), tz = ENG.tz) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short', hour: 'numeric', minute: 'numeric', hour12: false }).formatToParts(now);
  const g = (t) => parts.find((x) => x.type === t)?.value;
  return { dow: g('weekday'), hour: Number(g('hour')) % 24, minute: Number(g('minute')) };
}
// Monday to Friday, 7:00 to 18:00 in Michigan (Safiul works this in the Dhaka evening and night).
function inWorkingWindow(now = new Date(), o = ENG) {
  if (o.anytime) return true; // the operator chose to run at any hour
  const t = detroitNow(now, o.tz);
  return !['Sat', 'Sun'].includes(t.dow) && t.hour >= o.hoursFrom && t.hour < o.hoursTo;
}

const SENSITIVE = /\b(passed away|passing of|rest in peace|RIP|funeral|condolences?|obituary|layoffs?|laid off|redundanc\w+|cancer|diagnos\w+|surgery|hospital|chemo\w*|divorce|suicide|lawsuit|sued|arrest\w*|shooting|ukraine|gaza|hamas|invasion|election|vote for|trump|biden|republican|democrat\w*|abortion|protest\w*|bankruptcy|closing our doors|grief|mourning|sorry for your loss|sorry to hear|so sorry|difficult moments?|heartbroken|heartbreaking|tragic|tragedy|prayers|thoughts and prayers|loss of (my|our|a|his|her)|lost (my|our|his|her) (father|mother|dad|mom|wife|husband|son|daughter|brother|sister|friend|colleague|mentor|job))\b/i;
function isSensitivePost(text) { return SENSITIVE.test(String(text || '')); }

const OFFER = /\b(demo|trial|pilot|free|pricing|price|discount|schedule|meeting|book a|calendar|offer|reach out|dm me|message me)\b/i;
const GENERIC = /great post|love this|so true|well said|thanks for sharing|thank you for sharing|great insight|couldn'?t agree more|spot on|nailed it|this is gold|congrats|congratulations|i hope this|i wanted to reach out|stood out to me|leverage|streamline|circle back/i;
const words = (s) => String(s || '').toLowerCase().match(/[a-z][a-z'-]{5,}/g) || [];

// Returns { errors: [...] }. Any error means the comment is NOT posted.
const PROMO = /\b(we('| a)re hiring|is hiring|now hiring|hiring (a|an|for)|verified job|view job|apply (now|today|here)|open (role|position)|job opening|join our team|live event|join us (for|on|at)|register (now|today|here)|reserve your (seat|spot)|save your (seat|spot)|webinar|rsvp|tickets?|early[- ]bird|link in comments?|book (a|an|your) (call|appointment|spot))\b/i;
function isPromoPost(text) { const m = PROMO.exec(String(text || '').slice(0, 1200)); return m ? m[0] : ''; }

function lintComment(comment, { post = '' } = {}) {
  const n = String(comment || '').trim(); const errors = [];
  if (!n) return { errors: ['The comment is empty'] };
  const wc = (n.match(/\S+/g) || []).length;
  if (wc < 30) errors.push(`Too short: ${wc} words (keep it to 30 to 45)`);
  if (wc > 45) errors.push(`Too long: ${wc} words (keep it to 30 to 45, 1 or 2 short sentences)`);
  if ((n.match(/[.!?](\s|$)/g) || []).length > 3) errors.push('More than 3 sentences');
  if (/\p{Extended_Pictographic}/u.test(n)) errors.push('No emojis');
  if (/[—–]/.test(n)) errors.push('No dashes like —');
  if (/#\w/.test(n) || /https?:|www\./i.test(n) || /@\w/.test(n)) errors.push('No hashtags, links or @mentions');
  if ((n.match(/\?/g) || []).length > 1) errors.push('Only one question');
  if (/skillbnk|skillbank|our platform|our product|our lms/i.test(n)) errors.push('Never mention skillBNK or a product in a comment');
  if (OFFER.test(n)) errors.push('No offer, meeting or "reach out" in a comment');
  if (GENERIC.test(n)) errors.push('Too generic ("great post", "thanks for sharing", "congrats"...)');
  if (/\b(thanks|thank you|best|regards|cheers)[, ]+shiblu\b|\bshiblu(\s+ahmad)?\W*$/i.test(n)) errors.push('No name or signature');
  if (/\b(in my experience|in my career|in my years|i('ve| have) (seen|found|learned|worked)|when i (was|ran|led|taught)|as a (trainer|coach|teacher|leader))\b/i.test(n)) errors.push('Do not claim experience Shiblu has not stated (no "in my experience", "I have seen")');
  if (/\b(a meaningful achievement|an impressive|what an honou?r|well deserved|inspiring|amazing)\b/i.test(n)) errors.push('Praise filler: say something specific instead');
  const pw = new Set(words(post)); if (pw.size && !words(n).some((w) => pw.has(w))) errors.push('Does not use a specific word from the post, so it does not show we read it');
  return { errors };
}

// The key identifies a post: its direct link without the tracking part, or the first words of its text.
const engageKey = (link, text) => (link ? String(link).split('?')[0].split('#')[0].replace(/\/$/, '') : String(text || '').replace(/\s+/g, ' ').trim().slice(0, 120));

function parseEngageJson(text) {
  const t = String(text || ''); const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(t); const raw = fence ? fence[1] : (/\{[\s\S]*\}/.exec(t) || [''])[0];
  try { const j = JSON.parse(raw); return j && typeof j === 'object' ? j : null; } catch { return null; }
}

// ---- Direct AI API (no ChatGPT tab). Keys live only in this browser (chrome.storage.local), never in the CRM or the repo. ----
const AI_DEFAULTS = { openaiModel: 'gpt-4o-mini', anthropicModel: 'claude-haiku-5-5', openaiResearchModel: 'gpt-4.1', anthropicResearchModel: 'claude-sonnet-5-5' };
const AI_SYSTEM = 'You help with LinkedIn engagement. Answer ONLY in the exact json block format the user asks for, with no other text.';
function aiProviders(c) { // which APIs to try, in order. [] means use the ChatGPT tab
  const pick = c.aiProvider || 'auto';
  if (pick === 'chatgpt') return [];
  const order = pick === 'anthropic' ? ['anthropic', 'openai'] : ['openai', 'anthropic'];
  return order.filter((x) => String(c[x + 'Key'] || '').trim());
}
const aiTrace = (m, cls = '', o = {}) => { try { if (o.job === 'engage' && typeof engNote === 'function') { engNote(m); elog(m, cls); } else { if (typeof liveNote === 'function') liveNote(m); if (typeof log === 'function') log(m, cls); } } catch { /* panel not open (tests) */ } };
const AI_RESEARCH_SYSTEM = 'You are the skillBNK research assistant. Follow the instructions in the user message exactly. Use web search for facts you can verify. Never invent facts: write "unknown" when you cannot confirm something.';
const AI_NAME = { openai: 'OpenAI', anthropic: 'Anthropic' };
async function aiCall(provider, c, prompt, fetchFn = fetch, opts = {}) {
  const key = String(c[provider + 'Key'] || '').trim();
  const web = !!opts.web;
  const model = String((web && c[provider + 'ResearchModel']) || c[provider + 'Model'] || '').trim() || (web ? AI_DEFAULTS[provider + 'ResearchModel'] : AI_DEFAULTS[provider + 'Model']);
  const system = opts.system || (web ? AI_RESEARCH_SYSTEM : AI_SYSTEM);
  const maxTokens = opts.maxTokens || (web ? 6000 : 600);
  const limitMs = web ? 240000 : 60000;
  const t0 = Date.now();
  aiTrace(`AI: ${opts.label || 'question'} → ${AI_NAME[provider]} API, model ${model}${web ? ', web search ON' : ''} (background, no ChatGPT tab)`, '', opts);
  const send = async (useWeb) => {
    const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), limitMs);
    try {
      let res;
      if (provider === 'anthropic') {
        const body = { model, max_tokens: maxTokens, system, messages: [{ role: 'user', content: prompt }] };
        if (useWeb) body.tools = [{ type: 'web_search_20250305', name: 'web_search', max_uses: 5 }];
        res = await fetchFn('https://api.anthropic.com/v1/messages', { method: 'POST', signal: ctl.signal, headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' }, body: JSON.stringify(body) });
      } else if (useWeb) {
        res = await fetchFn('https://api.openai.com/v1/responses', { method: 'POST', signal: ctl.signal, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key }, body: JSON.stringify({ model, instructions: system, input: prompt, tools: [{ type: 'web_search_preview' }], max_output_tokens: maxTokens }) });
      } else {
        res = await fetchFn('https://api.openai.com/v1/chat/completions', { method: 'POST', signal: ctl.signal, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key }, body: JSON.stringify({ model, max_tokens: maxTokens, messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }] }) });
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { const e = new Error(`${provider} API error ${res.status}: ${String(data?.error?.message || data?.error || 'no details').replace(key, '***').slice(0, 200)}`); e.status = res.status; throw e; }
      let text;
      if (provider === 'anthropic') text = (data.content || []).filter((x) => x.type === 'text' || x.text).map((x) => x.text || '').join('');
      else if (useWeb) text = data.output_text || (data.output || []).flatMap((o) => o.content || []).map((x) => x.text || '').join('');
      else text = data.choices?.[0]?.message?.content || '';
      if (!String(text).trim()) throw new Error(`${provider} returned an empty answer`);
      return text;
    } catch (e) { if (e.name === 'AbortError') throw new Error(`${provider} API took more than ${limitMs / 1000} seconds`); throw e; }
    finally { clearTimeout(timer); }
  };
  try {
    let text;
    try { text = await send(web); }
    catch (e) { // the key may not have web search switched on: answer without it rather than fail
      if (web && (e.status === 400 || e.status === 403 || e.status === 404) && /search|tool/i.test(e.message)) { aiTrace(`AI: web search is not available on this ${AI_NAME[provider]} key (${e.message.slice(0, 90)}), answering without it`, 'err', opts); text = await send(false); }
      else throw e;
    }
    aiTrace(`AI: answer from ${AI_NAME[provider]} in ${((Date.now() - t0) / 1000).toFixed(1)}s, ${text.length} characters`, '', opts);
    return text;
  } catch (e) { throw new Error(String(e.message || e).replace(key, '***')); }
}
async function aiAsk(c, prompt, fetchFn = fetch, opts = {}) { // tries each configured provider in turn; throws the last error
  if (fetchFn && typeof fetchFn === 'object') { opts = fetchFn; fetchFn = fetch; }
  let last = null; const list = aiProviders(c);
  for (const p of list) { try { return await aiCall(p, c, prompt, fetchFn, opts); } catch (e) { last = e; aiTrace(`AI: ${e.message}${list.length > 1 && p === list[0] ? ', trying the other API' : ''}`, 'err', opts); } }
  throw last || new Error('No AI key is set');
}
// One door for every AI question in the panel: the API when a key is set, otherwise the ChatGPT tab.
async function aiMode(scope = 'research') { // likes and comments use the API when a key is set; research and drafts stay on the ChatGPT tab (it keeps each lead's chat memory) unless you switch them
  const c = await engCfg(); const list = aiProviders(c); return { c, on: list.length > 0 && (scope === 'engage' || c.aiResearch === 'api'), names: list.map((x) => AI_NAME[x]).join(' then ') };
}
async function askModel(tabId, prompt, opts = {}) {
  const m = await aiMode();
  if (m.on) { const full = opts.rules && typeof getSetup === 'function' ? (await getSetup()).text + '\n\n' + prompt : prompt; return { ok: true, text: await aiAsk(m.c, full, fetch, opts), url: '' }; }
  aiTrace(`AI: ${opts.label || 'question'} → ChatGPT tab (slow, needs the tab visible)`);
  return chrome.tabs.sendMessage(tabId, { type: 'ask', prompt });
}
async function chatTabIf(url) { const m = await aiMode(); return m.on ? null : chatTab(url); }

// ---- Auto-engage has its own status card, its own Stop and its own tab, so it can run next to research. ----
const engUI = { steps: [], idx: -1, hist: [], stop: false, touch: Date.now(), last: '' };
const engRunning = () => engUI.steps.length > 0 && engUI.idx < engUI.steps.length;
let engChatMode = false; const engUsesChatTab = () => engRunning() && engChatMode;
const elog = (m, cls = '') => log('[Auto-engage] ' + m, cls);
function engCard() {
  let c = document.getElementById('live-eng'); if (c) return c;
  c = el('div', { id: 'live-eng', class: 'card', style: 'display:none;border-color:#059669' },
    el('div', { class: 'row', style: 'justify-content:space-between;margin:0' }, el('b', { id: 'eng-title' }), el('button', { id: 'eng-stop', onclick: () => { engUI.stop = true; engNote('Stop pressed: finishing the current step, then stopping'); } }, 'Stop Auto-engage')),
    el('div', { id: 'eng-steps' }), el('div', { id: 'eng-now', class: 'muted', style: 'margin-top:4px' }),
    el('details', {}, el('summary', { class: 'muted' }, 'What Auto-engage did (history)'), el('div', { id: 'eng-hist', style: 'max-height:180px;overflow:auto;font-size:12px' })));
  (document.getElementById('live') || document.body).after(c); return c;
}
function engRender() { const b = document.getElementById('eng-steps'); if (!b) return; b.replaceChildren(...engUI.steps.map((t, i) => el('div', { style: i < engUI.idx ? 'color:#15803d' : i === engUI.idx ? 'font-weight:600;color:#047857' : 'color:#6b7280' }, (i < engUI.idx ? '✓ ' : i === engUI.idx ? '▶ ' : '○ ') + t))); }
function engNote(t) { engUI.touch = Date.now(); engUI.last = t; const n = document.getElementById('eng-now'); if (n) n.textContent = t; if (engUI.hist[0]?.t !== t) { engUI.hist.unshift({ t, at: new Date().toTimeString().slice(0, 8) }); engUI.hist.length = Math.min(engUI.hist.length, 60); } const h = document.getElementById('eng-hist'); if (h) h.replaceChildren(...engUI.hist.map((x) => el('div', {}, `${x.at} ${x.t}`))); }
function engPlan(title, steps) { engUI.stop = false; engUI.steps = steps; engUI.idx = 0; engUI.hist = []; engCard().style.display = ''; document.getElementById('eng-title').textContent = title; document.getElementById('eng-stop').style.display = ''; engRender(); engNote('Started: ' + title); }
function engEnd(text) { engUI.idx = engUI.steps.length; engRender(); const b = document.getElementById('eng-stop'); if (b) b.style.display = 'none'; engNote(text || 'Done'); }
function engCheck(g) { if (engUI.stop || (g !== undefined && g !== engGen)) throw new Error('Stopped by you'); }
async function engHuman(a, b, g) { const ms = a + Math.random() * (b - a); engNote(`Waiting ${Math.round(ms / 1000)}s, like a person would`); await sleep(ms); engCheck(g); }

// Nothing may wait forever: every step has a time limit, and a new run can replace a stuck one.
let engGen = 0; let engIdleUntil = 0;
const withTimeout = (p, ms, what) => { let t; return Promise.race([p, new Promise((_, rej) => { t = setTimeout(() => rej(new Error(`${what} did not answer in ${Math.round(ms / 1000)}s`)), ms); })]).finally(() => clearTimeout(t)); };
const engAlive = (g) => { if (g !== engGen) throw new Error('Stopped by you'); };
async function leadBrief(L, c) { // research on the lead before engaging: the CRM notes, or one quick web lookup by the API (kept 30 days)
  const base = String(L.research_summary || L.assessment || '').trim();
  if (base.length >= 120) return base.slice(0, 700);
  if (!aiProviders(c).length) return base;
  const store = (await chrome.storage.local.get('engageBrief')).engageBrief || {}; const hit = store[L.id];
  if (hit && Date.now() - hit.at < 30 * 864e5) return hit.text;
  const who = `${L.first_name || ''} ${L.last_name || ''}`.trim();
  try {
    const text = String(await aiAsk(c, `Who is ${who}${L.title ? ', ' + L.title : ''}${L.company ? ' at ' + L.company : ''}${L.linkedin ? ' (' + L.linkedin + ')' : ''}? In 60 words or fewer: what they do, and whether they train or develop people. Facts you can verify only, otherwise write "unknown".`, fetch, { web: true, maxTokens: 700, label: `quick research on ${who}`, job: 'engage' })).replace(/\s+/g, ' ').trim().slice(0, 700);
    store[L.id] = { at: Date.now(), text }; await chrome.storage.local.set({ engageBrief: store }); return text;
  } catch (e) { aiTrace(`Quick research on ${who} failed (${e.message}), using the CRM notes only`, 'err', { job: 'engage' }); return base; }
}

function buildEngagePrompt(lead, ctx, post, ref = '') {
  const who = `${lead.first_name || ''} ${lead.last_name || ''}`.trim();
  return `POST CHECK for LinkedIn engagement. Do not browse. Judge only the post below and answer in the format at the end.
Lead: ${who}${lead.title ? ', ' + lead.title : ''}${lead.company ? ' at ' + lead.company : ''}. ${ctx || ''}
Their post:
"""
${String(post.text || '').slice(0, 1400)}
"""
RELEVANT means the post is about training, onboarding, skills, learning, certification, compliance, hiring or developing people, or shows how this person runs, trains or grows a team or training business. NOT relevant: holiday greetings, politics, personal news, jokes, a pure ad for their product with no training angle.
risk: "sensitive" for grief, illness, layoffs, legal trouble, politics or war; "competitor" if the post promotes a learning platform or LMS that competes with skillBNK; "promo" if it is mainly an advertisement; otherwise "none".
Comment (Shiblu's public voice, 30 to 45 words, 1 or 2 short sentences). Shiblu is a busy, warm, plain-spoken founder who writes the way he talks: simple everyday words, contractions, short sentences, curious and respectful, never salesy, never a lecture. Say something specific from the post that proves it was read, add one practical thought from real training experience, and end with at most ONE easy question about how THEY do it (the hardest part, what works for them, how new people get up to speed). A real comment he posted: "Fair question. I'd start from one written standard broken into observable tasks, then have each team show it on real work and score it the same way. The different conditions part is the piece I'd most like to learn from you." Write like that, not like marketing. Do not claim any personal experience or story (never "in my experience", "I have seen"): ask or observe instead. No praise filler ("meaningful achievement", "impressive"). If the post is only an award, thanks or celebration with no training or skills content, answer relevant false and leave the comment empty. No emojis, no dashes, no hashtags, no links, no name or signature, never mention skillBNK or any product, no offer, never "great post", "love this", "thanks for sharing" or "congrats". If the post is not relevant or risky, leave the comment empty.
Answer with ONE json code block and nothing else: {${ref ? `"ref": "${ref}", ` : ''}"relevant": true or false, "score": 0 to 10, "topic": "...", "risk": "none|sensitive|competitor|promo", "like": true or false, "comment": "..." or "", "reason": "one short sentence"}`;
}

// Turns ChatGPT's answer into what to do. Nothing is allowed unless every check passes.
function decideEngage(j, post, st = {}) {
  const out = { like: false, comment: '', skip: '', dropped: '' };
  if (!j) { out.skip = 'The AI gave no usable answer'; return out; }
  if (isSensitivePost(post.full || post.text)) { out.skip = 'The post touches a sensitive topic'; return out; }
  if (j.risk && j.risk !== 'none') { out.skip = `The AI marked the post as ${j.risk}`; return out; }
  if (!j.relevant || Number(j.score) < (st.minScore ?? ENG.minScore)) { out.skip = `Not relevant enough (score ${j.score ?? '?'}): ${j.reason || j.topic || ''}`.trim(); return out; }
  // Do not infer a like from an omitted AI field. This tool is configured to
  // comment-first: a like is eligible only when the comment itself passes rules.
  const c = String(j.comment || '').trim();
  if (c) {
    const { errors } = lintComment(c, { post: post.text });
    if (st.commentOk === false) out.dropped = st.commentWhy || 'No comment today';
    else if (errors.length) out.dropped = 'Comment not posted: ' + errors.join('; ');
    else out.comment = c;
  }
  if (!out.comment) {
    if (!out.dropped) out.dropped = j.like === true ? 'The AI chose a like but supplied no comment; both actions were skipped' : 'The AI supplied no comment; nothing was done';
    out.like = false;
  } else out.like = j.like === true;
  return out;
}

function cooledDown(activities, days = ENG.commentCooldownDays, now = Date.now()) {
  const last = (activities || []).find((a) => a.type === 'linkedin_comment');
  return !last || now - new Date(last.created_at).getTime() > days * 86400000;
}

// ───────── functions that run inside the LinkedIn page (must stay self-contained) ─────────
async function pageReadPosts(first, me) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  if (/\/(login|uas\/login|checkpoint|authwall)/i.test(location.href)) return { signin: true };
  const trouble = /unusual activity|temporarily restricted|restricted your account|security verification|not a robot|reached the (weekly )?limit/i.test((document.body.innerText || '').slice(0, 8000));
  if (trouble) return { trouble: true };
  const find = () => [...document.querySelectorAll('button')].filter((b) => /^Reaction button state/i.test(b.getAttribute('aria-label') || '') || /^React Like$/i.test(b.getAttribute('aria-label') || ''));
  for (let i = 0; i < 12 && !find().length; i++) await sleep(700);
  window.scrollBy(0, 900); await sleep(1200);
  const isLiked = (b) => { const a = b.getAttribute('aria-label') || ''; return (/^Reaction button state/i.test(a) && !/no reaction/i.test(a)) || b.getAttribute('aria-pressed') === 'true' || /^Unlike/i.test(a); };
  const recent = (h) => { h = h.replace(/\s+/g, ' ').slice(0, 300); return /\b\d+\s?(m|h|d)\s?•/.test(h) || /\b[12]\s?w\s?•/.test(h); }; // 14 days at most
  const seen = new Set(); const posts = [];
  for (const b of find()) {
    let a = b; for (let i = 0; i < 14 && a.parentElement; i++) { a = a.parentElement; if ((a.innerText || '').length > 350) break; }
    const t = (a.innerText || '').replace(/\s+/g, ' '); const head = t.slice(0, 220).toLowerCase();
    const link = (a.querySelector('a[href*="/feed/update/"]') || {}).href || '';
    const urn = (a.closest('[data-urn]') || a.querySelector('[data-urn]') || {}).getAttribute?.('data-urn') || '';
    const key = link ? link.split('?')[0].split('#')[0].replace(/\/$/, '') : t.slice(0, 120);
    if (seen.has(key)) continue; seen.add(key);
    const own = !!first && head.includes(first.toLowerCase()) && !/(reposted this|commented on this|likes this|loves this|celebrates this|supports this|finds this)/i.test(head);
    posts.push({ key, sig: t.slice(0, 120), link: link.split('?')[0], urn, text: t.slice(0, 1600), full: t.slice(0, 6000), own, recent: recent(t), liked: isLiked(b), mine: !!me && t.slice(220).includes(me) });
    if (posts.length >= 10) break;
  }
  const bySig = new Map(); // LinkedIn can show one post in two wrappers: keep one entry per post, the one with the direct link
  for (const p of posts) { const c = bySig.get(p.sig); if (!c || (!c.link && p.link)) bySig.set(p.sig, p); }
  return { ok: true, posts: [...bySig.values()].slice(0, 6) };
}

async function pageEngagePost(spec) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  if (/\/(login|uas\/login|checkpoint|authwall)/i.test(location.href)) return { signin: true };
  const trouble = () => /unusual activity|temporarily restricted|restricted your account|security verification|not a robot|reached the (weekly )?limit/i.test((document.body.innerText || '').slice(0, 8000));
  if (trouble()) return { trouble: true };
  const find = () => [...document.querySelectorAll('button')].filter((b) => /^Reaction button state/i.test(b.getAttribute('aria-label') || '') || /^React Like$/i.test(b.getAttribute('aria-label') || ''));
  const isLiked = (b) => { const a = b.getAttribute('aria-label') || ''; return (/^Reaction button state/i.test(a) && !/no reaction/i.test(a)) || b.getAttribute('aria-pressed') === 'true' || /^Unlike/i.test(a); };
  for (let i = 0; i < 12 && !find().length; i++) await sleep(700);
  let box = null, likeBtn = null;
  for (const b of find()) {
    let a = b; for (let i = 0; i < 14 && a.parentElement; i++) { a = a.parentElement; if ((a.innerText || '').length > 350) break; }
    const t = (a.innerText || '').replace(/\s+/g, ' '); const link = (a.querySelector('a[href*="/feed/update/"]') || {}).href || '';
    const key = link ? link.split('?')[0].split('#')[0].replace(/\/$/, '') : t.slice(0, 120);
    if (key === spec.key) { box = a; likeBtn = b; break; }
  }
  if (!box) return { ok: false, why: 'The post is no longer on the page' };
  if (spec.verify) { // read-only check after a slow answer: did the like and the comment go through? (the post was NOT liked when the AI looked at it)
    const probe = String(spec.comment || '').replace(/\s+/g, ' ').slice(0, 40);
    const unsent = [...document.querySelectorAll('[role="textbox"][contenteditable="true"]')].some((x) => probe && (x.innerText || '').replace(/\s+/g, ' ').includes(probe));
    const shown = !!probe && !unsent && (document.body.innerText || '').replace(/\s+/g, ' ').includes(probe);
    return { ok: true, verifyOnly: true, liked: !!spec.like && isLiked(likeBtn), commented: shown };
  }
  const res = { ok: true, liked: false, alreadyLiked: isLiked(likeBtn), commented: false };
  box.scrollIntoView({ block: 'center' }); await sleep(800);
  if (spec.comment) {
    const opener = [...box.querySelectorAll('button')].find((x) => /^Comment$/i.test((x.innerText || '').trim()) || /^Comment$/i.test(x.getAttribute('aria-label') || ''));
    if (!opener) { res.why = 'No Comment button found on the post'; res.commentFailed = true; return res; }
    if (spec.dry) { res.wouldComment = true; res.wouldLike = !!(spec.like && !res.alreadyLiked); return res; }
    await sleep(1500 + Math.random() * 2500); opener.click();
    const top0 = opener.getBoundingClientRect().top; let ed = null; // the editor loads slowly (up to about 15 seconds) and sits under the action bar
    for (let i = 0; i < 40 && !ed; i++) {
      await sleep(500);
      const eds = [...document.querySelectorAll('[role="textbox"][contenteditable="true"]')].filter((x) => /comment/i.test(x.getAttribute('aria-label') || '') || box.contains(x));
      ed = eds.filter((x) => box.contains(x) || x.getBoundingClientRect().top >= top0 - 5).sort((p, q) => p.getBoundingClientRect().top - q.getBoundingClientRect().top)[0] || null;
    }
    if (!ed) { res.why = 'The comment box did not open'; res.commentFailed = true; return res; }
    await sleep(800); ed.focus(); document.execCommand('insertText', false, spec.comment); await sleep(1000);
    const typed = (ed.innerText || '').replace(/\s+/g, ' ').trim();
    if (!typed.includes(spec.comment.replace(/\s+/g, ' ').slice(0, 30))) { ed.focus(); document.execCommand('selectAll', false); document.execCommand('delete', false); res.why = 'The comment did not stay in the box'; res.commentFailed = true; return res; }
    let submit = null; for (let a = ed, i = 0; i < 9 && a.parentElement && !submit; i++) { a = a.parentElement; if (a.querySelector('button[aria-label^="Reaction button state"], button[aria-label="React Like"]')) break; submit = [...a.querySelectorAll('button')].find((x) => /^(Post|Comment|Reply)$/i.test((x.innerText || '').trim()) && !x.disabled && x !== opener) || null; } // the Post button sits next to the emoji and photo buttons
    if (!submit) { ed.focus(); document.execCommand('selectAll', false); document.execCommand('delete', false); res.why = 'The Post button is not enabled'; res.commentFailed = true; return res; }
    await sleep(1200 + Math.random() * 1800); submit.click(); await sleep(4000);
    const probe = spec.comment.replace(/\s+/g, ' ').slice(0, 40);
    const shown = (document.body.innerText || '').replace(/\s+/g, ' ').includes(probe) && !(ed.innerText || '').replace(/\s+/g, ' ').includes(probe);
    res.commented = shown; res.commentUnverified = !shown;
    // Don't leave a like behind when LinkedIn failed to confirm the comment.
    if (!shown) return res;
    if (trouble()) res.trouble = true;
    if (res.trouble) return res;
  }
  if (spec.like && !res.alreadyLiked) {
    if (spec.dry) res.wouldLike = true;
    else { likeBtn.click(); await sleep(1800); res.liked = isLiked(likeBtn); if (!res.liked) { res.ok = false; res.why = 'LinkedIn did not confirm the like'; return res; } }
  }
  if (spec.dry && spec.comment) res.wouldComment = true;
  return res;
}

// ───────── panel side ─────────
async function engCfg() { const s = (await chrome.storage.local.get('engageCfg')).engageCfg || {}; return { ...ENG, live: false, anytime: true, aiProvider: 'auto', ...s }; }
async function engSave(patch) { const cur = (await chrome.storage.local.get('engageCfg')).engageCfg || {}; await chrome.storage.local.set({ engageCfg: { ...cur, ...patch } }); }
async function engSeen() { const s = (await chrome.storage.local.get('engageSeen')).engageSeen || {}; const cut = Date.now() - 30 * 86400000; for (const k of Object.keys(s)) if (s[k] < cut) delete s[k]; return s; }
async function engMark(key) { const s = await engSeen(); s[key] = Date.now(); await chrome.storage.local.set({ engageSeen: s }); }
async function engPausedUntil() { return (await chrome.storage.local.get('engagePause')).engagePause || 0; }
async function engPause(why) { const until = Date.now() + ENG.pauseHours * 3600000; await chrome.storage.local.set({ engagePause: until }); elog(`Auto-engage paused for ${ENG.pauseHours} hours: ${why}. Check LinkedIn by hand before turning it on again.`, 'err'); }
async function engToday() { const d = $('engage-today'); if (d) d.textContent = `Today: ${await actCount('linkedin_like')} likes, ${await actCount('linkedin_comment')} comments.`; }
const engRow = (lead, text, cls = '') => { const d = $('engage-out'); if (d) d.prepend(el('div', { class: 'card ' + cls }, el('b', {}, fullOf(lead)), ' ', text)); };

// Explain a missing comment in the row or CRM note so the rejection rule is visible.
function engNoCommentWhy(d, j) {
  if (d?.comment) return '';
  const rejected = j?.comment ? ` Rejected text: "${String(j.comment).replace(/\s+/g, ' ').slice(0, 160)}"` : '';
  if (d?.dropped) return d.dropped + '.' + rejected;
  return (j?.comment ? 'No comment was posted.' : 'The AI wrote no comment.') + rejected;
}

// The text shown in the error popup and kept for debugging (also saved in chrome.storage 'engageErrors', last 30).
function engErrDetail({ lead, step, message, detail = {}, at = new Date() }) {
  const who = lead ? `${lead.first_name || ''} ${lead.last_name || ''} (CRM id ${lead.id})`.trim() : 'no lead';
  const lines = [`Time: ${at.toISOString()}`, `Lead: ${who}`, `Step: ${step || 'unknown'}`, `Error: ${message || 'unknown'}`];
  for (const [k, v] of Object.entries(detail)) if (v !== undefined && v !== null && v !== '') lines.push(`${k}: ${String(v).replace(/\s+/g, ' ').slice(0, 400)}`);
  return lines.join('\n');
}

// Any error: stop where it happened, show a popup (browser notification, red badge and a box over the panel) and WAIT for the person.
// Choices: Try this lead again (only when that is safe), Skip this lead, Stop Auto-engage. Nothing waits for a timer; the Stop button still works.
async function engHold(lead, step, message, detail, gen, { canRetry = true } = {}) {
  const text = engErrDetail({ lead, step, message, detail });
  try { const cur = (await chrome.storage.local.get('engageErrors')).engageErrors || []; cur.unshift({ at: Date.now(), lead: lead?.id || null, step, message: String(message || '').slice(0, 300), text }); await chrome.storage.local.set({ engageErrors: cur.slice(0, 30) }); } catch { /* storage full: the popup still shows it */ }
  try { chrome.notifications.create({ type: 'basic', iconUrl: 'icon.png', title: 'skillBNK: Auto-engage is waiting for you', message: String(message || 'An error happened').slice(0, 250), priority: 2, requireInteraction: true }); } catch { /* notifications not allowed */ }
  try { chrome.action.setBadgeBackgroundColor({ color: '#dc2626' }); chrome.action.setBadgeText({ text: '!' }); } catch { /* no badge */ }
  elog(`WAITING FOR YOU: ${message} (${step})`, 'err');
  let choice = '';
  const pick = (v) => () => { choice = v; };
  const ov = el('div', { id: 'eng-hold', style: 'position:fixed;inset:0;z-index:99999;background:rgba(15,23,42,.72);display:flex;align-items:center;justify-content:center;padding:10px' },
    el('div', { style: 'background:#fff;border:3px solid #dc2626;border-radius:10px;max-width:520px;width:100%;max-height:92vh;overflow:auto;padding:12px' },
      el('div', { style: 'color:#991b1b;font-weight:700;font-size:15px' }, 'Auto-engage stopped and is waiting for you'),
      el('div', { style: 'margin:6px 0;font-weight:600' }, String(message || 'An error happened')),
      el('div', { class: 'muted' }, `${lead ? fullOf(lead) + ' · ' : ''}${step}`),
      el('textarea', { readonly: 'readonly', rows: 9, style: 'width:100%;margin-top:6px;font:11px/1.35 ui-monospace,monospace' }, text),
      el('div', { class: 'row', style: 'margin-top:8px' },
        canRetry ? el('button', { class: 'primary', onclick: pick('retry') }, 'Try this lead again') : null,
        el('button', { onclick: pick('skip') }, 'Skip this lead and go on'),
        el('button', { onclick: pick('stop') }, 'Stop Auto-engage'),
        el('button', { onclick: async (ev) => { try { await navigator.clipboard.writeText(text); ev.target.textContent = 'Copied'; } catch { ev.target.textContent = 'Select the text and copy by hand'; } } }, 'Copy details')),
      el('div', { class: 'muted', style: 'margin-top:6px' }, 'Fix what the message says (sign in, open the comment box by hand, close a pop-up on LinkedIn), then choose. Copy the details and send them to Claude to fix the extension.')));
  document.body.append(ov);
  const prevIdle = engIdleUntil; engIdleUntil = Number.MAX_SAFE_INTEGER; // waiting for a person is not "stuck"
  try {
    while (!choice) { engCheck(gen); engUI.touch = Date.now(); engNote(`Waiting for you: ${String(message || '').slice(0, 120)}`); await sleep(1000); }
  } finally { engIdleUntil = prevIdle; ov.remove(); try { chrome.action.setBadgeText({ text: '' }); } catch { /* none */ } }
  elog(`you chose: ${choice === 'retry' ? 'try this lead again' : choice === 'skip' ? 'skip this lead' : 'stop'}`, '');
  return choice;
}
async function engUnmark(keys) { const s = await engSeen(); for (const k of keys) delete s[k]; await chrome.storage.local.set({ engageSeen: s }); }

async function engIdle(ms, why, g) { const end = Date.now() + ms; engIdleUntil = end + 60000; try { while (Date.now() < end) { engCheck(g); engNote(`${why} (${Math.ceil((end - Date.now()) / 60000)} min left)`); await sleep(5000); } } finally { engIdleUntil = 0; } }

// What was checked is remembered in small separate writes (never a whole stale copy), plus a pause for leads with nothing to engage with.
async function engMemo(id, val) { const cur = (await chrome.storage.local.get('engageLeads')).engageLeads || {}; cur[id] = val; await chrome.storage.local.set({ engageLeads: cur }); }
async function engSnooze(id, days) { const cur = (await chrome.storage.local.get('engageSnooze')).engageSnooze || {}; const now = Date.now(); for (const k of Object.keys(cur)) if (cur[k] < now) delete cur[k]; cur[id] = now + days * 864e5; await chrome.storage.local.set({ engageSnooze: cur }); }

async function engageBatch(c, gen) {
  const doneToday = ((await chrome.storage.local.get('engageLeads')).engageLeads || {}); const snoozed = ((await chrome.storage.local.get('engageSnooze')).engageSnooze || {}); const today = new Date().toLocaleDateString('en-CA');
  const pending = (l) => slugOf(l.linkedin) && l.fit?.suggest !== 'skip' && !['NI'].includes(l.outreach_status) && l.quality !== 'Not a Fit' && doneToday[l.id] !== today && !(snoozed[l.id] > Date.now()) && !(!c.live && doneToday[l.id] === today + ':dry'); // checked today = skip until tomorrow; a dry-run check does not stop the LIVE run
  // Every fit lead, in this order: new leads, invite pending, accepted, messaged (no reply), replied, meeting booked, parked, not yet researched. Only 'not interested' and 'not a fit' are left out.
  let rows = [], fetched = 0, checkedToday = 0; const have = new Set();
  for (const grp of ['engage', 'invited', 'message', 'followup', 'replied', 'meeting', 'nurture', 'research']) {
    for (let page = 1; ; page++) {
      const result = await crm('GET', `/api/leads?owner=${encodeURIComponent(cfg.owner || 'me')}&work=${grp}&limit=200&page=${page}`); const source = result.rows || []; fetched += source.length;
      if (!source.length) break;
      for (const l of source) {
        if (doneToday[l.id] === today || (!c.live && doneToday[l.id] === today + ':dry')) checkedToday++;
        if (pending(l) && !have.has(l.id)) { have.add(l.id); rows.push(l); }
      }
      if (rows.length >= c.perRun || source.length < 200) break;
    }
    if (rows.length >= c.perRun) break;
  }
  elog(`Queue: found ${rows.length} unchecked leads from ${fetched} CRM rows; ${checkedToday} rows were already checked today.`, '');
  if (!rows.length) { elog('no unchecked fit leads left to look at today', 'ok'); return { handled: 0, looked: 0 }; }
  const seen = await engSeen(); const useApi = aiProviders(c).length > 0; aiTrace(useApi ? `AI mode: ${aiProviders(c).map((x) => AI_NAME[x]).join(' then ')} API in the background. The ChatGPT tab is NOT used.` : 'AI mode: ChatGPT tab (slow). Enter an API key in this box to make it fast.'); let chatId = useApi ? null : await chatTab(cfg.project); let handled = 0, looked = 0, stalls = 0;
  const batch = rows.slice(0, c.perRun);
  for (let li = 0; li < batch.length; li++) {
    const lead = batch[li]; const marked = []; // posts marked as handled for this lead (un-marked again if the person chooses "Try this lead again")
    engCheck(gen);
    if (!inWorkingWindow(new Date(), c)) { elog('working hours ended, stopping this round'); break; }
    if ((await actCount('linkedin_like')) >= c.maxLikes && (await actCount('linkedin_comment')) >= c.maxComments) { elog('both daily limits reached', 'ok'); break; }
    let step = 'Reading the CRM record'; let act = null; // act = what is being done on the page right now (used to check the post after a slow answer)
    try {
      const detail = await crm('GET', `/api/leads/${lead.id}`); const L = detail.lead || lead; const acts = detail.activities || [];
      const engagedToday = acts.filter((a) => /^linkedin_(like|comment)$/.test(a.type) && /automatically/i.test(a.note || '') && new Date(a.created_at).toLocaleDateString('en-CA') === today);
      if (engagedToday.length) { await engMemo(lead.id, c.live ? today : today + ':dry'); engRow(lead, `already engaged today (the CRM shows ${engagedToday.length} automatic like or comment), skipped until tomorrow`, 'muted'); continue; }
      step = 'Opening their LinkedIn activity page';
      const tabId = await withTimeout(openBg(`https://www.linkedin.com/in/${slugOf(lead.linkedin)}/recent-activity/all/`, { key: 'eng-linkedin', note: engNote, check: () => engCheck(gen) }), 90000, 'Opening LinkedIn');
      const r = await withTimeout(runIn(tabId, pageReadPosts, [firstOf(lead), c.me]), 90000, 'Reading their posts');
      if (!r || r.signin) throw Object.assign(new Error('LinkedIn asks you to sign in'), { fatal: true });
      if (r.trouble) throw Object.assign(new Error('LinkedIn is showing a warning or limit page'), { fatal: true, pause: true });
      looked++; await engMemo(lead.id, c.live ? today : today + ':dry');
      const post = (r.posts || []).find((p) => p.own && p.recent && !p.liked && !p.mine && !seen[p.key] && !seen[p.sig] && !acts.some((a) => String(a.note || '').includes(p.key)));
      if (!post) {
        const ps = r.posts || []; const own = ps.filter((p) => p.own); const fresh = own.filter((p) => p.recent);
        const why = !ps.length ? 'LinkedIn showed no posts on their activity page' : !own.length ? `only reposts or other people's posts (${ps.length} seen), none written by them` : !fresh.length ? `no own post was recognized as recent (the age limit is 14 days; ${own.length} own post${own.length === 1 ? '' : 's'} seen). Skipped before AI/API` : fresh.every((p) => p.liked || p.mine) ? `their ${fresh.length} recent post${fresh.length === 1 ? ' is' : 's are'} already liked from this account` : 'their recent posts were already handled before (30-day memory)';
        const snz = /already liked|handled before/.test(why) ? 1 : 5; await engSnooze(lead.id, snz);
        const msg = `no post to engage with: ${why}. Nothing was done and nothing was logged in the CRM. Not checked again for ${snz} day${snz > 1 ? 's' : ''}`;
        engRow(lead, msg, 'muted'); elog(`${firstOf(lead)}: ${msg}`, ''); continue;
      }
      const promo = isPromoPost(post.text);
      if (promo) { const why = `skipped before AI/API: job ad or event promo ("${promo}")`; engRow(lead, `${why}. Nothing was done`, 'muted'); elog(`${firstOf(lead)}: ${why}`, ''); if (c.live) await crm('POST', `/api/leads/${lead.id}/activities`, { type: 'note', note: `Auto-engage skipped their latest post before AI/API (job ad or event promo: ${promo}). [post:${post.key}]` }); continue; }
      if (isSensitivePost(post.full || post.text)) { const why = 'skipped before AI/API: the post matches a sensitive-topic rule'; engRow(lead, `${why}. Nothing was done`, 'muted'); elog(`${firstOf(lead)}: ${why}`, ''); if (c.live) await crm('POST', `/api/leads/${lead.id}/activities`, { type: 'note', note: `Auto-engage skipped their latest post before AI/API (sensitive-topic rule). [post:${post.key}]` }); continue; }
      const brief = await leadBrief(L, c); const ctx = `CRM: ${L.stage || ''}${L.fit?.suggest ? ', fit ' + L.fit.suggest : ''}. Research on this lead: ${brief || 'none yet'}`; // research only for a lead that has a post worth engaging with
      const commentOk = cooledDown(acts, c.commentCooldownDays) && (await actCount('linkedin_comment')) < c.maxComments;
      const likeOk = (await actCount('linkedin_like')) < c.maxLikes;
      const mkRef = () => Math.random().toString(36).slice(2, 8);
      const ask = async (prompt, ref) => { if (useApi) return parseEngageJson(await aiAsk(c, prompt, fetch, { label: `post check for ${firstOf(lead)}`, job: 'engage' })); let a; try { a = await chrome.tabs.sendMessage(chatId, { type: 'ask', prompt, timeoutMs: 150000, ref }); } catch (e) { if (!/Receiving end|No tab|closed/i.test(String(e.message || e))) throw e; log('The ChatGPT tab was closed, opening it again'); chatId = await chatTab(cfg.project); a = await chrome.tabs.sendMessage(chatId, { type: 'ask', prompt, timeoutMs: 150000, ref }); } if (!a?.ok) throw new Error(a?.error || 'No answer from ChatGPT'); return parseEngageJson(a.text); };
      step = 'Asking the AI about their post';
      const ref1 = mkRef(); let j = await ask(buildEngagePrompt(L, ctx, post, ref1), ref1);
      let d = decideEngage(j, post, { commentOk, commentWhy: cooledDown(acts, c.commentCooldownDays) ? 'Daily comment limit reached' : `Already commented in the last ${c.commentCooldownDays} days`, minScore: c.minScore });
      if (d.dropped && j?.comment && commentOk && /^Comment not posted/.test(d.dropped)) { // one retry with the exact problems
        const ref2 = mkRef(); const j2 = await ask(`Rewrite ONLY the comment so it passes these checks: ${d.dropped.replace(/^Comment not posted: /, '')}. Keep it 30 to 45 words and specific to the post. Same json block as before, and keep "ref": "${ref2}".`, ref2);
        if (j2) { j = { ...j, ...j2 }; d = decideEngage(j, post, { commentOk, minScore: c.minScore }); }
      }
      if (!likeOk) d.like = false;
      const aiSummary = `AI decision for ${firstOf(lead)}: relevant=${!!j?.relevant}, score=${j?.score ?? '?'}, risk=${j?.risk || 'not returned'}, like=${!!d.like}, comment=${d.comment ? 'valid draft' : 'none'}${d.dropped ? `; comment reason: ${d.dropped}` : ''}`;
      elog(aiSummary, d.comment ? 'ok' : '');
      const snippet = post.text.replace(/\s+/g, ' ').slice(0, 140);
      if (d.skip || (!d.like && !d.comment)) {
        const why = d.skip || d.dropped || 'Nothing to do';
        engRow(lead, `skipped: ${why} · post: ${snippet}`, 'muted'); elog(`${firstOf(lead)}: skipped: ${why}`, '');
        if (c.live) await crm('POST', `/api/leads/${lead.id}/activities`, { type: 'note', note: `Auto-engage reviewed their latest post and skipped it: ${why}. [post:${post.key}]` });
        continue;
      }
      if (!c.live) {
        const chk = await runIn(tabId, pageEngagePost, [{ key: post.key, like: d.like, comment: d.comment, dry: true }]); // finds the buttons, clicks nothing
        const ctl = chk?.ok === false || chk?.commentFailed ? ` · CONTROLS NOT FOUND: ${chk.why || 'unknown'}` : ' · controls found on the page';
        engRow(lead, `DRY RUN would ${d.like ? 'like' : ''}${d.like && d.comment ? ' and ' : ''}${d.comment ? 'comment: "' + d.comment + '"' : ''}${d.dropped ? ' (' + d.dropped + ')' : ''} · post: ${snippet}${ctl}`); handled++; continue;
      }
      if (d.comment) { await engMark(post.key); await engMark(post.sig); marked.push(post.key, post.sig); } // marked BEFORE posting so a crash can never double-post
      await engHuman(5000, 15000, gen);
      engAlive(gen);
      step = 'Liking and commenting on the page';
      await chrome.tabs.update(tabId, { active: true }).catch(() => {}); // a hidden tab is throttled by Chrome and the page script then runs far too slowly
      act = { tabId, post, d, j, snippet };
      const res = await withTimeout(runIn(tabId, pageEngagePost, [{ key: post.key, like: d.like, comment: d.comment, dry: false }]), 150000, 'Liking and commenting on the page');
      if (!res || res.signin) throw Object.assign(new Error('LinkedIn asks you to sign in'), { fatal: true });
      if (res.trouble) throw Object.assign(new Error('LinkedIn showed a warning after the action'), { fatal: true, pause: true });
      const ref = post.link ? post.link : `post starting: ${snippet}`;
      const noCom = res.commented ? '' : engNoCommentWhy(d, j); // why a liked post got no comment: written in the CRM note and the log row
      if (res.liked) { await crm('POST', `/api/leads/${lead.id}/activities`, { type: 'linkedin_like', note: `Liked their post automatically (verified on the page): ${snippet}. Why: ${j.reason || j.topic || 'relevant'}.${noCom && !res.commentFailed ? ' No comment: ' + noCom : ''} [post:${post.key}]` }); await actBump('linkedin_like'); }
      if (res.commented) { await crm('POST', `/api/leads/${lead.id}/activities`, { type: 'linkedin_comment', note: `Comment posted automatically (verified on the page): "${d.comment}" | Post: ${ref} | Why: ${j.reason || j.topic || 'relevant'}. [post:${post.key}]` }); await actBump('linkedin_comment'); }
      if (res.commentUnverified) throw Object.assign(new Error(`The comment on ${fullOf(lead)}'s post was clicked but I could not see it on the page. NOT logged. Look at the post by hand before you continue (trying again is not offered, it could post the comment twice)`), { fatal: true, noRetry: true });
      if (res.commentFailed || !res.ok) {
        engRow(lead, `could not finish: ${res.why || 'unknown'}${res.liked ? ' (the like went through and is logged)' : ''}`, 'err');
        const choice = await engHold(lead, 'Liking and commenting on the page', res.why || 'unknown', { 'Like went through': res.liked ? 'yes, logged' : 'no', 'Comment text': d.comment, 'Post': post.link || snippet }, gen, { canRetry: !res.liked && !res.commented });
        if (choice === 'stop') throw new Error('Stopped by you');
        if (choice === 'retry') { await engUnmark(marked); li--; continue; }
      } else engRow(lead, `${res.liked ? 'liked' : ''}${res.liked && res.commented ? ' and ' : ''}${res.commented ? 'commented: "' + d.comment + '"' : ''}${noCom ? ' · no comment: ' + noCom : ''} · logged in the CRM`, noCom ? 'muted' : 'ok');
      elog(`${firstOf(lead)}: ${res.liked ? 'liked' : ''}${res.liked && res.commented ? ' and ' : ''}${res.commented ? 'commented' : ''}${!res.liked && !res.commented ? 'nothing went through' : ''} · logged in the CRM`, res.liked || res.commented ? 'ok' : '');
      handled++; stalls = 0; refreshTargets(); engToday();
      await engHuman(12000, 40000, gen);
    } catch (e) {
      if (/Stopped by you/.test(e.message)) throw e;
      if (e.pause) { await engPause(e.message); throw e; }
      if (step === 'Liking and commenting on the page' && /did not answer in \d+s/.test(String(e.message)) && act) {
        // The page script can finish AFTER the 150 s timeout (a background tab runs its timers very slowly). The comment is then on LinkedIn but was never logged. Check the post and log what is really there.
        elog(`${firstOf(lead)}: the page answered too slowly, checking the post to see what went through`, '');
        let v = null;
        for (let t = 0; t < 5 && !v; t++) {
          try { await sleep(t ? 45000 : 20000); engCheck(gen); const r2 = await withTimeout(runIn(act.tabId, pageEngagePost, [{ key: act.post.key, like: act.d.like, comment: act.d.comment, verify: true }]), 60000, 'Checking the post'); if (r2 && r2.ok && (r2.liked || r2.commented)) v = r2; } catch (e2) { if (/Stopped by you/.test(e2.message)) throw e2; }
        }
        if (v) {
          const ref = act.post.link ? act.post.link : `post starting: ${act.snippet}`;
          if (v.liked) { await crm('POST', `/api/leads/${lead.id}/activities`, { type: 'linkedin_like', note: `Liked their post automatically (found on the page after a slow answer): ${act.snippet}. [post:${act.post.key}]` }); await actBump('linkedin_like'); }
          if (v.commented) { await crm('POST', `/api/leads/${lead.id}/activities`, { type: 'linkedin_comment', note: `Comment posted automatically (found on the page after a slow answer): "${act.d.comment}" | Post: ${ref} | Why: ${act.j?.reason || act.j?.topic || 'relevant'}. [post:${act.post.key}]` }); await actBump('linkedin_comment'); }
          engRow(lead, `${v.liked ? 'liked' : ''}${v.liked && v.commented ? ' and ' : ''}${v.commented ? 'commented' : ''} (LinkedIn answered slowly, found on the page and logged in the CRM)`, 'ok');
          elog(`${firstOf(lead)}: ${v.liked ? 'liked' : ''}${v.liked && v.commented ? ' and ' : ''}${v.commented ? 'commented' : ''} found on the page and logged in the CRM`, 'ok');
          handled++; refreshTargets(); engToday(); continue;
        }
      }
      if (step === 'Liking and commenting on the page' && /did not answer in \d+s/.test(String(e.message)) && ++stalls < 3) { // one slow page should not stop the whole run; three in a row still stops it
        engRow(lead, `skipped: LinkedIn did not answer in time (${stalls} of 3 in a row). Look at the post by hand.`, 'err');
        if (c.live) await crm('POST', `/api/leads/${lead.id}/activities`, { type: 'note', note: 'Auto-engage skipped this lead: the LinkedIn page did not answer in time while liking or commenting. Check the post by hand before trying again; a comment may or may not have gone through.' });
        continue;
      }
      engRow(lead, `error: ${e.message}`, 'err'); // any other error: stop here, show the popup and wait for the person
      const choice = await engHold(lead, step, e.message, { Stack: String(e.stack || '').split('\n').slice(0, 3).join(' | ') }, gen, { canRetry: !e.noRetry && marked.length === 0 });
      if (choice === 'stop') throw new Error('Stopped by you');
      if (choice === 'retry') { li--; continue; }
    }
  }
  return { handled, looked };
}

async function engageLoop(force = false) {
  if (!force && engRunning()) { log('Auto-engage is already running. Use its Stop button first.', 'err'); return; }
  const gen = ++engGen; window.__lastStarter = 'engage';
  const c = await engCfg();
  engChatMode = aiProviders(c).length === 0;
  if (engChatMode && (busy || (livePlanSteps.length && liveIdx < livePlanSteps.length))) { const m = 'Research is running and Auto-engage has no API key, so both would need the ChatGPT tab. Add an API key in the Auto-engage box, or wait until research finishes.'; log(m, 'err'); guardAlert('Auto-engage not started', m, 'eng'); return; }
  engPlan(c.live ? 'Auto-engage (LIVE)' : 'Auto-engage (DRY RUN, nothing is changed)', ['Pick fit leads from the CRM', 'Research the lead (CRM notes, or a quick web lookup by the API)', 'Read their newest post on LinkedIn', 'Ask the AI: relevant, safe, like, comment', 'Check the comment against the rules', 'Like and comment on LinkedIn, confirm on the page, log in the CRM']);
  try {
    if (!(await allSites())) throw new Error('Permission to open LinkedIn and ChatGPT was declined');
    for (;;) {
      engCheck(gen); const cur = await engCfg();
      const until = await engPausedUntil(); if (until > Date.now()) { await engIdle(Math.min(until - Date.now(), 600000), 'Paused after a LinkedIn warning', gen); continue; }
      if (!inWorkingWindow(new Date(), cur)) { await engIdle(300000, 'Outside working hours (Mon to Fri, 7:00 to 18:00 Michigan time)', gen); continue; }
      let round; // a round that fails (CRM list, tab, network): stop, popup, wait for the person
      for (;;) {
        try { round = await engageBatch(cur, gen); break; }
        catch (e) {
          if (/Stopped by you/.test(e.message) || e.pause) throw e;
          const ch = await engHold(null, 'Running a round', e.message, { Stack: String(e.stack || '').split('\n').slice(0, 3).join(' | ') }, gen);
          if (ch === 'stop') throw new Error('Stopped by you');
          if (ch === 'skip') { round = { handled: 0, looked: 1 }; break; }
        }
      }
      const { handled: n, looked } = round;
      elog(`round done: ${looked} lead${looked === 1 ? '' : 's'} checked, ${n} post${n === 1 ? '' : 's'} acted on`, 'ok');
      const likesDone = (await actCount('linkedin_like')) >= cur.maxLikes, comsDone = (await actCount('linkedin_comment')) >= cur.maxComments;
      if (likesDone && comsDone) await engIdle(1800000, 'Daily limits reached (likes and comments), checking again later', gen);
      else if (!looked) await engIdle(1800000, 'No fit leads left to check today, looking again in 30 minutes', gen);
      else if (n) await engIdle((cur.restMin > 0 ? cur.restMin : 8 + Math.random() * 8) * 60000, `Rest after real activity (${cur.restMin > 0 ? cur.restMin + ' min, your setting' : '8 to 16 min, like a person'})`, gen);
      else await engIdle(10000 + Math.random() * 10000, 'Nothing to engage with in that batch, moving straight on to the next leads', gen);
    }
  } catch (e) {
    if (gen !== engGen) return; // a newer run took over (Restart): say nothing, the new run owns the panel
    engEnd('Auto-engage stopped: ' + e.message); elog('stopped: ' + e.message, /Stopped by you/.test(e.message) ? '' : 'err');
    if (!/Stopped by you/.test(e.message) && typeof guardAlert === 'function') guardAlert('Auto-engage stopped', e.message + ' Open the panel and press Start auto-engage again.', 'eng');
  }
}

async function renderEngage() {
  const box = $('engage'); if (!box) return; const c = await engCfg(); const until = await engPausedUntil();
  const live = el('input', { type: 'checkbox', style: 'width:auto' }); live.checked = !!c.live;
  live.addEventListener('change', async () => { if (live.checked && !confirm('LIVE mode likes and posts public comments from Shiblu\'s account. Every comment passes the rule check, but nobody reads it first. Turn LIVE on?')) { live.checked = false; return; } await engSave({ live: live.checked }); renderEngage(); });
  const anytime = el('input', { type: 'checkbox', style: 'width:auto' }); anytime.checked = !!c.anytime;
  anytime.addEventListener('change', async () => { await engSave({ anytime: anytime.checked }); renderEngage(); });
  const likes = el('input', { type: 'number', min: 1, max: 60, value: c.maxLikes, style: 'width:60px' }); const coms = el('input', { type: 'number', min: 0, max: 30, value: c.maxComments, style: 'width:60px' });
  const rest = el('input', { type: 'number', min: 0, max: 60, value: c.restMin || '', placeholder: '20-40', style: 'width:60px' }); rest.addEventListener('change', () => engSave({ restMin: Number(rest.value) || 0 }));
  likes.addEventListener('change', () => engSave({ maxLikes: Number(likes.value) || ENG.maxLikes })); coms.addEventListener('change', () => engSave({ maxComments: Number(coms.value) || 0 }));
  const prov = el('select', {}, ...[['auto', 'Automatic: use the API keys below, else ChatGPT tab'], ['openai', 'OpenAI first'], ['anthropic', 'Anthropic first'], ['chatgpt', 'ChatGPT tab only (slow)']].map(([v, t]) => el('option', { value: v }, t)));
  prov.value = c.aiProvider || 'auto'; prov.addEventListener('change', () => engSave({ aiProvider: prov.value }));
  const resSel = el('select', {}, el('option', { value: 'chat' }, 'ChatGPT tab (keeps each lead\'s chat memory, recommended)'), el('option', { value: 'api' }, 'API with web search (faster, no memory of earlier chats)'));
  resSel.value = c.aiResearch === 'api' ? 'api' : 'chat'; resSel.addEventListener('change', () => engSave({ aiResearch: resSel.value }));
  const keyBox = (name, label) => { const i = el('input', { type: 'password', placeholder: c[name + 'Key'] ? 'saved (type to replace)' : 'paste key', style: 'width:210px', autocomplete: 'off' }); i.addEventListener('change', async () => { const v = i.value.trim(); await engSave({ [name + 'Key']: v }); i.value = ''; renderEngage(); }); const m = el('input', { type: 'text', value: c[name + 'Model'] || AI_DEFAULTS[name + 'Model'], style: 'width:140px' }); m.addEventListener('change', () => engSave({ [name + 'Model']: m.value.trim() })); return el('div', { class: 'row' }, label + ' key ', i, ' model ', m); };
  const today = el('div', { class: 'muted', id: 'engage-today' }, `Today: ${await actCount('linkedin_like')} likes, ${await actCount('linkedin_comment')} comments.${until > Date.now() ? ' PAUSED until ' + new Date(until).toLocaleString() + '.' : ''}`);
  box.replaceChildren(el('details', {}, el('summary', {}, 'Auto-engage: likes and comments all day'),
    el('div', { class: 'muted' }, 'The AI researches each fit lead, reads their newest post, decides if it is relevant and safe, and writes the comment. Every comment must pass the rule check. Runs at any hour by default; tick off "Run at any hour" to limit it to Mon to Fri, 7:00 to 18:00 Michigan. Keep this panel open on the always-on computer.'),
    el('div', { class: 'row' }, el('label', {}, live, ' LIVE (off = dry run: shows what it would do, changes nothing)')),
    el('div', { class: 'row' }, el('label', {}, anytime, ' Run at any hour, including weekends (off = Mon to Fri, 7:00 to 18:00 Michigan only)')),
    el('div', { class: 'row' }, 'AI for likes and comments: ', prov),
    el('div', { class: 'row' }, 'AI for research and drafts: ', resSel),
    keyBox('openai', 'OpenAI'), keyBox('anthropic', 'Anthropic'),
    el('div', { class: 'muted' }, 'Keys are stored only in this browser, never in the CRM. With a key set, likes and comments use the API (seconds, no tab). Research and drafts keep using the ChatGPT tab unless you switch them above.'),
    el('div', { class: 'row' }, 'Rest between rounds (minutes, blank = 20 to 40 like a person; use 1 or 2 to test): ', rest),
    el('div', { class: 'row' }, 'Daily limits: likes ', likes, ' comments ', coms),
    el('div', { class: 'row' }, el('button', { class: 'primary', onclick: () => engageLoop() }, 'Start auto-engage'), el('button', { onclick: async () => { await chrome.storage.local.remove('engagePause'); renderEngage(); } }, 'Clear pause'), el('span', { class: 'muted' }, 'Press Stop in the box above to end it.')),
    today, el('div', { id: 'engage-out' })));
}
if (typeof document !== 'undefined' && document.getElementById('engage')) renderEngage();

if (typeof module !== 'undefined') module.exports = { ENG, inWorkingWindow, detroitNow, isSensitivePost, lintComment, engageKey, parseEngageJson, buildEngagePrompt, decideEngage, cooledDown, isPromoPost, aiProviders, aiCall, aiAsk, aiMode, engCheck, engNoCommentWhy, engErrDetail };
