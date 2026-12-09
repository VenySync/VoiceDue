# VoiceDuo: two AIs talking (laptop and phone)

This is a real-time voice show for workshops:

- The **laptop** is Speaker A. It has its own AI and its own voice.
- The **phone** is Speaker B. It also has its own AI and voice.
- The two AIs talk to each other in turns, on any topic you choose.
- If someone in the audience asks a question out loud, the device closest to them hears it and its AI answers. After that, the two AIs go back to their conversation.
- You can set the language to **English**, **Tamil** or **Tanglish**.

```
 Laptop (Chrome)                 Backend (Node + Socket.IO)               Phone (Chrome)
 ┌───────────────┐   socket.io   ┌──────────────────────────┐  socket.io  ┌───────────────┐
 │ Speaker A     │◄─────────────►│ Room / turn manager      │◄───────────►│ Speaker B     │
 │ mic → STT ────┼── question ──►│ decides WHO speaks       │◄── question─┼── STT ← mic   │
 │ TTS ◄─────────┼── "speak" ────│ calls AI (Groq/Gemini)   │── "speak" ──┼─────► TTS     │
 └───────────────┘               │ echo + duplicate filter  │             └───────────────┘
                                 │ optional MySQL history   │
                                 └──────────────────────────┘
```

---

## How it works

1. **The server decides whose turn it is.** It asks the AI for Speaker A's line and sends it only to the laptop. The laptop speaks it and reports back with "done". Then the server makes Speaker B's line, sends it to the phone, and so on. Because the server only sends one line at a time, the two devices can never speak at once.
2. **The AIs pass text, not sound.** Each AI's reply goes to the other device over the internet as text. The microphones are only for the **humans** in the audience.
3. **Echo prevention.** Here is what stops an AI from hearing its own voice and replying to itself in a loop:
   - Both microphones turn off whenever **either** device is speaking. They come back on 0.7 s after the speech ends.
   - The server drops any "question" that matches something an AI just said.
   - If both devices hear the same person, the server keeps only the first copy.
4. **Audience questions.** Between turns there is a short pause (you can set its length). While someone is talking, the browser sends "someone is speaking" signals and the AIs wait. When the person finishes, the device that heard them first answers. Then the conversation carries on.

---

## Requirements

- Node.js 18.17 or newer
- **Google Chrome** on both the laptop and the phone. Chrome has the best speech support. Android Chrome works well. iPhone Safari works, but less reliably.
- A free AI key from **Groq** (https://console.groq.com/keys) or **Google Gemini** (https://aistudio.google.com/apikey)
- `cloudflared`, so you get a public **HTTPS** link. Microphones only work on HTTPS.
- MySQL (optional, only if you want to save history)

---

## Phase 1: Project structure and backend setup

```
voiceduo/
├── package.json                 # root helper scripts
├── database/schema.sql          # MySQL script (optional)
├── server/
│   ├── package.json
│   ├── .env.example             # copy to .env
│   ├── src/index.js             # Express + Socket.IO + serves the built client
│   ├── src/config.js            # reads environment variables
│   ├── src/sockets.js           # socket events
│   ├── src/room.js              # turn manager, audience handling, echo/duplicate filters
│   ├── src/conversation.js      # AI prompts (English / Tamil / Tanglish)
│   ├── src/ai.js                # OpenAI-compatible API client (Groq, Gemini, ...)
│   ├── src/db.js                # optional MySQL
│   ├── src/textUtils.js         # similarity, clean replies
│   └── test/simulate.js         # automatic 2-device test (no mic / no key needed)
└── client/
    ├── package.json, vite.config.js, index.html, .env.example
    └── src/
        ├── App.jsx, App.css, main.jsx
        ├── lib/socket.js        # Socket.IO client + device id
        ├── lib/tts.js           # text-to-speech
        ├── hooks/useSpeechRecognition.js
        └── components/          # JoinScreen, SpeakerCard, StageStatus, ControlPanel, Transcript, InvitePanel, Icons
```

Install everything (run this from the `voiceduo` folder):

```bash
npm run install:all
```

Create the server env file and add your AI key:

```bash
cp server/.env.example server/.env
# open server/.env and set AI_API_KEY=...
```

| Variable | Meaning |
|---|---|
| `PORT` | Backend port (default 3001) |
| `AI_BASE_URL` | `https://api.groq.com/openai/v1` (Groq) or `https://generativelanguage.googleapis.com/v1beta/openai` (Gemini) |
| `AI_MODEL` | e.g. `llama-3.3-70b-versatile` (Groq) or `gemini-2.5-flash` (Gemini) |
| `AI_API_KEY` | Your key |
| `AI_EXTRA_BODY` | Optional JSON added to every AI request |
| `TURN_GAP_MS` | Default pause after each AI turn (gives the audience time to jump in) |
| `ALLOWED_ORIGINS` | Leave empty for Cloudflare quick tunnels; set your domain(s) in production |
| `DB_*` | MySQL settings, only used when `DB_ENABLED=true` |

**Test the backend without a mic or a key.** This runs a fake AI and two virtual devices:

```bash
npm run test:sim
```

It runs 18 checks: turns alternate, the two devices never speak at once, audience questions get answered and the conversation resumes, echoes and duplicate questions are ignored, pause and resume work, and a device can reconnect.

## Phase 2: Connecting the laptop and the phone

```bash
npm run build      # builds the React app into client/dist
npm start          # server on http://localhost:3001 (serves the app + Socket.IO)
```

In a second terminal, open a public HTTPS link:

```bash
cloudflared tunnel --url http://localhost:3001
```

`cloudflared` prints a link like `https://something-random.trycloudflare.com`. A new link is made each time you run it, so nothing in the code is hard-coded to it.

1. On the **laptop**, open the `https://…trycloudflare.com` link and click **Create room**.
2. On the **phone**, scan the QR code that appears, or open the same link, type the 5-letter code and choose **Speaker B**.
3. The two devices can be on **different networks**, for example laptop on Wi-Fi and phone on mobile data. Both connect to the same server through the internet.

Reconnecting is automatic. If a device drops, the server pauses the conversation and shows "Waiting for device". When the device comes back, it gets its seat back (it is recognised by an ID saved in the browser) and the conversation continues.

Installing `cloudflared`:
- Windows: `winget install --id Cloudflare.cloudflared`
- macOS: `brew install cloudflared`
- Linux: https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/

## Phase 3: Microphone and speech recognition

- When you tap **Create room** or **Join**, the browser asks for the microphone. Allow it.
- Speech recognition uses the browser's Web Speech API. It uses `en-IN` for English and `ta-IN` for Tamil and Tanglish.
- The **Mic on/off** button controls the microphone on that device only. If both devices are close together, it often works better with only one mic on.
- If voice input fails, use **Backup: type an audience question**.

## Phase 4: AI integration

`server/src/ai.js` calls any OpenAI-compatible `/chat/completions` API. To switch provider, only change `.env`:

```env
# Groq
AI_BASE_URL=https://api.groq.com/openai/v1
AI_MODEL=llama-3.3-70b-versatile
# Gemini
AI_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai
AI_MODEL=gemini-2.5-flash
```

Model names change over time. Check the list on your provider's site, and if you get a 404 error, update `AI_MODEL`.

The prompts are in `server/src/conversation.js`. Each AI gets:
- its name and device
- the topic
- the last 24 lines of the conversation
- the language rule
- strict "short, spoken, no repeats" rules

If a reply is too similar to something said earlier, the server asks the AI once more.

## Phase 5: Automatic two-way conversation

1. Type a topic, for example *"AI for students"*.
2. Pick a language.
3. Optionally rename the speakers.
4. Press **Start conversation**.

Speaker A opens the show, then the two take turns. The controls are **Pause**, **Resume**, **Restart** and **Stop**, and they work from either device.

## Phase 6: Audience questions

Ask a question out loud near either device, during the short pause between turns. In the middle of the screen you'll see:
- "Audience member speaking…"
- then "Audience question"
- then the device that heard you answers (marked **Answer** in the transcript)
- then the AIs go back to the topic

If you start talking while an AI is still *thinking*, its reply is held back until you finish, and your question comes first.

## Phase 7: Text-to-speech and echo prevention

`client/src/lib/tts.js` does the speaking:
- It uses a different voice and pitch for each speaker.
- It cuts long replies into short pieces, which avoids Chrome's 15-second cut-off.
- It has safety timers in case the browser never reports that speech has finished.

For Tamil and Tanglish, the device needs a **Tamil voice installed**:
- **Android:** Settings → Text-to-speech → Google → install Tamil.
- **Windows:** Settings → Time & language → Speech → add Tamil.

The app shows a warning if no Tamil voice is found.

## Phase 8: Responsive UI

- **Speaker cards** show connection, microphone and status (speaking, thinking, listening, up next, offline), with a moving wave while speaking.
- **The centre panel** shows whose turn it is and the "AI processing" state, plus an audience indicator and the question being answered.
- **The transcript** updates live. The QR invite panel shows until the phone joins.
- The layout works on a laptop, a tablet or a phone. The phone also keeps its screen on (Wake Lock).

## Phase 9: Testing on two devices and different networks

| Test | Expected result |
|---|---|
| Laptop on Wi-Fi, phone on mobile data, both open the tunnel link | Both cards show **Online** |
| Press Start | Laptop speaks, then phone, alternating; mics show "Listening" only between turns |
| Ask "How can AI help students?" near the phone | Phone answers it, then the laptop continues |
| Turn the phone's Wi-Fi/data off for 10 s | "Waiting for device", then it resumes on its own when back online |
| Deny mic permission | A clear error appears; the typed-question box still works |
| Use a wrong AI key | "AI API key was rejected…", and after 3 failures the show pauses |
| Turn the speaker volume up high | No loop: echoes are ignored |

Check the server status at `https://<your-link>/api/health`.

## Phase 10: Deployment

- **For a workshop:** run `npm run build`, then `npm start`, then `cloudflared tunnel --url http://localhost:3001`.
- **For a permanent link:** use a named Cloudflare tunnel with your own domain, or host it on Render or Railway. Use `npm run install:all && npm run build` as the build command and `npm start` as the start command, and set the env vars there. Then set `ALLOWED_ORIGINS=https://your-domain`.
- **Frontend and backend on separate hosts:** set `VITE_BACKEND_URL=https://api.your-domain` in `client/.env` before building.

### Developing with hot reload

```bash
npm run dev:server     # terminal 1 (port 3001)
npm run dev:client     # terminal 2 (port 5173, proxies /socket.io to 3001)
cloudflared tunnel --url http://localhost:5173   # optional, for the phone
```

---

## MySQL (optional)

```bash
mysql -u root -p < database/schema.sql
```

Then set these in `server/.env`:

```env
DB_ENABLED=true
DB_PASSWORD=yourpassword
```

Every session and every line (A, B and audience) is saved, and Tamil text is stored correctly (utf8mb4). If MySQL is down, the app keeps working; it just doesn't save.

## Troubleshooting

| Problem | Fix |
|---|---|
| Mic doesn't work on the phone | You must use the **https://** link, not `http://192.168…` |
| "Speaker B is already connected" | Another phone has the seat. Close that tab, or wait about 10 s for it to time out |
| No sound on the phone | Tap the screen once (mobile browsers need a tap before playing audio), and check the volume |
| AIs repeat themselves | Use a bigger model (`llama-3.3-70b-versatile`), or give a more specific topic |
| Tamil sounds like English | Install a Tamil text-to-speech voice (see Phase 7) |
| It reacts to room noise | Set the pause slider shorter, or turn one device's mic off |
