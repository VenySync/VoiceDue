// End-to-end simulation WITHOUT microphones or a real AI key:
//  - starts a tiny fake OpenAI-compatible AI server
//  - starts the real VoiceDuo backend pointed at it
//  - connects two virtual devices (Speaker A + Speaker B) that "speak" instantly
//  - checks turn-taking, audience questions, echo filtering and duplicate filtering.
// Run:  npm run test:sim   (inside server/)
import http from 'node:http';
import { spawn } from 'node:child_process';
import { io } from 'socket.io-client';

const AI_PORT = 4999;
const APP_PORT = 3999;
let counter = 0;

const fakeAI = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    const { messages } = JSON.parse(body);
    const last = messages[messages.length - 1].content;
    counter++;
    const text = /audience member just asked/i.test(last)
      ? `Great question from the audience number ${counter}, students can use AI tutors to practise every day.`
      : `Reply number ${counter} about topic ${['robots', 'music', 'farming', 'space', 'health', 'games'][counter % 6]} with idea ${counter * 7}.`;
    setTimeout(() => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: text } }] }));
    }, 150);
  });
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, cond) => {
  results.push([name, cond]);
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}`);
};

async function main() {
  await new Promise((r) => fakeAI.listen(AI_PORT, r));
  const app = spawn(process.execPath, ['src/index.js'], {
    env: { ...process.env, PORT: APP_PORT, AI_BASE_URL: `http://localhost:${AI_PORT}/v1`, AI_API_KEY: 'test', AI_MODEL: 'fake', TURN_GAP_MS: '300', DB_ENABLED: 'false' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise((r) => app.stdout.on('data', (d) => String(d).includes('VoiceDuo server') && r()));

  const url = `http://localhost:${APP_PORT}`;
  const mk = (id) => io(url, { transports: ['websocket'], auth: { deviceId: id } });
  const A = mk('device-A');
  const B = mk('device-B');
  await Promise.all([A, B].map((s) => new Promise((r) => s.on('connect', r))));
  const ack = (s, ev, p) => new Promise((r) => s.emit(ev, p, r));

  const transcript = [];
  const speakLog = [];
  let speakMs = 250;
  const current = {}; // device -> text being spoken
  let concurrent = 0;
  let maxConcurrent = 0;
  for (const [name, s] of [['A', A], ['B', B]]) {
    s.on('transcript:add', (m) => name === 'A' && transcript.push(m));
    s.on('tts:speak', async (p) => {
      speakLog.push({ device: name, role: p.role });
      concurrent++;
      maxConcurrent = Math.max(maxConcurrent, concurrent);
      current[name] = p.text;
      let stopped = false;
      const onStop = () => (stopped = true);
      s.once('tts:stop', onStop);
      for (let t = 0; t < speakMs && !stopped; t += 25) await sleep(25); // pretend to talk
      s.off('tts:stop', onStop);
      current[name] = null;
      concurrent--;
      s.emit('tts:done', { turnId: p.turnId });
      s.emit('tts:done', { turnId: p.turnId }); // duplicate on purpose
    });
  }

  const { code } = await ack(A, 'room:create', {});
  check('room created', /^[A-Z0-9]{5}$/.test(code));
  check('A joins', (await ack(A, 'room:join', { code, role: 'A' })).ok);
  check('B joins', (await ack(B, 'room:join', { code, role: 'B' })).ok);
  const intruder = mk('device-X');
  await new Promise((r) => intruder.on('connect', r));
  check('third device cannot steal Speaker B', !(await ack(intruder, 'room:join', { code, role: 'B' })).ok);
  intruder.close();

  await ack(A, 'session:start', { topic: 'AI for students', language: 'en' });
  await sleep(4000);
  const ai = transcript.filter((m) => m.role !== 'audience');
  check('at least 4 AI turns happened', ai.length >= 4);
  check('turns alternate A,B,A,B', ai.every((m, i) => m.role === (i % 2 ? 'B' : 'A')));
  check('each line spoken only by its own device', speakLog.every((x) => x.device === x.role));
  check('never two devices speaking at once', maxConcurrent === 1);

  // Audience question heard by BOTH devices (duplicate) - B hears it first
  const before = transcript.length;
  const r1 = await ack(B, 'audience:final', { text: 'How can AI help students learn?', clientMsgId: 'q1' });
  const r2 = await ack(A, 'audience:final', { text: 'how can AI help students learn', clientMsgId: 'q2' });
  check('question accepted', r1.ok === true);
  check('same question from the other mic ignored', r2.ok === false && r2.reason === 'duplicate');
  await sleep(2500);
  const after = transcript.slice(before);
  const qIdx = after.findIndex((m) => m.role === 'audience');
  const answer = after.find((m) => m.kind === 'answer');
  check('question answered', Boolean(answer));
  check('device that heard it (B) answered', answer?.role === 'B');
  const resumed = after.slice(after.indexOf(answer) + 1).filter((m) => m.role !== 'audience');
  check('conversation resumed after the answer', resumed.length >= 1 && resumed[0].role === 'A');
  check('question logged once', after.filter((m) => m.role === 'audience').length === 1 && qIdx >= 0);

  // Echo: a mic picks up the AI's own words
  const lastAi = transcript.filter((m) => m.role !== 'audience').at(-1);
  const echo = await ack(A, 'audience:final', { text: lastAi.text, clientMsgId: 'e1' });
  check('AI echo is ignored', echo.ok === false && echo.reason === 'echo');

  // "Ask a question" button: AIs go quiet until the question arrives
  const askRes = await ack(B, 'audience:ask', {});
  check('ask button accepted', askRes.ok === true);
  const quietFrom = transcript.length;
  await sleep(1500);
  check('AIs stay quiet while someone is asking', transcript.length === quietFrom);
  B.emit('audience:interim', { text: 'what is machine' });
  await sleep(200);
  await ack(B, 'audience:final', { text: 'What is machine learning in simple words?', clientMsgId: 'ask1' });
  await sleep(1500);
  const askAfter = transcript.slice(quietFrom);
  check('asked question answered by the phone', askAfter[0]?.role === 'audience' && askAfter[1]?.kind === 'answer' && askAfter[1]?.role === 'B');

  // BARGE-IN: audience talks over an AI. The other device's mic hears both the AI and the person.
  speakMs = 4000;
  await new Promise((r) => { const h = () => { if (current.A || current.B) { clearInterval(iv); r(); } }; const iv = setInterval(h, 20); });
  const talker = current.A ? 'A' : 'B';
  const listener = talker === 'A' ? B : A;
  const listenerRole = talker === 'A' ? 'B' : 'A';
  const aiWords = current[talker].split(' ').slice(0, 6).join(' ');
  listener.emit('audience:interim', { text: aiWords }); // just the AI's own voice
  await sleep(300);
  check('AI voice heard by the other mic does NOT interrupt', Boolean(current[talker]));
  const echoFinal = await ack(listener, 'audience:final', { text: current[talker], clientMsgId: 'bf0' });
  check('AI voice as a final result is ignored', echoFinal.ok === false && echoFinal.reason === 'echo');
  listener.emit('audience:interim', { text: 'excuse me sir quick question please' });
  await sleep(400);
  check('a person talking over the AI stops it (barge-in)', !current[talker]);
  speakMs = 250;
  const bargeFrom = transcript.length;
  await ack(listener, 'audience:final', { text: 'excuse me, is artificial intelligence dangerous for jobs?', clientMsgId: 'bq1' });
  await sleep(1500);
  const bAfter = transcript.slice(bargeFrom);
  check('interrupting question answered by the device that heard it',
    bAfter[0]?.role === 'audience' && bAfter[1]?.kind === 'answer' && bAfter[1]?.role === listenerRole);

  // Pause stops everything
  await ack(A, 'session:pause', {});
  const n = transcript.length;
  await sleep(1500);
  check('pause stops new turns', transcript.length === n);

  // Reconnect: A drops and comes back with the same device id
  A.disconnect();
  await sleep(300);
  A.connect();
  await new Promise((r) => A.once('connect', r));
  const re = await ack(A, 'room:join', { code, role: 'A' });
  check('A reclaims its seat after reconnect', re.ok && re.history.length === transcript.length);
  await ack(A, 'session:resume', {});
  await sleep(1500);
  check('resume continues the conversation', transcript.length > n);

  await ack(A, 'session:stop', {});
  A.close();
  B.close();
  app.kill();
  fakeAI.close();
  const failed = results.filter(([, ok]) => !ok).length;
  console.log(`\n${results.length - failed}/${results.length} checks passed`);
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
