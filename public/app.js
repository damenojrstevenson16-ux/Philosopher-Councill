const PHILOSOPHERS = [
  { id: "epictetus", glyph: "Ε", name: "Epictetus", school: "Stoicism", blurb: "Focus on what's in your control and how you're judging the situation." },
  { id: "aristotle", glyph: "Α", name: "Aristotle", school: "Virtue ethics", blurb: "What kind of person does this choice make you, and does it help you flourish?" },
  { id: "mill", glyph: "Μ", name: "John Stuart Mill", school: "Utilitarianism", blurb: "Weigh the consequences for everyone affected, including you." },
  { id: "sartre", glyph: "Σ", name: "Jean-Paul Sartre", school: "Existentialism", blurb: "You are free and responsible. Where might you be pretending you have no choice?" },
];
const EXAMPLE = "Should I quit my job to start my own thing?";
const JOURNAL_KEY = "pc-journal-v1";

const app = document.getElementById("app");
let state = freshState();

function freshState() {
  return { dilemma: "", selected: [], fromQuiz: false, questions: [], answers: {}, professionalNote: "", result: null };
}

// ---------- helpers ----------
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

let viewId = 0;
function render(html) {
  viewId++;
  speech.stop();
  app.innerHTML = html;
  window.scrollTo(0, 0);
  app.focus({ preventScroll: true });
}

async function post(url, body) {
  let res;
  try {
    res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  } catch {
    throw new Error(navigator.onLine === false
      ? "You're offline. The council needs a connection, but your journal and the Oracle still work."
      : "Couldn't reach the council. Check your connection and try again.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Something went wrong. Please try again.");
  return data;
}

function loadJournal() {
  try { return JSON.parse(localStorage.getItem(JOURNAL_KEY)) || []; } catch { return []; }
}
function saveJournal(entries) {
  try { localStorage.setItem(JOURNAL_KEY, JSON.stringify(entries)); return true; } catch { return false; }
}


// ---------- read aloud ----------
// Claude's voices where the viewer offers them; otherwise the device's own speech. The narrator reads the
// interpretations (which are written in the third person); it does not speak as the philosopher.
const VOICE_FOR = { epictetus: "rounded", aristotle: "buttery", mill: "glassy", sartre: "airy" };
const NARRATOR = "buttery";
const PACE = 0.88; // a little slower than normal, for a measured, reflective delivery
const ICON_PLAY = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 6h3l4-3v10L5 10H2z"/><path d="M11 5.5a3.5 3.5 0 0 1 0 5" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>';
const ICON_STOP = '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3.5" y="3.5" width="9" height="9" rx="1"/></svg>';

const speech = {
  kind: null,      // "claude" | "browser" | null (no read-aloud here)
  tts: null,
  playing: null,   // key of the button that is reading
  token: 0,

  async init() {
    try {
      if (window.claude?.use) {
        const tts = await window.claude.use("tts");
        if (tts) { this.tts = tts; this.kind = "claude"; return this.sync(); }
      }
    } catch { /* fall through to the device's voice */ }
    if ("speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined") this.kind = "browser";
    this.sync();
  },

  // lines: [{ text, voice }]
  async play(key, lines) {
    if (this.playing === key) return this.stop();
    this.stop();
    const token = ++this.token;
    this.playing = key;
    this.sync();
    const done = () => { if (this.token === token) { this.playing = null; this.sync(); } };
    if (this.kind === "claude") {
      try {
        await this.tts.speak(lines.map((l) => ({ text: l.text.slice(0, 2000), voice: l.voice, rate: PACE, language: "en" })));
      } catch (e) {
        if (e?.code === "not_granted") { this.kind = null; }
      }
      return done();
    }
    if (this.kind === "browser") {
      const synth = window.speechSynthesis;
      const voices = synth.getVoices();
      const voice = voices.find((v) => /en-GB/i.test(v.lang) && /daniel|arthur|male|george|oliver/i.test(v.name))
        || voices.find((v) => /en-GB/i.test(v.lang)) || voices.find((v) => /^en/i.test(v.lang)) || null;
      lines.forEach((l, i) => {
        const u = new SpeechSynthesisUtterance(l.text);
        if (voice) u.voice = voice;
        u.rate = PACE; u.pitch = 0.8;
        if (i === lines.length - 1) { u.onend = done; u.onerror = done; }
        synth.speak(u);
      });
    }
  },

  stop() {
    this.token++;
    if (this.playing === null) return;
    this.playing = null;
    if (this.kind === "claude") this.tts.stop().catch(() => {});
    if (this.kind === "browser") window.speechSynthesis.cancel();
    this.sync();
  },

  // Show, hide and relabel every read-aloud button on the page.
  sync() {
    document.querySelectorAll(".listen").forEach((b) => {
      b.hidden = !this.kind;
      const on = this.playing === b.dataset.key;
      b.setAttribute("aria-pressed", on);
      b.innerHTML = `${on ? ICON_STOP : ICON_PLAY}<span>${on ? "Stop" : esc(b.dataset.label)}</span>`;
    });
  },
};
speech.init();

function councilLines(p) {
  return [{ text: `${p.name}. ${p.perspective} Ask yourself: ${p.question_to_ask_yourself}`, voice: VOICE_FOR[p.id] || NARRATOR }];
}

const loadingView = (msg) => `<div class="loading" role="status" aria-live="polite"><div class="dots"><i></i><i></i><i></i></div><p class="muted">${esc(msg)}</p></div>`;

// ---------- crisis ----------
function showCrisis() {
  render(`
    <h1>You don't have to work through this alone</h1>
    <p>What you wrote sounds like it might involve your safety or someone else's. That deserves real support from a person, not philosophy. Please reach out to one of these:</p>
    <ul class="help-list">
      <li><strong>In immediate danger?</strong> Call your local emergency number (911 in the US and Canada, 999 in the UK, 112 in the EU).</li>
      <li><strong>988 Suicide &amp; Crisis Lifeline (US):</strong> call or text <a href="tel:988">988</a>, or chat at <a href="https://988lifeline.org" target="_blank" rel="noopener">988lifeline.org</a>.</li>
      <li><strong>Crisis Text Line (US):</strong> text HOME to <a href="sms:741741">741741</a>.</li>
      <li><strong>Samaritans (UK &amp; Ireland):</strong> call <a href="tel:116123">116 123</a>, free and any time.</li>
      <li><strong>National Domestic Violence Hotline (US):</strong> <a href="tel:18007997233">1-800-799-7233</a>, or text START to 88788.</li>
      <li><strong>Anywhere else:</strong> find a free, confidential helpline in your country at <a href="https://findahelpline.com" target="_blank" rel="noopener">findahelpline.com</a>.</li>
    </ul>
    <p class="muted">If you can, tell someone you trust how you're feeling right now.</p>
    <div class="actions"><button class="btn ghost" data-nav="home">Back to start</button></div>
  `);
}

// ---------- 1. home ----------
function showHome() {
  render(`
    <div class="step">Step 1 of 4</div>
    <h1>What are you trying to decide?</h1>
    <p class="muted">Describe the decision in your own words. The council will help you think it through. It won't decide for you.</p>
    <textarea id="dilemma" aria-label="Your decision" maxlength="2000" placeholder="e.g. ${esc(EXAMPLE)}">${esc(state.dilemma)}</textarea>
    <p class="small muted" style="margin-top:8px">Example: <button class="example" id="useExample">${esc(EXAMPLE)}</button></p>
    <div class="actions"><button class="btn block" id="next" ${state.dilemma.trim() ? "" : "disabled"}>Choose your council</button></div>
    ${state.fromQuiz && state.selected.length ? `<p class="small muted" style="margin-top:12px">Council from your quiz: ${state.selected.map((id) => PHILOSOPHERS.find((p) => p.id === id).name).join(" + ")}. You can change it on the next step.</p>` : ""}
    <button class="card preview" data-nav="quiz">
      <span class="icon" aria-hidden="true">Δ</span>
      <span>
        <span class="tag" style="margin:0 0 4px">Consult the Oracle · 2 min</span>
        <span class="ptitle">Which philosopher thinks like you?</span>
        <span class="small muted">Answer 8 quick questions to find the philosopher you agree with most.</span>
      </span>
      <span class="arrow" aria-hidden="true">→</span>
    </button>
  `);
  const ta = document.getElementById("dilemma");
  const next = document.getElementById("next");
  ta.addEventListener("input", () => { state.dilemma = ta.value; next.disabled = !ta.value.trim(); });
  document.getElementById("useExample").onclick = () => { ta.value = state.dilemma = EXAMPLE; next.disabled = false; ta.focus(); };
  next.onclick = () => showCouncil();
}

// ---------- 2. choose council ----------
function showCouncil() {
  render(`
    <div class="step">Step 2 of 4</div>
    <h1>Choose your council</h1>
    <p class="muted">Pick at least two. Different philosophies notice different things.</p>
    <div class="choices">
      ${PHILOSOPHERS.map((p) => `
        <button class="choice" data-id="${p.id}" aria-pressed="${state.selected.includes(p.id)}">
          <span class="medallion" aria-hidden="true">${p.glyph}</span>
          <span><strong>${p.name}</strong><span class="tag">${p.school}</span><br><span class="small muted">${p.blurb}</span></span>
        </button>`).join("")}
    </div>
    <div class="actions">
      <button class="btn ghost" id="back">Back</button>
      <button class="btn" id="next">Continue</button>
    </div>
    <div id="err"></div>
  `);
  const next = document.getElementById("next");
  const sync = () => { next.disabled = state.selected.length < 2; next.textContent = state.selected.length < 2 ? `Pick ${2 - state.selected.length} more` : "Continue"; };
  sync();
  app.querySelectorAll(".choice").forEach((b) => b.onclick = () => {
    const id = b.dataset.id;
    state.selected = state.selected.includes(id) ? state.selected.filter((x) => x !== id) : [...state.selected, id];
    state.fromQuiz = false;
    b.setAttribute("aria-pressed", state.selected.includes(id));
    sync();
  });
  document.getElementById("back").onclick = showHome;
  next.onclick = fetchQuestions;
}

// ---------- 3. clarifying questions ----------
async function fetchQuestions() {
  render(loadingView("Thinking of a few questions…"));
  const myView = viewId;
  try {
    const data = await post("/api/questions", { dilemma: state.dilemma, philosophers: state.selected });
    if (myView !== viewId) return;
    if (data.crisis) return showCrisis();
    state.questions = data.questions || [];
    state.professionalNote = data.professional_note || "";
    state.answers = {};
    if (!state.questions.length) return fetchCouncil();
    showQuestions();
  } catch (e) {
    if (myView !== viewId) return;
    showCouncil();
    document.getElementById("err").innerHTML = `<div class="error">${esc(e.message)}</div>`;
  }
}

function showQuestions() {
  render(`
    <div class="step">Step 3 of 4</div>
    <h1>A few questions first</h1>
    <p class="muted">Tap an answer or write your own. You can skip any of them.</p>
    ${state.questions.map((q, i) => `
      <div class="qblock" data-i="${i}">
        <h3 id="q${i}">${esc(q.question)}</h3>
        <div class="chips" role="group" aria-labelledby="q${i}">
          ${q.options.map((o) => `<button class="chip" aria-pressed="false" data-val="${esc(o)}">${esc(o)}</button>`).join("")}
        </div>
        <input type="text" maxlength="600" placeholder="Or in your own words…" aria-label="Your own answer to: ${esc(q.question)}" />
      </div>`).join("")}
    <div class="actions">
      <button class="btn ghost" id="back">Back</button>
      <button class="btn" id="next">Convene the council</button>
    </div>
  `);
  app.querySelectorAll(".qblock").forEach((blk) => {
    const i = +blk.dataset.i;
    const input = blk.querySelector("input");
    blk.querySelectorAll(".chip").forEach((chip) => chip.onclick = () => {
      const on = chip.getAttribute("aria-pressed") !== "true";
      blk.querySelectorAll(".chip").forEach((c) => c.setAttribute("aria-pressed", "false"));
      chip.setAttribute("aria-pressed", on);
      if (on) input.value = "";
      state.answers[i] = on ? chip.dataset.val : "";
    });
    input.oninput = () => {
      blk.querySelectorAll(".chip").forEach((c) => c.setAttribute("aria-pressed", "false"));
      state.answers[i] = input.value;
    };
  });
  document.getElementById("back").onclick = showCouncil;
  document.getElementById("next").onclick = fetchCouncil;
}

// ---------- 4. council ----------
async function fetchCouncil() {
  render(loadingView("The council deliberates…"));
  const myView = viewId;
  try {
    const answers = state.questions.map((q, i) => ({ question: q.question, answer: state.answers[i] || "" }));
    const data = await post("/api/council", { dilemma: state.dilemma, philosophers: state.selected, answers });
    if (myView !== viewId) return;
    if (data.crisis) return showCrisis();
    state.result = data;
    showResults();
  } catch (e) {
    if (myView !== viewId) return;
    render(`<div class="error">${esc(e.message)}</div><div class="actions"><button class="btn" id="retry">Try again</button></div>`);
    document.getElementById("retry").onclick = fetchCouncil;
  }
}

function showResults() {
  const r = state.result;
  const note = r.professional_note || state.professionalNote;
  render(`
    <div class="step">Step 4 of 4</div>
    <h1>Your council</h1>
    <p class="muted small">“${esc(state.dilemma)}”</p>
    <p class="small muted">Each card is an interpretation of how these ideas might apply. None of it is a quotation.</p>
    ${note ? `<div class="note">${esc(note)}</div>` : ""}
    <div class="listen-all"><button class="listen" data-key="all" data-label="Hear the whole council" hidden></button></div>
    ${r.responses.map((p, i) => `
      <article class="card">
        <div class="card-head">
          <span class="medallion" aria-hidden="true">${nameGlyph(p.id)}</span>
          <div><h2>${esc(p.name)}</h2><span class="school">${esc(p.school)}</span></div>
        </div>
        <p>${esc(p.perspective)}</p>
        <div class="ask"><span>Ask yourself</span>${esc(p.question_to_ask_yourself)}</div>
        <div class="card-tools">
          <button class="source-btn" aria-expanded="false" aria-controls="src${i}">Show source</button>
          <button class="listen" data-key="p${i}" data-label="Listen" hidden></button>
        </div>
        <div class="source" id="src${i}" hidden>Draws on <em>${esc(p.source_work)}</em>${p.source_section ? `, ${esc(p.source_section)}` : ""}.</div>
      </article>`).join("")}
    <section class="card differ">
      <h2>Where they differ</h2>
      <p>${esc(r.where_they_differ)}</p>
      <div class="card-tools"><button class="listen" data-key="differ" data-label="Listen" hidden></button></div>
    </section>
    <section class="card">
      <h2>Where are you leaning?</h2>
      <p class="muted small">Write down where you're leaning and why. You can come back to it later in your journal.</p>
      <textarea id="leaning" maxlength="2000" placeholder="Right now I'm leaning toward…"></textarea>
      <div class="actions"><button class="btn block" id="save">Save to journal</button></div>
      <div id="saveMsg"></div>
    </section>
  `);
  app.querySelectorAll(".source-btn").forEach((b) => b.onclick = () => {
    const el = document.getElementById(b.getAttribute("aria-controls"));
    el.hidden = !el.hidden;
    b.setAttribute("aria-expanded", !el.hidden);
    b.textContent = el.hidden ? "Show source" : "Hide source";
  });
  app.querySelectorAll(".listen").forEach((b) => b.onclick = () => {
    const key = b.dataset.key;
    const differ = { text: `Where they differ. ${r.where_they_differ}`, voice: NARRATOR };
    if (key === "all") speech.play(key, [...r.responses.flatMap(councilLines), differ]);
    else if (key === "differ") speech.play(key, [differ]);
    else speech.play(key, councilLines(r.responses[+key.slice(1)]));
  });
  speech.sync();
  document.getElementById("save").onclick = saveEntry;
}

function nameGlyph(id) { return PHILOSOPHERS.find((p) => p.id === id)?.glyph || "Φ"; }

async function saveEntry() {
  const leaning = document.getElementById("leaning").value.trim();
  const msg = document.getElementById("saveMsg");
  if (!leaning) { msg.innerHTML = `<div class="error">Write a line or two about where you're leaning first.</div>`; return; }
  const myView = viewId;
  const saveBtn = document.getElementById("save");
  saveBtn.disabled = true;
  try {
    const { crisis } = await post("/api/screen", { text: leaning });
    if (myView !== viewId) return;
    if (crisis) return showCrisis();
  } catch { /* screening is best-effort; still save */ }
  if (myView !== viewId) return;
  const r = state.result;
  const entries = loadJournal();
  entries.unshift({
    id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
    createdAt: new Date().toISOString(),
    dilemma: state.dilemma,
    council: r.responses.map((p) => ({ name: p.name, school: p.school, perspective: p.perspective, question: p.question_to_ask_yourself, source: p.source_work + (p.source_section ? `, ${p.source_section}` : "") })),
    differ: r.where_they_differ,
    leaning,
    decided: false,
    outcome: "",
  });
  if (!saveJournal(entries)) { msg.innerHTML = `<div class="error">Couldn't save. Your browser may be blocking storage (private mode?).</div>`; return; }
  state = freshState();
  showJournal("Saved to your journal.");
}

// ---------- journal ----------
function showJournal(flash) {
  const entries = loadJournal();
  const fmt = (iso) => new Date(iso).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
  render(`
    <h1>Decision journal</h1>
    <p class="muted small">Saved on this device only.</p>
    ${flash ? `<div class="note" role="status">${esc(flash)}</div>` : ""}
    ${entries.length ? entries.map((e) => `
      <article class="card entry" data-id="${e.id}">
        <div class="meta"><span>${fmt(e.createdAt)}</span><span class="badge ${e.decided ? "done" : ""}">${e.decided ? "Decided" : "Still thinking"}</span></div>
        <h3>${esc(e.dilemma)}</h3>
        <div class="label">Where I was leaning</div>
        <p>${esc(e.leaning)}</p>
        <details>
          <summary>What the council said</summary>
          ${e.council.map((c) => `<p class="small"><strong>${esc(c.name)}</strong> (${esc(c.school)}): ${esc(c.perspective)}<br><em>Ask yourself: ${esc(c.question)}</em><br><span class="muted">Source: ${esc(c.source)}</span></p>`).join("")}
          <p class="small"><strong>Where they differ:</strong> ${esc(e.differ)}</p>
        </details>
        ${e.decided ? `
          <div class="label">How it turned out</div>
          <textarea class="outcome" maxlength="2000" placeholder="What did you decide, and how did it go?">${esc(e.outcome)}</textarea>
          <div class="actions">
            <button class="btn save-outcome">Save outcome</button>
            <button class="btn ghost undecide">Mark undecided</button>
          </div>` : `
          <div class="actions"><button class="btn ghost decide">Mark as decided</button></div>`}
      </article>`).join("") : `
      <div class="empty"><p class="muted">No decisions saved yet.</p><button class="btn" data-nav="home">Think through a decision</button></div>`}
    ${entries.length ? `<div class="actions"><button class="btn block" data-nav="home">New decision</button></div>` : ""}
  `);
  const update = (id, patch, flashMsg) => {
    const list = loadJournal().map((e) => (e.id === id ? { ...e, ...patch } : e));
    saveJournal(list);
    showJournal(flashMsg);
  };
  app.querySelectorAll(".entry").forEach((card) => {
    const id = card.dataset.id;
    card.querySelector(".decide")?.addEventListener("click", () => update(id, { decided: true }, "Marked as decided. Add how it turned out whenever you're ready."));
    card.querySelector(".undecide")?.addEventListener("click", () => update(id, { decided: false }));
    card.querySelector(".save-outcome")?.addEventListener("click", () => update(id, { outcome: card.querySelector(".outcome").value.trim() }, "Outcome saved."));
  });
}


// ---------- preview quiz ----------
// Each option gives points to one philosopher. Options are shuffled so the order doesn't give away the mapping.
const QUIZ = [
  { q: "A plan you worked hard on falls apart. What's your first instinct?", a: [
    ["Remind myself the outcome was never fully in my hands, and focus on how I respond.", "epictetus"],
    ["Ask what a sensible, balanced person would do next, then practise doing it.", "aristotle"],
    ["Work out who is affected now and which next step does the most good.", "mill"],
    ["See it as a chance to choose again who I want to be.", "sartre"] ] },
  { q: "What makes a life go well?", a: [
    ["Inner freedom: not being shaken by things I can't control.", "epictetus"],
    ["Flourishing: building good character and using my abilities well, among friends.", "aristotle"],
    ["Happiness, especially the deeper kinds, for me and the people around me.", "mill"],
    ["Living authentically: owning my choices instead of following a script.", "sartre"] ] },
  { q: "When a choice is hard, what do you trust most?", a: [
    ["My judgment about what is actually up to me.", "epictetus"],
    ["Practical wisdom I've built up through experience and habit.", "aristotle"],
    ["A clear-eyed look at the likely consequences.", "mill"],
    ["My own commitment. No rulebook can decide for me.", "sartre"] ] },
  { q: "Someone says, \"I had no choice.\" You think…", a: [
    ["Maybe true about events, but never about how they took them.", "epictetus"],
    ["Circumstances matter, but character shapes what we do with them.", "aristotle"],
    ["Sometimes fair. Constraints are real, so compare the options they actually had.", "mill"],
    ["Usually an excuse. Even not choosing is a choice.", "sartre"] ] },
  { q: "How do you see your roles, like family member, employee or friend?", a: [
    ["They come with duties I should do well, whatever others do.", "epictetus"],
    ["Relationships and community are part of what a good life is.", "aristotle"],
    ["Duties matter because of how they affect people's well-being.", "mill"],
    ["They aren't who I am, and I shouldn't hide behind them.", "sartre"] ] },
  { q: "How do you think about success and ambition?", a: [
    ["Reputation and money aren't in my control, so I don't stake my peace on them.", "epictetus"],
    ["Aim for excellence, steering between recklessness and timidity.", "aristotle"],
    ["Worth pursuing if it adds to overall happiness, not just mine.", "mill"],
    ["Success means whatever I commit to making it mean.", "sartre"] ] },
  { q: "What about strong emotions like fear or anger?", a: [
    ["They come from my judgments, so I examine the judgment.", "epictetus"],
    ["Feel them at the right time, toward the right people, in the right amount.", "aristotle"],
    ["They count, but they shouldn't override a fair weighing of everyone's interests.", "mill"],
    ["Anxiety is often just the honest feeling of being free.", "sartre"] ] },
  { q: "A friend is at a crossroads. What would you most likely tell them?", a: [
    ["Focus on what you can control and let go of the rest.", "epictetus"],
    ["Which path helps you become the person you want to be over a lifetime?", "aristotle"],
    ["Which option does the most good for everyone involved?", "mill"],
    ["No one can choose for you, and that's what makes it yours.", "sartre"] ] },
];
const PROFILES = {
  epictetus: "You tend to separate what's in your control from what isn't, and look for steadiness in your own judgments rather than in outcomes.",
  aristotle: "You think in terms of character and the long game: what habits a choice builds and whether it helps you flourish alongside others.",
  mill: "You look outward at consequences and weigh how a choice affects everyone's well-being, giving weight to deeper kinds of happiness.",
  sartre: "You put freedom and responsibility first, and you're suspicious of \"I had no choice\". Who you are is something you make by choosing.",
};
let quiz = null;
function shuffle(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

function startQuiz() {
  const keys = "ΑΒΓΔ";
  quiz = {
    i: 0,
    picks: [],
    items: QUIZ.map((item) => ({ q: item.q, a: shuffle(item.a).map(([text, id], k) => ({ text, id, key: keys[k] })) })),
  };
  showQuizQuestion();
}

function showQuizQuestion() {
  const { i, items, picks } = quiz;
  const item = items[i];
  const pct = Math.round((i / items.length) * 100);
  render(`
    <div class="step">The Oracle</div>
    <div class="progress" aria-label="Question ${i + 1} of ${items.length}">
      <div class="track"><div class="fill" style="width:${pct}%"></div></div>
      <span class="count">${String(i + 1).padStart(2, "0")} / ${String(items.length).padStart(2, "0")}</span>
    </div>
    <h2 id="qq">${esc(item.q)}</h2>
    <div class="options" role="group" aria-labelledby="qq">
      ${item.a.map((o, k) => `<button class="option" data-k="${k}" aria-pressed="${picks[i] === k}"><span class="key">${o.key}</span><span>${esc(o.text)}</span></button>`).join("")}
    </div>
    <div class="actions">
      <button class="btn ghost" id="qback">${i === 0 ? "Exit" : "Back"}</button>
    </div>
  `);
  let locked = false;
  app.querySelectorAll(".option").forEach((b) => b.onclick = () => {
    if (locked) return;
    locked = true;
    quiz.picks[i] = +b.dataset.k;
    b.setAttribute("aria-pressed", "true");
    const myView = viewId;
    setTimeout(() => {
      if (myView !== viewId) return;
      if (quiz.i < quiz.items.length - 1) { quiz.i++; showQuizQuestion(); } else showQuizResult();
    }, 180);
  });
  document.getElementById("qback").onclick = () => { if (i === 0) showHome(); else { quiz.i--; showQuizQuestion(); } };
}

function showQuizResult() {
  const scores = Object.fromEntries(PHILOSOPHERS.map((p) => [p.id, 0]));
  quiz.items.forEach((item, i) => { scores[item.a[quiz.picks[i]].id]++; });
  const total = quiz.items.length;
  const ranked = [...PHILOSOPHERS].sort((a, b) => scores[b.id] - scores[a.id]);
  const best = scores[ranked[0].id];
  const tied = ranked.filter((p) => scores[p.id] === best);
  const top = ranked[0];
  const pct = (id) => Math.round((scores[id] / total) * 100);
  render(`
    <div class="step">Your result</div>
    <section class="card match">
      <span class="tag">${tied.length > 1 ? "It's a tie" : "Closest match"}</span>
      <div style="display:flex;justify-content:center;gap:10px">${tied.map((p) => `<span class="medallion" aria-hidden="true">${p.glyph}</span>`).join("")}</div>
      <h1>${tied.map((p) => esc(p.name)).join(" & ")}</h1>
      <p class="muted small" style="margin-top:-4px">${tied.map((p) => esc(p.school)).join(" · ")}</p>
      <div class="pct grad">${pct(top.id)}%</div>
      <p class="small muted">of your answers line up with ${tied.length > 1 ? "each of them" : "this way of thinking"}.</p>
      ${tied.map((p) => `<p>${esc(PROFILES[p.id])}</p>`).join("")}
    </section>
    <section class="card">
      <h3>Full breakdown</h3>
      <div class="bars">
        ${ranked.map((p) => `
          <div class="bar-row ${scores[p.id] === best ? "top" : ""}">
            <span>${esc(p.name)} <span class="muted small">· ${esc(p.school)}</span></span>
            <span class="num">${scores[p.id]}/${total}</span>
            <div class="bar" role="img" aria-label="${pct(p.id)} percent"><i style="width:${pct(p.id)}%"></i></div>
          </div>`).join("")}
      </div>
    </section>
    <p class="small muted">This is a light preview of how you tend to reason, not a test. Hearing from the philosophers you agree with <em>least</em> can be just as useful.</p>
    <div class="actions">
      <button class="btn block" id="useCouncil">Use ${esc(ranked[0].name.split(" ").pop())} + ${esc(ranked[1].name.split(" ").pop())} as my council</button>
      <button class="btn ghost" id="retake">Retake quiz</button>
    </div>
  `);
  document.getElementById("useCouncil").onclick = () => {
    const keepDilemma = state.dilemma;
    state = freshState();
    state.dilemma = keepDilemma;
    state.selected = [ranked[0].id, ranked[1].id];
    state.fromQuiz = true;
    showHome();
  };
  document.getElementById("retake").onclick = startQuiz;
}

// ---------- nav ----------
document.addEventListener("click", (e) => {
  const nav = e.target.closest("[data-nav]");
  if (!nav) return;
  if (nav.dataset.nav === "home") { state = freshState(); showHome(); }
  if (nav.dataset.nav === "journal") showJournal();
  if (nav.dataset.nav === "quiz") startQuiz();
});

// ---------- installable app (standalone web version only; the Claude artifact has its own runtime) ----------
if (!window.claude && "serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
  window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}));
  const installBox = document.getElementById("install");
  const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  if (installBox && !standalone) {
    window.addEventListener("beforeinstallprompt", (e) => {
      e.preventDefault();
      installBox.innerHTML = `<button class="btn ghost" id="installBtn">Install the app</button>`;
      installBox.hidden = false;
      document.getElementById("installBtn").onclick = async () => {
        installBox.hidden = true;
        e.prompt();
        await e.userChoice.catch(() => {});
      };
    });
    if (/iphone|ipad|ipod/i.test(navigator.userAgent)) {
      installBox.innerHTML = `<p class="small">To install, tap <strong>Share</strong>, then <strong>Add to Home Screen</strong>.</p>`;
      installBox.hidden = false;
    }
  }
}

showHome();
