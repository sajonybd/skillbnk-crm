// Watchdog for each job on its own: the research/draft job and Auto-engage. If a running job stops reporting progress,
// say so loudly (banner under its own card, browser notification, red badge) and offer Restart for THAT job only.
// Planned waiting (rest between rounds, working hours) is not counted as stuck.
const GUARD_MINUTES = 4; // no news for this long while a job runs = stuck
const guardShown = { main: false, eng: false };

function guardAlert(title, message, job = 'main') {
  try { chrome.notifications.create({ type: 'basic', iconUrl: 'icon.png', title: 'skillBNK: ' + title, message: String(message).slice(0, 250), priority: 2, requireInteraction: true }); } catch { /* notifications not allowed */ }
  try { chrome.action.setBadgeBackgroundColor({ color: '#dc2626' }); chrome.action.setBadgeText({ text: '!' }); } catch { /* no badge */ }
  const card = document.getElementById(job === 'eng' ? 'live-eng' : 'live'); if (!card) return;
  const id = 'guard-banner-' + job; document.getElementById(id)?.remove();
  const name = job === 'eng' ? 'Auto-engage' : 'Research';
  const b = el('div', { id, style: 'background:#fee2e2;border:2px solid #dc2626;color:#7f1d1d;padding:8px;margin:6px 0;border-radius:6px;font-weight:600' },
    `⚠ ${name}: ${title}. ${message}`,
    el('div', { class: 'row', style: 'margin-top:6px' },
      el('button', { class: 'primary', onclick: () => guardRestart(job) }, `Restart ${name} (closes its tabs, starts again)`),
      el('button', { onclick: () => { b.remove(); guardShown[job] = false; try { chrome.action.setBadgeText({ text: '' }); } catch { /* none */ } } }, 'Dismiss')));
  card.prepend(b); card.style.display = '';
  log(`ALERT ${name} ${title}: ${message}`, 'err');
}

async function guardRestart(job = 'main') {
  try { chrome.action.setBadgeText({ text: '' }); } catch { /* none */ }
  document.getElementById('guard-banner-' + job)?.remove(); guardShown[job] = false;
  const closeTabs = async (pick) => { for (const [k, id] of Object.entries(workTabs)) { if (!pick(k)) continue; try { await chrome.tabs.remove(id); } catch { /* already closed */ } delete workTabs[k]; } };
  if (job === 'eng') {
    elog('Restart: stopping the stuck run, closing its tab, starting again', 'ok'); engNote('Restarting: closing the Auto-engage tab');
    engUI.stop = true; engGen++; await closeTabs((k) => k.startsWith('eng-')); engWin = null;
    await sleep(2000); engUI.stop = false; engUI.touch = Date.now(); engageLoop(true);
    return;
  }
  log('Restart: stopping the stuck research job and closing its tabs. Press Start again.', 'ok'); liveNote('Restarting: closing the research tabs');
  stopRun = true; stop = true; busy = false;
  await closeTabs((k) => !k.startsWith('eng-')); workWin = null; chatWin = null;
  await sleep(2000); stopRun = false; stop = false; lastTouch = Date.now();
  if (typeof liveEnd === 'function') liveEnd('Stopped by Restart. Press Start again.');
}

setInterval(() => {
  const jobs = [
    { id: 'main', running: typeof livePlanSteps !== 'undefined' && livePlanSteps.length && liveIdx < livePlanSteps.length, quiet: () => Date.now() - lastTouch, last: () => lastNoteText, idleUntil: 0 },
    { id: 'eng', running: engRunning(), quiet: () => Date.now() - engUI.touch, last: () => engUI.last, idleUntil: engIdleUntil },
  ];
  for (const j of jobs) {
    if (!j.running || guardShown[j.id] || j.idleUntil > Date.now()) continue;
    const mins = j.quiet() / 60000;
    if (mins >= GUARD_MINUTES) { guardShown[j.id] = true; guardAlert('Stuck', `No progress for ${Math.round(mins)} minutes. Last step: "${String(j.last() || '').slice(0, 120)}". The Stop button may not work now. Press Restart.`, j.id); }
  }
}, 15000);
