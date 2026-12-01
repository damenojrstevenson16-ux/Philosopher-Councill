# Philosopher Council

Think through a personal decision with Epictetus, Aristotle, John Stuart Mill and Jean-Paul Sartre. The app asks a few clarifying questions, shows how each philosopher's ideas might apply, can read them aloud, and keeps a decision journal. It also includes "the Oracle", a quiz that finds the philosopher you agree with most.

This is an installable web app. People open your link in a phone or desktop browser and add it to their home screen, and it then opens full-screen like a native app. The journal and the Oracle also work offline.

## What you need

- An Anthropic API key from https://console.anthropic.com. Every council session is paid from this key.
- A host that runs Node.js 22.9 or newer, or Docker. Render, Railway and Fly.io all work. Use HTTPS: the install button and offline mode need it, and these hosts provide it automatically.

## Deploy (Render, from GitHub)

1. Put this folder in a GitHub repository. Leave out `node_modules` and `.env`; `.gitignore` already does this.
2. In Render, choose **New → Web Service** and pick the repository.
3. Set **Build command** to `npm ci` and **Start command** to `node server.js`.
4. Under **Environment**, add `ANTHROPIC_API_KEY` as a secret.
5. Deploy, open the URL, then on your phone:
   - **iPhone (Safari):** Share → Add to Home Screen.
   - **Android (Chrome):** tap **Install the app** at the bottom of the page, or use the ⋮ menu → Install app.

Railway and Fly.io work the same way. With Docker, build the image from the included `Dockerfile` and pass the key at runtime:

```bash
docker build -t philosopher-council .
docker run -p 3000:3000 -e ANTHROPIC_API_KEY=sk-ant-... philosopher-council
```

## Run on your own computer

```bash
npm install
cp .env.example .env      # put your key in ANTHROPIC_API_KEY
npm start                 # http://localhost:3000
```

## Settings (environment variables)

| Variable | Default | What it does |
|---|---|---|
| `ANTHROPIC_API_KEY` | (required) | Your API key. Only the server reads it; it never reaches the browser. |
| `PORT` | `3000` | Port to listen on. Most hosts set this for you. |
| `AI_CALLS_PER_HOUR` | `30` | AI calls one visitor can make per hour. One full decision uses 2. |
| `AI_CALLS_PER_DAY` | `1000` | AI calls for the whole app per day, a ceiling on your bill. |
| `TRUST_PROXY` | `1` | Proxy hops in front of the app, so limits see real visitor IPs. Set `0` if nothing sits in front of it. |

The limits are kept in memory and reset when the server restarts. To cap spending firmly, also set a monthly spend limit in the Anthropic Console.

## How it works

- `server.js` is the Express server. Its two AI calls use Claude (`claude-opus-5-5`) with structured output. A keyword check runs first, and the model also flags crisis wording; either one sends the user to help resources instead of the philosophers.
- `public/` holds the app: `app.js`, `styles.css`, the manifest, the service worker (`sw.js`) and icons. The journal is stored in each user's own browser (`localStorage`), so entries stay on that device.
- Read aloud uses the device's own text-to-speech voice.
- `artifact/` builds the version published inside Claude: `npm run build:artifact`. That version calls Claude with each viewer's own account and doesn't use this server.
