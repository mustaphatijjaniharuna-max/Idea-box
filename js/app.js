/* ------------------------------------------------------------------
   app.js — wiring: renders the picker, the challenge card, the
   checklist, and the progress drawer. No framework, no build step.
------------------------------------------------------------------ */

const $ = (sel) => document.querySelector(sel);

/* ============================ THEME ============================ */

const THEME_KEY = 'whatshouldibuild.theme';

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  $('#themeIcon').textContent = theme === 'dark' ? '☀️' : '🌙';
  try { localStorage.setItem(THEME_KEY, theme); } catch {}
}

function initTheme() {
  let saved = null;
  try { saved = localStorage.getItem(THEME_KEY); } catch {}
  if (!saved) {
    saved = window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  }
  applyTheme(saved);
}

/* ============================ PICKER ============================ */

/** Currently-selected preferences, mirrored into Store on change. */
let prefs = { difficulty: 'beginner', time: '1hour', interests: [] };

function renderChips() {
  const dHost = $('#difficultyChips');
  dHost.innerHTML = '';
  for (const [key, d] of Object.entries(window.DIFFICULTIES)) {
    const btn = document.createElement('button');
    btn.className = 'chip' + (prefs.difficulty === key ? ' active' : '');
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', String(prefs.difficulty === key));
    btn.innerHTML = `<span class="chip-emoji">${d.emoji}</span>
      <span class="chip-body"><strong>${d.label}</strong><small>${d.blurb}</small></span>`;
    btn.onclick = () => { prefs.difficulty = key; persistPrefs(); renderChips(); updatePoolNote(); };
    dHost.appendChild(btn);
  }

  const iHost = $('#interestChips');
  iHost.innerHTML = '';
  for (const [key, meta] of Object.entries(window.INTERESTS)) {
    const on = prefs.interests.includes(key);
    const btn = document.createElement('button');
    btn.className = 'chip' + (on ? ' active' : '');
    btn.setAttribute('aria-pressed', String(on));
    btn.innerHTML = `<span class="chip-emoji">${meta.icon}</span>
      <span class="chip-body"><strong>${meta.label}</strong></span>`;
    btn.onclick = () => {
      prefs.interests = on
        ? prefs.interests.filter((i) => i !== key)
        : [...prefs.interests, key];
      persistPrefs(); renderChips(); updatePoolNote();
    };
    iHost.appendChild(btn);
  }

  const tHost = $('#timeChips');
  tHost.innerHTML = '';
  for (const [key, t] of Object.entries(window.TIMES)) {
    const btn = document.createElement('button');
    btn.className = 'chip' + (prefs.time === key ? ' active' : '');
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', String(prefs.time === key));
    btn.innerHTML = `<span class="chip-emoji">${t.emoji}</span>
      <span class="chip-body"><strong>${t.label}</strong><small>${t.note}</small></span>`;
    btn.onclick = () => { prefs.time = key; persistPrefs(); renderChips(); updatePoolNote(); };
    tHost.appendChild(btn);
  }
}

function persistPrefs() {
  Store.state.prefs = { ...prefs };
  Store.save();
}

/** Small honest count so the user sees the pool isn't empty. */
function updatePoolNote() {
  const probe = { ...prefs, interests: prefs.interests.length ? prefs.interests : ['devtools'] };
  const strict = window.CHALLENGES.filter((c) => {
    const s = scoreChallenge(c, probe);
    return s && s.overlap > 0;
  });
  const note = prefs.interests.length
    ? `${strict.length} challenge${strict.length === 1 ? '' : 's'} match those interests`
    : `${window.CHALLENGES.length} challenges in the bank — pick some interests to narrow it down`;
  $('#poolNote').textContent = note;
}

/* ============================ CHALLENGE ============================ */

let current = null;

function checklistKey(id, kind, index) {
  return `${id}:${kind}:${index}`;
}

function renderChallenge(pick) {
  current = pick.challenge;
  const c = current;
  Store.rememberServed(c.id);

  $('#pickerScreen').hidden = true;
  $('#challengeScreen').hidden = false;

  const d = window.DIFFICULTIES[c.difficulty];
  const t = window.TIMES[c.time];

  $('#cDifficulty').textContent = `${d.emoji} ${d.label}`;
  $('#cTime').textContent = `${t.emoji} ${t.label}`;
  $('#cPickReason').textContent = window.explainPick(c, prefs);
  $('#cTitle').textContent = c.title;
  $('#cMission').textContent = c.mission;

  const iHost = $('#cInterests');
  iHost.innerHTML = '';
  c.interests.forEach((key) => {
    const meta = window.INTERESTS[key];
    iHost.insertAdjacentHTML('beforeend', `<span class="tag">${meta.icon} ${meta.label}</span>`);
  });

  const sHost = $('#cSkills');
  sHost.innerHTML = c.skills.map((s) => `<span class="tag">${s}</span>`).join('');
  const stHost = $('#cStack');
  stHost.innerHTML = c.stack.map((s) => `<span class="tag stack-tag">${s}</span>`).join('');

  renderChecklist('#requiredList', 'required', c.required);
  renderChecklist('#bonusList', 'bonus', c.bonus);

  const existing = Store.state.submitted[c.id];
  $('#liveUrl').value = existing || '';

  const done = Store.state.completed.includes(c.id);
  $('#completeBtn').disabled = done;
  $('#completeBtn').textContent = done ? '✅ Already completed' : '✅ Mark Challenge Complete';
  $('#completeNote').textContent = done ? 'Nice — you already shipped this one.' : '';

  updateProgress();

  if (pick.relaxed) {
    toast('🔎', 'Broadened the search', "Nothing matched all your interests, so I widened the net.");
  }

  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function renderChecklist(selector, kind, items) {
  const list = $(selector);
  list.innerHTML = '';
  const id = current.id;

  items.forEach((text, index) => {
    const key = checklistKey(id, kind, index);
    const checked = !!Store.state.checks[key];
    const li = document.createElement('li');
    li.className = 'check-item' + (checked ? ' checked' : '');
    li.innerHTML = `
      <button class="check-box" role="checkbox" aria-checked="${checked}" aria-label="${escapeAttr(text)}">
        <span class="check-tick">✓</span>
      </button>
      <span class="check-text">${escapeHtml(text)}</span>`;
    const box = li.querySelector('.check-box');
    const toggle = () => {
      const now = !Store.state.checks[key];
      Store.state.checks[key] = now;
      Store.save();
      li.classList.toggle('checked', now);
      box.setAttribute('aria-checked', String(now));
      updateProgress();
    };
    box.onclick = toggle;
    li.querySelector('.check-text').onclick = toggle;
    list.appendChild(li);
  });
}

/** Progress bar across required + bonus for the current challenge. */
function updateProgress() {
  if (!current) return;
  const total = current.required.length + current.bonus.length;
  let done = 0;
  current.required.forEach((_, i) => { if (Store.state.checks[checklistKey(current.id, 'required', i)]) done++; });
  current.bonus.forEach((_, i) => { if (Store.state.checks[checklistKey(current.id, 'bonus', i)]) done++; });

  const pct = total ? Math.round((done / total) * 100) : 0;
  const filled = Math.round(pct / 10);
  const bar = '█'.repeat(filled) + '░'.repeat(10 - filled);

  $('#cProgressFill').style.width = pct + '%';
  $('#cProgressLabel').textContent = `${bar} ${pct}%  ·  ${done}/${total} steps`;

  const allRequired = current.required.every((_, i) => Store.state.checks[checklistKey(current.id, 'required', i)]);
  $('#completeBtn').disabled = !allRequired || Store.state.completed.includes(current.id);
}

/* ============================ COMPLETION ============================ */

function completeChallenge() {
  const c = current;
  if (!c || Store.state.completed.includes(c.id)) return;

  const allRequired = c.required.every((_, i) => Store.state.checks[checklistKey(c.id, 'required', i)]);
  if (!allRequired) {
    toast('⚠️', 'Not yet', 'Tick every required step first — the honest way.');
    return;
  }

  const bonusCount = c.bonus.filter((_, i) => Store.state.checks[checklistKey(c.id, 'bonus', i)]).length;
  Store.state.bonusDone += bonusCount;
  Store.state.completed.push(c.id);
  Store.touchStreak();
  Store.save();

  const url = $('#liveUrl').value.trim();
  if (url) Store.state.submitted[c.id] = url;

  const before = Store.level().current;
  const unlocked = Store.checkAchievements();
  const after = Store.level().current;

  $('#completeBtn').disabled = true;
  $('#completeBtn').textContent = '✅ Completed';
  $('#completeNote').textContent =
    `Logged. ${bonusCount} bonus item${bonusCount === 1 ? '' : 's'} counted toward your total.`;

  if (after.name !== before.name) {
    toast(after.emoji, `Level up — ${after.name}!`, `${Store.state.completed.length} challenges completed.`);
  }
  unlocked.forEach((a) => toast(a.emoji, 'Achievement unlocked', `${a.label} — ${a.desc}`));

  renderStats();
}

/* ============================ STATS DRAWER ============================ */

function renderStats() {
  const s = Store.stats();
  const { current: lvl, next, count } = Store.level();

  $('#levelEmoji').textContent = lvl.emoji;
  $('#levelName').textContent = lvl.name;

  $('#statLevelBig').textContent = `${lvl.emoji} ${lvl.name}`;
  $('#statLevelCount').textContent = count;
  $('#statLevelNext').textContent = next
    ? `${next.min - count} more to reach ${next.name} ${next.emoji}`
    : 'Top level — you absolute machine';
  const span = next ? next.min - lvl.min : 1;
  const into = count - lvl.min;
  $('#statLevelFill').style.width = Math.min(100, Math.round((into / span) * 100)) + '%';

  $('#statDone').textContent = count;
  $('#statStreak').textContent = s.streak;
  $('#statBonus').textContent = s.bonusDone;
  $('#statAreas').textContent = s.interestSpread;

  const grid = $('#achievementGrid');
  grid.innerHTML = ACHIEVEMENTS.map((a) => {
    const on = Store.state.unlocked.includes(a.id);
    return `<div class="achievement ${on ? 'on' : 'off'}" title="${escapeAttr(a.desc)}">
      <span class="ach-emoji">${on ? a.emoji : '🔒'}</span>
      <span class="ach-label">${a.label}</span>
      <span class="ach-desc">${a.desc}</span>
    </div>`;
  }).join('');

  const list = $('#completedList');
  if (!s.completed.length) {
    list.innerHTML = '<li class="muted">Nothing yet. Go build something.</li>';
  } else {
    list.innerHTML = s.completed
      .map((id) => window.CHALLENGES.find((c) => c.id === id))
      .filter(Boolean)
      .reverse()
      .map((c) => {
        const url = Store.state.submitted[c.id];
        const d = window.DIFFICULTIES[c.difficulty];
        return `<li><span>${d.emoji} ${escapeHtml(c.title)}</span>${
          url ? `<a href="${escapeAttr(url)}" target="_blank" rel="noopener noreferrer">live ↗</a>` : ''
        }</li>`;
      })
      .join('');
  }
}

function openStats() {
  renderStats();
  $('#statsDrawer').hidden = false;
  $('#scrim').hidden = false;
  requestAnimationFrame(() => $('#statsDrawer').classList.add('open'));
}

function closeStats() {
  $('#statsDrawer').classList.remove('open');
  $('#scrim').hidden = true;
  setTimeout(() => { $('#statsDrawer').hidden = true; }, 220);
}

/* ============================ TOASTS ============================ */

function toast(emoji, title, body) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.innerHTML = `<span class="toast-emoji">${emoji}</span>
    <span><strong>${escapeHtml(title)}</strong><br><small>${escapeHtml(body)}</small></span>`;
  $('#toasts').appendChild(el);
  setTimeout(() => el.classList.add('show'), 30);
  setTimeout(() => {
    el.classList.remove('show');
    setTimeout(() => el.remove(), 300);
  }, 4200);
}

/* ============================ HELPERS ============================ */

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (m) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
}
function escapeAttr(str) { return escapeHtml(str); }

/* ============================ EVENTS ============================ */

function generate() {
  const exclude = Store.state.recent.slice(1); // don't re-serve the last one
  const pick = window.pickChallenge(prefs, exclude);
  if (!pick.challenge) {
    toast('🤔', 'No match', "Nothing fits those answers. Try a different time or level.");
    return;
  }
  renderChallenge(pick);
  renderStats();
}

function surpriseMe() {
  const diffs = Object.keys(window.DIFFICULTIES);
  const times = Object.keys(window.TIMES);
  const ints = Object.keys(window.INTERESTS);
  prefs.difficulty = diffs[Math.floor(Math.random() * diffs.length)];
  prefs.time = times[Math.floor(Math.random() * times.length)];
  prefs.interests = [ints[Math.floor(Math.random() * ints.length)]];
  persistPrefs();
  renderChips();
  updatePoolNote();
  generate();
}

function wireEvents() {
  $('#generateBtn').onclick = generate;
  $('#surpriseBtn').onclick = surpriseMe;
  $('#anotherBtn').onclick = generate;
  $('#completeBtn').onclick = completeChallenge;
  $('#newPrefsBtn').onclick = () => {
    $('#challengeScreen').hidden = true;
    $('#pickerScreen').hidden = false;
    updatePoolNote();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  $('#saveUrlBtn').onclick = () => {
    const url = $('#liveUrl').value.trim();
    if (!url || !current) return;
    Store.state.submitted[current.id] = url;
    Store.save();
    toast('🔗', 'Link saved', 'Your live URL is attached to this challenge.');
    renderStats();
  };
  $('#themeToggle').onclick = () =>
    applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
  $('#statsToggle').onclick = openStats;
  $('#closeStats').onclick = closeStats;
  $('#scrim').onclick = closeStats;
  $('#resetBtn').onclick = () => {
    if (confirm('Reset all progress, checklists and achievements?')) {
      Store.reset();
      prefs = { ...Store.state.prefs };
      renderChips(); updatePoolNote(); renderStats();
      toast('🧹', 'Wiped clean', 'Fresh start. Pick your answers again.');
    }
  };
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeStats();
    if (e.key === 'g' && !e.metaKey && !e.ctrlKey && $('#challengeScreen').hidden) generate();
  });
}

/* ============================ BOOT ============================ */

(function init() {
  initTheme();
  Store.load();
  prefs = { ...Store.defaults().prefs, ...Store.state.prefs };

  renderChips();
  updatePoolNote();
  renderStats();
  wireEvents();

  // If they were mid-challenge, offer it back instead of losing it.
  const activeId = Store.state.activeChallenge;
  if (activeId) {
    const c = window.CHALLENGES.find((x) => x.id === activeId);
    if (c && !Store.state.completed.includes(c.id)) {
      const restored = {
        difficulty: c.difficulty, time: c.time, interests: c.interests,
      };
      prefs.difficulty = restored.difficulty;
      prefs.time = restored.time;
      renderChips();
      renderChallenge({ challenge: c, relaxed: false, reason: 'ok', restored: true });
    }
  }
})();
