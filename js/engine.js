/* ------------------------------------------------------------------
   engine.js — challenge selection + progression state.

   Two responsibilities:
     1. pickChallenge(prefs)  — filter + rank the database, pick one.
     2. Store                 — localStorage persistence, levels,
                                achievements, streaks.

   Everything is plain JS with no dependencies so the app runs by
   opening index.html. No server, no API.
------------------------------------------------------------------ */

/* ============================ SELECTION ============================ */

/**
 * Score a challenge against the user's preferences.
 * Returns null if the challenge is not a viable candidate.
 *
 * Ranking (highest wins):
 *   difficulty match ......... +100
 *   time match ............... +60
 *   each interest overlap .... +40
 *   adjacent difficulty ...... +15   (partial credit, so a beginner
 *                                     asking for intermediate isn't stranded)
 *   adjacent time ............ +10
 */
function scoreChallenge(challenge, prefs) {
  const diffOrder = ['beginner', 'intermediate', 'advanced'];
  const timeOrder = ['1hour', '1day', '1week'];

  const diffDelta = Math.abs(
    diffOrder.indexOf(challenge.difficulty) - diffOrder.indexOf(prefs.difficulty)
  );
  const timeDelta = Math.abs(
    timeOrder.indexOf(challenge.time) - timeOrder.indexOf(prefs.time)
  );

  // Hard ceiling on relaxation: never offer something two steps away.
  if (diffDelta > 1 || timeDelta > 1) return null;

  let score = 0;
  if (diffDelta === 0) score += 100;
  else score += 15;

  if (timeDelta === 0) score += 60;
  else score += 10;

  const overlap = challenge.interests.filter((i) => prefs.interests.includes(i));
  score += overlap.length * 40;

  // Prefer closer matches when interests tie by nudging on raw delta.
  score -= diffDelta * 2 + timeDelta * 2;

  return { score, overlap: overlap.length };
}

/**
 * Pick a challenge for the given preferences.
 *
 * @param {object} prefs   { difficulty, time, interests: string[] }
 * @param {string[]} excludeIds  challenge ids to avoid (recently served)
 * @returns {{challenge: object, relaxed: boolean, reason: string}}
 */
function pickChallenge(prefs, excludeIds = []) {
  const candidates = [];

  for (const challenge of window.CHALLENGES) {
    const result = scoreChallenge(challenge, prefs);
    if (result) candidates.push({ challenge, ...result });
  }

  if (candidates.length === 0) {
    return { challenge: null, relaxed: true, reason: 'no-match' };
  }

  // Split into interest matches and non-matches. Interest matches are
  // strongly preferred, but if the pool is tiny we fall back rather than
  // showing the user nothing.
  const withInterests = candidates.filter((c) => c.overlap > 0);
  const pool = withInterests.length > 0 ? withInterests : candidates;

  // Avoid re-serving something the user just saw, but don't wedge if
  // that would empty the pool.
  let eligible = pool.filter((c) => !excludeIds.includes(c.challenge.id));
  if (eligible.length === 0) eligible = pool;

  // Weighted pick: higher score = more likely, but not deterministic, so
  // the same preferences can yield different challenges.
  const weights = eligible.map((c) => Math.max(1, c.score));
  const total = weights.reduce((a, b) => a + b, 0);
  let roll = Math.random() * total;

  let chosen = eligible[eligible.length - 1];
  for (let i = 0; i < eligible.length; i++) {
    roll -= weights[i];
    if (roll <= 0) {
      chosen = eligible[i];
      break;
    }
  }

  const relaxed = chosen.overlap === 0;
  return {
    challenge: chosen.challenge,
    relaxed,
    reason: relaxed ? 'interest-relaxed' : 'ok',
  };
}

/** Human-readable explanation of why a challenge was picked. */
function explainPick(challenge, prefs) {
  const bits = [];
  if (challenge.difficulty === prefs.difficulty) bits.push('difficulty match');
  if (challenge.time === prefs.time) bits.push('fits your time');
  const overlap = challenge.interests.filter((i) => prefs.interests.includes(i));
  if (overlap.length) {
    const labels = overlap.map((i) => window.INTERESTS[i]?.label || i);
    bits.push('in ' + labels.join(' & '));
  }
  return bits.length ? bits.join(' · ') : 'a general pick for you';
}

/* ============================ PROGRESSION ============================ */

const LEVELS = [
  { name: 'Curious',   emoji: '🌱', min: 0 },
  { name: 'Tinkerer',  emoji: '🔧', min: 2 },
  { name: 'Builder',   emoji: '🔨', min: 5 },
  { name: 'Maker',     emoji: '⚙️', min: 10 },
  { name: 'Engineer',  emoji: '🛠️', min: 20 },
  { name: 'Architect', emoji: '🏛️', min: 30 },
];

const ACHIEVEMENTS = [
  { id: 'first',       emoji: '🏅', label: 'First Project',   desc: 'Complete your first challenge',       test: (s) => s.completed.length >= 1 },
  { id: 'streak3',     emoji: '🔥', label: '3-Day Streak',    desc: 'Stay active 3 days in a row',         test: (s) => s.streak >= 3 },
  { id: 'deploy',      emoji: '🚀', label: 'First Deployment',desc: 'Submit a live URL for a challenge',   test: (s) => Object.keys(s.submitted).length >= 1 },
  { id: 'five',        emoji: '💯', label: 'High Five',       desc: 'Complete 5 challenges',               test: (s) => s.completed.length >= 5 },
  { id: 'ten',         emoji: '🏆', label: 'Ten Down',        desc: 'Complete 10 challenges',              test: (s) => s.completed.length >= 10 },
  { id: 'bughunter',   emoji: '🐛', label: 'Bug Hunter',      desc: 'Complete 3 bonus challenges',         test: (s) => s.bonusDone >= 3 },
  { id: 'polyglot',    emoji: '🧠', label: 'Explorer',        desc: 'Try challenges in 3 different areas', test: (s) => s.interestSpread >= 3 },
  { id: 'hardmode',    emoji: '🔴', label: 'Hard Mode',       desc: 'Complete an advanced challenge',      test: (s) => s.difficultiesDone.includes('advanced') },
];

const STORAGE_KEY = 'whatshouldibuild.v1';

const Store = {
  state: null,

  defaults() {
    return {
      completed: [],        // challenge ids
      bonusDone: 0,         // running count of bonus items ticked on completed
      submitted: {},        // id -> url
      recent: [],           // last N served challenge ids
      streak: 0,
      lastActive: null,     // 'YYYY-MM-DD'
      activeChallenge: null,// currently served challenge id
      checks: {},           // { 'id:required:3': true }
      unlocked: [],         // achievement ids already announced
      prefs: { difficulty: 'beginner', time: '1hour', interests: [] },
    };
  },

  load() {
    const fresh = this.defaults();
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      this.state = raw ? { ...fresh, ...JSON.parse(raw) } : fresh;
    } catch {
      this.state = fresh;
    }
    return this.state;
  },

  save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
    } catch {
      /* storage full or blocked — the app still works for this session */
    }
  },

  today() {
    return new Date().toISOString().slice(0, 10);
  },

  /** Update the daily streak based on last activity. */
  touchStreak() {
    const today = this.today();
    const s = this.state;
    if (s.lastActive === today) return;
    const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    s.streak = s.lastActive === yesterday ? s.streak + 1 : 1;
    s.lastActive = today;
    this.save();
  },

  /** Derived stats used by achievements and the header meters. */
  stats() {
    const s = this.state;
    const done = s.completed
      .map((id) => window.CHALLENGES.find((c) => c.id === id))
      .filter(Boolean);

    const areas = new Set();
    done.forEach((c) => c.interests.forEach((i) => areas.add(i)));

    const difficultiesDone = [...new Set(done.map((c) => c.difficulty))];

    return {
      completed: s.completed,
      bonusDone: s.bonusDone,
      submitted: s.submitted,
      streak: s.streak,
      interestSpread: areas.size,
      difficultiesDone,
      count: done.length,
    };
  },

  level() {
    const count = this.state.completed.length;
    let current = LEVELS[0];
    for (const lvl of LEVELS) if (count >= lvl.min) current = lvl;
    const next = LEVELS.find((l) => l.min > count) || null;
    return { current, next, count };
  },

  /** Returns achievement ids newly unlocked by the current state. */
  checkAchievements() {
    const stats = this.stats();
    const unlocked = [];
    for (const a of ACHIEVEMENTS) {
      if (a.test(stats) && !this.state.unlocked.includes(a.id)) {
        this.state.unlocked.push(a.id);
        unlocked.push(a);
      }
    }
    if (unlocked.length) this.save();
    return unlocked;
  },

  /** Remember recently served challenges so we avoid immediate repeats. */
  rememberServed(id) {
    const s = this.state;
    s.recent = [id, ...s.recent.filter((x) => x !== id)].slice(0, 6);
    s.activeChallenge = id;
    this.save();
  },

  reset() {
    this.state = this.defaults();
    this.save();
  },
};

window.pickChallenge = pickChallenge;
window.explainPick = explainPick;
window.Store = Store;
window.ACHIEVEMENTS = ACHIEVEMENTS;
window.LEVELS = LEVELS;
