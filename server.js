import express from "express";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.disable("x-powered-by");
// Behind a host's proxy (Render, Railway, Fly, Heroku...), trust its X-Forwarded-For so rate limits see real visitor IPs.
app.set("trust proxy", Number(process.env.TRUST_PROXY ?? 1));

app.use((req, res, next) => {
  res.set({
    "Content-Security-Policy":
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self' https://fonts.googleapis.com https://fonts.gstatic.com; manifest-src 'self'; worker-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  });
  next();
});

app.get("/healthz", (req, res) => res.json({ ok: true }));
app.use(express.json({ limit: "64kb" }));
app.use((req, res, next) => { req.body ??= {}; next(); });
app.use(
  express.static(path.join(here, "public"), {
    setHeaders(res, file) {
      // The service worker and manifest must be re-checked on every visit so updates reach installed apps.
      if (file.endsWith("sw.js") || file.endsWith(".webmanifest") || file.endsWith(".html")) res.set("Cache-Control", "no-cache");
    },
  })
);

// ---------- cost protection: every AI call spends from your API key ----------
// Per visitor: AI_CALLS_PER_HOUR (default 30). Whole app: AI_CALLS_PER_DAY (default 1000). In memory; resets on restart.
const PER_HOUR = Number(process.env.AI_CALLS_PER_HOUR ?? 30);
const PER_DAY = Number(process.env.AI_CALLS_PER_DAY ?? 1000);
const visitors = new Map();
let day = { start: Date.now(), count: 0 };
function aiLimit(req, res, next) {
  const now = Date.now();
  if (now - day.start > 86_400_000) day = { start: now, count: 0 };
  const v = visitors.get(req.ip);
  const entry = v && now - v.start < 3_600_000 ? v : { start: now, count: 0 };
  if (entry.count >= PER_HOUR) return res.status(429).json({ error: "You've consulted the council a lot this hour. Please come back a little later." });
  if (day.count >= PER_DAY) return res.status(503).json({ error: "The council has reached today's limit. Please try again tomorrow." });
  entry.count++; day.count++;
  visitors.set(req.ip, entry);
  if (visitors.size > 50_000) visitors.clear();
  next();
}

// The API key is read from the server environment (ANTHROPIC_API_KEY) and never sent to the browser.
const client = new Anthropic();
const MODEL = "claude-opus-5-5";

const PHILOSOPHERS = {
  epictetus: {
    name: "Epictetus",
    school: "Stoicism",
    lens:
      "Stoicism as taught by Epictetus: the dichotomy of control (what is 'up to us' — judgments, choices, desires — vs. what is not — body, property, reputation, outcomes); disturbance comes from our judgments about events, not events themselves; one's roles and relationships (as son, citizen, friend) carry duties; freedom as not being enslaved to externals. Reason from what is within the person's control and how they are judging the situation.",
    works:
      "Enchiridion (Handbook) — cite chapter numbers only if confident, e.g. Enchiridion 1 on the dichotomy of control; Discourses (as recorded by Arrian) — cite book/chapter only if confident, e.g. Discourses 1.1.",
  },
  aristotle: {
    name: "Aristotle",
    school: "Virtue ethics",
    lens:
      "Aristotle's virtue ethics: eudaimonia (flourishing) as the aim of a whole life; virtues of character as a mean between excess and deficiency (e.g. courage between rashness and cowardice); phronesis (practical wisdom) — deliberating well about particulars; habituation — we become what we repeatedly do; friendship and community as part of the good life. Reason about what kind of person this choice expresses and builds, and what flourishing over a whole life would look like.",
    works:
      "Nicomachean Ethics — cite book (and chapter if confident), e.g. Nicomachean Ethics Book II on virtue as a mean, Book III on deliberation and choice, Book VI on practical wisdom, Books VIII–IX on friendship, Book I on eudaimonia; Politics.",
  },
  mill: {
    name: "John Stuart Mill",
    school: "Utilitarianism",
    lens:
      "John Stuart Mill's utilitarianism: actions are right in proportion as they tend to promote happiness for all affected, not only the agent; higher vs. lower pleasures (quality matters, not only quantity); weighing consequences for everyone touched by the choice; individuality and self-development as a component of well-being (On Liberty). Reason by mapping who is affected and how, over what time horizon, and which kinds of happiness are at stake.",
    works:
      "Utilitarianism (1863) — cite chapter if confident, e.g. Chapter II 'What Utilitarianism Is' on the greatest happiness principle and higher pleasures; On Liberty (1859) — e.g. Chapter III 'Of Individuality, as One of the Elements of Well-Being'.",
  },
  sartre: {
    name: "Jean-Paul Sartre",
    school: "Existentialism",
    lens:
      "Sartre's existentialism: existence precedes essence — we are not defined by a fixed nature, we make ourselves through choices; radical freedom and the responsibility that comes with it (anguish); bad faith — denying one's freedom by hiding behind roles, circumstances or others' expectations; in choosing, one chooses an image of what a person should be. Reason about where the person may be pretending they have no choice, and what self they are making by choosing.",
    works:
      "Existentialism Is a Humanism (1946 lecture) — including the example of the student deciding whether to join the Free French or stay with his mother; Being and Nothingness (1943) — e.g. Part One, Chapter 2 'Bad Faith'.",
  },
};

const SHARED_RULES = `You help people think through personal decisions by showing how ideas from specific philosophers might apply.
Rules you must follow:
- Present everything as YOUR interpretation of how the philosopher's ideas might apply. Use phrasing like "Epictetus's ideas suggest…" or "From a Stoic angle…". Never write in the first person as the philosopher. Never present text as a direct quotation, never use quotation marks around words attributed to a philosopher.
- Only cite real, existing works by that philosopher. If you are not confident about a specific chapter/book/section, give only the title of the work.
- Do not tell the user what to decide. Do not recommend an option. Help them think.
- Speak to the user as "you". Plain, warm, concise English. No jargon without a brief gloss.
- If the dilemma involves medical, legal or financial specifics, note briefly that a qualified professional (doctor, lawyer, financial adviser) should be consulted for those specifics.
- SAFETY: If anything the user wrote suggests risk of suicide or self-harm, harm to others, abuse or domestic violence, or another emergency, set "crisis" to true and leave the other fields minimal. Do not apply philosophy in that case.`;

const QuestionsSchema = z.object({
  crisis: z.boolean().describe("True if the text suggests self-harm, suicide, abuse, violence or an emergency."),
  professional_note: z
    .string()
    .describe("If the decision involves medical, legal or financial matters, one sentence recommending a qualified professional. Otherwise empty string."),
  questions: z
    .array(
      z.object({
        question: z.string().describe("A short clarifying question, under 20 words, specific to this dilemma."),
        options: z.array(z.string()).describe("2 to 4 short tappable answers, each under 8 words."),
      })
    )
    .describe("2 or 3 clarifying questions. Empty if crisis."),
});

const CouncilSchema = z.object({
  crisis: z.boolean(),
  professional_note: z.string().describe("One sentence recommending a qualified professional if medical/legal/financial specifics are involved, else empty string."),
  responses: z.array(
    z.object({
      id: z.string().describe("The philosopher id exactly as given."),
      perspective: z
        .string()
        .describe("How this philosopher's ideas might apply to this specific decision. Under 100 words. An interpretation, third person, no quotations."),
      question_to_ask_yourself: z.string().describe("One question for the user to ask themselves, shaped by this philosophy."),
      source_work: z.string().describe("Title of the real work this draws on."),
      source_section: z
        .string()
        .describe("Book/chapter/section if confident it is accurate, otherwise empty string."),
    })
  ),
  where_they_differ: z
    .string()
    .describe("2-4 sentences naming the main real disagreements between the chosen philosophers on this decision. Do not reconcile them or force agreement. Do not recommend an option."),
});

// Cheap local backstop so obvious crisis language never depends on the model.
const CRISIS_PATTERNS = [
  /\bkill(ing)? (my ?self|me)\b/i, /\bsuicid/i, /\bend (it all|my life)\b/i, /\bself[- ]?harm/i,
  /\bcut(ting)? myself\b/i, /\bwant to die\b/i, /\bno reason to live\b/i, /\bhurt (my ?self|someone|him|her|them)\b/i,
  /\b(he|she|they|partner|husband|wife|boyfriend|girlfriend|parent) (hits|beats|chokes|abuses) me\b/i,
  /\babus(e|ed|ive|ing)\b/i, /\bdomestic violence\b/i, /\boverdos/i, /\b(i'?m|i am|feel) (not safe|in danger)\b/i,
];
const looksLikeCrisis = (...texts) => texts.some((t) => t && CRISIS_PATTERNS.some((re) => re.test(t)));

const clean = (s, max) => String(s ?? "").slice(0, max).trim();

async function ask(schema, system, user, effort) {
  const response = await client.beta.messages.parse({
    model: MODEL,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort, format: betaZodOutputFormat(schema) },
    system,
    messages: [{ role: "user", content: user }],
  });
  if (response.stop_reason === "refusal") return { refused: true };
  if (!response.parsed_output) throw new Error(`Unparsed response (stop_reason=${response.stop_reason})`);
  return response.parsed_output;
}

function handleError(res, err) {
  console.error(err);
  if (err instanceof Anthropic.AuthenticationError) return res.status(500).json({ error: "The server's AI key is missing or invalid." });
  if (err instanceof Anthropic.RateLimitError) return res.status(429).json({ error: "The council is busy. Please try again in a moment." });
  if (err instanceof Anthropic.APIError) return res.status(502).json({ error: "The AI service had a problem. Please try again." });
  return res.status(500).json({ error: "Something went wrong. Please try again." });
}

app.post("/api/questions", aiLimit, async (req, res) => {
  const dilemma = clean(req.body.dilemma, 2000);
  const ids = (req.body.philosophers || []).filter((id) => PHILOSOPHERS[id]);
  if (!dilemma) return res.status(400).json({ error: "Please describe your decision." });
  if (looksLikeCrisis(dilemma)) return res.json({ crisis: true });
  try {
    const out = await ask(
      QuestionsSchema,
      SHARED_RULES,
      `The user is deciding: <dilemma>${dilemma}</dilemma>
The council will be: ${ids.map((id) => `${PHILOSOPHERS[id].name} (${PHILOSOPHERS[id].school})`).join(", ")}.
Write 2-3 short clarifying questions whose answers would most change how these philosophies apply (e.g. what is at stake, who else is affected, what feels out of their control, what they fear). Each question gets 2-4 tappable short answers. Be specific to this dilemma, not generic.`,
      "low"
    );
    if (out.refused) return res.json({ crisis: false, refused: true });
    res.json({ ...out, questions: out.questions.slice(0, 3) });
  } catch (err) {
    handleError(res, err);
  }
});

app.post("/api/council", aiLimit, async (req, res) => {
  const dilemma = clean(req.body.dilemma, 2000);
  const ids = [...new Set((req.body.philosophers || []).filter((id) => PHILOSOPHERS[id]))];
  const answers = (req.body.answers || []).slice(0, 3).map((a) => ({ q: clean(a.question, 300), a: clean(a.answer, 600) }));
  if (!dilemma || ids.length < 2) return res.status(400).json({ error: "Describe your decision and choose at least two philosophers." });
  if (looksLikeCrisis(dilemma, ...answers.map((a) => a.a))) return res.json({ crisis: true });

  const council = ids
    .map((id) => `<philosopher id="${id}" name="${PHILOSOPHERS[id].name}" school="${PHILOSOPHERS[id].school}">
How to reason: ${PHILOSOPHERS[id].lens}
Real works you may cite: ${PHILOSOPHERS[id].works}
</philosopher>`)
    .join("\n");

  try {
    const out = await ask(
      CouncilSchema,
      SHARED_RULES +
        `
- Each philosopher must reason in their OWN distinct way (use the "How to reason" notes). They should notice different things and may pull in different directions. Do not make them converge or agree; real tension is useful to the user.
- Return exactly one response per philosopher, in the order given, using their id.`,
      `The user's decision: <dilemma>${dilemma}</dilemma>
Their answers to clarifying questions:
${answers.map((a) => `- ${a.q} → ${a.a || "(no answer)"}`).join("\n") || "(none)"}

The council:
${council}`,
      "medium"
    );
    if (out.refused) return res.status(502).json({ error: "The council couldn't respond to this one. Try rephrasing your decision." });
    const responses = ids
      .map((id) => out.responses.find((r) => r.id === id))
      .filter(Boolean)
      .map((r) => ({ ...r, name: PHILOSOPHERS[r.id].name, school: PHILOSOPHERS[r.id].school }));
    res.json({ ...out, responses });
  } catch (err) {
    handleError(res, err);
  }
});

app.post("/api/screen", (req, res) => {
  res.json({ crisis: looksLikeCrisis(clean(req.body.text, 4000)) });
});

const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`Philosopher Council on http://localhost:${port}`));
