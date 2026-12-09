// The conversation brain. The SERVER decides who speaks - devices never decide on their own,
// so the two AIs can never talk at the same time.
import { randomUUID, randomInt } from 'node:crypto';
import { config } from './config.js';
import { generateLine, other } from './conversation.js';
import { AIError } from './ai.js';
import { containment, contentContainment, contentWords, similarity, words } from './textUtils.js';
import * as db from './db.js';

const HUMAN_ACTIVITY_WINDOW = 2500; // ms an interim "someone is talking" signal stays valid
const HUMAN_MAX_HOLD = 9000; // never wait longer than this for a noisy room
const ECHO_WINDOW = 4000; // ms after an AI line during which similar text is treated as echo
const LANGS = ['en', 'ta', 'mixed'];

export class Room {
  constructor(code, io) {
    this.code = code;
    this.io = io;
    this.devices = { A: null, B: null }; // { deviceId, socketId, connected, mic }
    this.settings = {
      topic: 'Artificial Intelligence in everyday life',
      language: 'en',
      names: { A: 'Nila', B: 'Arun' },
      gapMs: config.turnGapMs,
      bargeIn: true, // audience can interrupt while an AI is talking
    };
    this.history = [];
    this.questions = [];
    this.status = 'idle'; // idle | running | paused
    this.phase = 'idle'; // idle | thinking | speaking | gap
    this.currentSpeaker = null;
    this.nextSpeaker = 'A';
    this.answering = null; // { role, question }
    this.turn = null; // { id, role, text }
    this.held = null; // AI line waiting while a human is talking
    this.gen = 0; // generation counter, used to cancel stale AI calls
    this.failCount = 0;
    this.error = null;
    this.timers = {};
    this.lastActivityAt = 0;
    this.humanSince = 0;
    this.lastHumanBroadcast = 0;
    this.lastSpeechEndedAt = 0;
    this.seenClientIds = new Set();
    this.sessionDbId = null;
    this.touchedAt = Date.now();
    this.askHold = null; // { role } - someone pressed "Ask a question": AIs stay quiet
    this.liveHeard = null; // { role, text } - live caption of what a mic is hearing
    this.thinkingQuestion = null;
  }

  // ---------- helpers ----------
  timer(name, ms, fn) {
    clearTimeout(this.timers[name]);
    this.timers[name] = setTimeout(() => {
      delete this.timers[name];
      fn();
    }, ms);
  }
  clearTimer(name) {
    clearTimeout(this.timers[name]);
    delete this.timers[name];
  }
  clearAllTimers() {
    for (const k of Object.keys(this.timers)) this.clearTimer(k);
  }
  bothConnected() {
    return Boolean(this.devices.A?.connected && this.devices.B?.connected);
  }
  humanActive() {
    const now = Date.now();
    return now - this.lastActivityAt < HUMAN_ACTIVITY_WINDOW && now - this.humanSince < HUMAN_MAX_HOLD;
  }
  isMember(socket) {
    const r = socket.data.role;
    return Boolean(r && this.devices[r]?.socketId === socket.id);
  }

  publicState() {
    const dev = (r) => ({ connected: Boolean(this.devices[r]?.connected), mic: this.devices[r]?.mic || 'unknown' });
    return {
      code: this.code,
      status: this.status,
      phase: this.phase,
      currentSpeaker: this.currentSpeaker,
      nextSpeaker: this.nextSpeaker,
      waiting: this.status === 'running' && !this.bothConnected(),
      devices: { A: dev('A'), B: dev('B') },
      settings: this.settings,
      error: this.error,
      pendingQuestions: this.questions.length,
      answering: this.answering,
      humanActive: this.status === 'running' && this.humanActive(),
      askHold: this.askHold ? { role: this.askHold.role, auto: Boolean(this.askHold.auto) } : null,
      liveHeard: this.liveHeard,
    };
  }

  broadcast() {
    this.touchedAt = Date.now();
    this.io.to(this.code).emit('room:state', this.publicState());
  }

  addMessage(msg) {
    const full = { id: randomUUID(), ts: Date.now(), kind: 'talk', ...msg };
    this.history.push(full);
    if (this.history.length > 300) this.history.splice(0, this.history.length - 300);
    this.io.to(this.code).emit('transcript:add', full);
    db.saveMessage(this.sessionDbId, full);
    return full;
  }

  // ---------- devices ----------
  claim(role, deviceId, socket) {
    const cur = this.devices[role];
    if (cur && cur.connected && cur.deviceId !== deviceId) {
      return { ok: false, error: `Speaker ${role} is already connected on another device. Choose the other speaker.` };
    }
    const o = other(role);
    if (this.devices[o]?.deviceId === deviceId && this.devices[o]?.connected) {
      return { ok: false, error: `This device is already Speaker ${o}. Use a second device for Speaker ${role}.` };
    }
    this.devices[role] = { deviceId, socketId: socket.id, connected: true, mic: cur?.mic || 'unknown' };
    this.broadcast();
    // A device (re)joined - if we were waiting for it, continue.
    if (this.status === 'running' && this.phase === 'idle') this.advance();
    return { ok: true };
  }

  release(socket) {
    const r = socket.data.role;
    if (r && this.devices[r]?.socketId === socket.id) this.devices[r] = null;
    socket.leave(this.code);
    this.broadcast();
  }

  onDisconnect(socket) {
    const r = socket.data.role;
    const dev = r && this.devices[r];
    if (!dev || dev.socketId !== socket.id) return;
    dev.connected = false;
    // If it disconnected in the middle of speaking, give it a moment, then move on.
    if (this.turn && this.turn.role === r) {
      const turnId = this.turn.id;
      this.timer('dcSpeech', 4000, () => {
        if (!this.devices[r]?.connected) this.finishSpeech(turnId, r);
      });
    }
    this.broadcast();
  }

  setDeviceStatus(role, { mic }) {
    if (!this.devices[role]) return;
    const allowed = ['listening', 'idle', 'muted', 'denied', 'error', 'unsupported', 'unknown'];
    const value = allowed.includes(mic) ? mic : 'unknown';
    if (this.devices[role].mic !== value) {
      this.devices[role].mic = value;
      this.broadcast();
    }
  }

  // ---------- settings & controls ----------
  updateSettings(p = {}) {
    const s = this.settings;
    if (typeof p.topic === 'string' && p.topic.trim()) s.topic = p.topic.trim().slice(0, 160);
    if (LANGS.includes(p.language)) s.language = p.language;
    if (p.names && typeof p.names === 'object') {
      for (const r of ['A', 'B']) {
        const n = String(p.names[r] || '').trim().slice(0, 24);
        if (n) s.names[r] = n;
      }
    }
    if (typeof p.bargeIn === 'boolean') s.bargeIn = p.bargeIn;
    const gap = Number(p.gapMs);
    if (Number.isFinite(gap)) s.gapMs = Math.min(5000, Math.max(300, gap));
    this.broadcast();
  }

  async start(p) {
    this.updateSettings(p);
    this.stopInternals();
    this.history = [];
    this.questions = [];
    this.seenClientIds.clear();
    this.nextSpeaker = 'A';
    this.error = null;
    this.failCount = 0;
    this.status = 'running';
    this.io.to(this.code).emit('transcript:reset');
    if (this.sessionDbId) db.endSession(this.sessionDbId);
    this.sessionDbId = null;
    this.broadcast();
    db.createSession({
      roomCode: this.code,
      topic: this.settings.topic,
      language: this.settings.language,
      nameA: this.settings.names.A,
      nameB: this.settings.names.B,
    }).then((id) => (this.sessionDbId = id));
    this.advance();
  }

  pause() {
    if (this.status !== 'running') return;
    this.status = 'paused';
    this.stopInternals();
    this.broadcast();
  }

  resume() {
    if (this.status !== 'paused') return;
    this.status = 'running';
    this.error = null;
    this.failCount = 0;
    this.broadcast();
    this.advance();
  }

  stop() {
    this.status = 'idle';
    this.stopInternals();
    this.questions = [];
    db.endSession(this.sessionDbId);
    this.broadcast();
  }

  /** Cancel whatever is in progress (AI call, speech, timers). */
  stopInternals() {
    this.gen++;
    this.clearAllTimers();
    if (this.turn) this.io.to(this.code).emit('tts:stop');
    this.turn = null;
    this.held = null;
    this.phase = 'idle';
    this.currentSpeaker = null;
    this.answering = null;
    this.askHold = null;
    this.liveHeard = null;
    this.thinkingQuestion = null;
  }

  // ---------- "Ask a question" (hand raise) ----------
  startAsk(role, auto = false) {
    if (this.status !== 'running') return { ok: false, error: 'Start the conversation first, then ask.' };
    // Cancel an AI reply that is being generated
    if (this.phase === 'thinking') {
      this.gen++;
      if (this.thinkingQuestion) this.questions.unshift(this.thinkingQuestion);
      this.thinkingQuestion = null;
    }
    // Stop an AI that is talking right now
    if (this.turn) {
      this.io.to(this.code).emit('tts:stop');
      this.nextSpeaker = other(this.turn.role);
      this.turn = null;
    }
    this.clearTimer('speech');
    this.clearTimer('gap');
    this.clearTimer('human');
    this.clearTimer('retry');
    this.held = null;
    this.phase = 'idle';
    this.currentSpeaker = null;
    this.answering = null;
    this.askHold = { role, auto };
    if (!auto) this.liveHeard = null;
    // Nobody finished a question -> continue the show (shorter wait if it was an automatic interrupt)
    this.timer('ask', auto ? 9000 : 20000, () => this.endAsk());
    this.broadcast();
    return { ok: true };
  }

  endAsk() {
    if (!this.askHold) return;
    this.askHold = null;
    this.liveHeard = null;
    this.clearTimer('ask');
    this.broadcast();
    if (this.status === 'running' && this.phase === 'idle') this.advance();
  }

  // ---------- the conversation loop ----------
  async advance() {
    if (this.status !== 'running' || this.phase !== 'idle') return;
    if (!this.bothConnected()) {
      this.broadcast(); // shows "waiting for device"
      return;
    }
    if (this.askHold) return; // someone is asking a question - endAsk()/question will continue

    // Someone in the audience is talking right now - wait for them to finish.
    if (!this.questions.length && this.humanActive()) {
      this.timer('human', 300, () => this.advance());
      return;
    }
    if (this.held) {
      const line = this.held;
      this.held = null;
      this.speak(line);
      return;
    }

    const q = this.questions.shift() || null;
    const role = q ? q.answerer : this.nextSpeaker;
    const gen = ++this.gen;
    this.phase = 'thinking';
    this.currentSpeaker = role;
    this.answering = q ? { role, question: q.text } : null;
    this.thinkingQuestion = q;
    this.broadcast();

    let text;
    try {
      text = await generateLine(this, role, q?.text);
    } catch (err) {
      if (gen !== this.gen) return; // cancelled meanwhile
      this.thinkingQuestion = null;
      console.warn(`[room ${this.code}] AI error:`, err.message);
      if (q) this.questions.unshift(q);
      this.phase = 'idle';
      this.currentSpeaker = null;
      this.answering = null;
      this.failCount++;
      const userMessage = err instanceof AIError ? err.userMessage : 'AI reply failed - retrying…';
      if (this.failCount >= 3) {
        this.status = 'paused';
        this.failCount = 0;
        this.error = `${userMessage.replace(/ - retrying…$/, '')}. Conversation paused - press Resume to try again.`;
        this.broadcast();
        return;
      }
      this.error = userMessage;
      this.broadcast();
      this.timer('retry', err.retryDelayMs || 3000, () => this.advance());
      return;
    }

    if (gen !== this.gen || this.status !== 'running') return; // paused / interrupted by a question
    this.thinkingQuestion = null;
    this.failCount = 0;
    this.error = null;
    const line = { role, text, kind: q ? 'answer' : 'talk', question: q?.text };

    if (!q && this.humanActive()) {
      // A human started talking while we were thinking: hold this line.
      this.held = line;
      this.phase = 'idle';
      this.currentSpeaker = null;
      this.broadcast();
      this.timer('human', 300, () => this.advance());
      return;
    }
    this.speak(line);
  }

  speak(line) {
    const dev = this.devices[line.role];
    if (!dev?.connected) {
      // The speaker vanished: put the turn back and wait.
      this.phase = 'idle';
      this.currentSpeaker = null;
      this.broadcast();
      return;
    }
    this.addMessage({ role: line.role, text: line.text, kind: line.kind, question: line.question });
    const turnId = randomUUID();
    this.turn = { id: turnId, role: line.role, text: line.text };
    this.phase = 'speaking';
    this.currentSpeaker = line.role;
    this.answering = line.kind === 'answer' ? { role: line.role, question: line.question } : null;
    this.io.to(dev.socketId).emit('tts:speak', {
      turnId,
      role: line.role,
      text: line.text,
      language: this.settings.language,
    });
    this.broadcast();
    // Safety net: if the device never reports "done", move on anyway.
    const estimate = Math.min(60000, Math.max(8000, words(line.text).length * 500 + line.text.length * 25 + 5000));
    this.timer('speech', estimate, () => this.finishSpeech(turnId, line.role));
  }

  finishSpeech(turnId, role) {
    if (!this.turn || this.turn.id !== turnId || this.turn.role !== role) return; // stale / duplicate
    this.clearTimer('speech');
    this.clearTimer('dcSpeech');
    this.turn = null;
    this.phase = 'gap';
    this.currentSpeaker = null;
    this.answering = null;
    this.nextSpeaker = other(role);
    this.lastSpeechEndedAt = Date.now();
    this.broadcast();
    // Short silence: lets room echo die down and gives the audience a chance to talk.
    this.timer('gap', this.settings.gapMs, () => {
      if (this.phase !== 'gap') return;
      this.phase = 'idle';
      this.advance();
    });
  }

  // ---------- audience ----------
  /** Is this text a real person talking over the AI (not the AI's own voice coming back)? */
  looksHuman(text) {
    if (!this.turn || !text) return false;
    if (contentWords(text).length < 3) return false;
    return contentContainment(text, this.turn.text) < 0.35 && similarity(text, this.turn.text) < 0.25;
  }

  onAudienceActivity(role, text) {
    if (this.status !== 'running') return;
    if (this.phase === 'speaking') {
      // BARGE-IN: the OTHER device's mic hears a person talking over the AI
      if (!this.settings.bargeIn || !this.turn || role === this.turn.role) return;
      if (!this.looksHuman(text)) return; // only the AI's own voice - ignore
      console.log(`[room ${this.code}] audience interrupted ${this.turn.role} (heard by ${role}): "${text}"`);
      this.liveHeard = { role, text: String(text).trim().slice(-200) };
      this.startAsk(role, true);
      return;
    }
    const now = Date.now();
    if (typeof text === 'string' && text.trim()) this.liveHeard = { role, text: text.trim().slice(-200) };
    if (this.askHold) this.timer('ask', 12000, () => this.endAsk()); // still talking - keep waiting
    if (now - this.lastActivityAt > HUMAN_ACTIVITY_WINDOW) this.humanSince = now;
    this.lastActivityAt = now;
    if (now - this.lastHumanBroadcast > (this.askHold ? 300 : 800)) {
      this.lastHumanBroadcast = now;
      this.broadcast();
    }
  }

  isEcho(text) {
    const now = Date.now();
    const recentAi = this.history.filter((m) => m.role !== 'audience').slice(-3);
    const lastAi = recentAi[recentAi.length - 1];
    const recentWindow = this.turn || now - this.lastSpeechEndedAt < ECHO_WINDOW;
    // While an AI is talking (or just finished), the other mic hears it: be strict.
    const current = this.turn?.text || (now - this.lastSpeechEndedAt < ECHO_WINDOW ? lastAi?.text : null);
    if (current && contentContainment(text, current) > 0.4) return true;
    for (const m of recentAi) {
      const sim = similarity(text, m.text);
      const inside = containment(text, m.text);
      if (sim > 0.5 || (inside > 0.8 && words(text).length >= 3)) return true;
      if (recentWindow && m === lastAi && inside > 0.6) return true;
    }
    return false;
  }

  onAudienceFinal({ text, clientMsgId }, heardBy) {
    const clean = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 500);
    if (clientMsgId) {
      if (this.seenClientIds.has(clientMsgId)) return { ok: false, reason: 'duplicate' };
      this.seenClientIds.add(clientMsgId);
      if (this.seenClientIds.size > 500) this.seenClientIds = new Set([...this.seenClientIds].slice(-200));
    }
    if (this.status !== 'running') return { ok: false, reason: 'not-running' };
    if (clean.length < 3 || (words(clean).length < 2 && clean.length < 6)) return { ok: false, reason: 'too-short' };
    if (this.questions.length >= 10) return { ok: false, reason: 'queue-full' };
    if (this.isEcho(clean)) return { ok: false, reason: 'echo' };

    // Both devices may hear the same person - keep only the first copy.
    const now = Date.now();
    const dup = this.history
      .filter((m) => m.role === 'audience' && now - m.ts < 15000)
      .some((m) => similarity(m.text, clean) > 0.55 || containment(clean, m.text) > 0.8);
    if (dup) return { ok: false, reason: 'duplicate' };

    this.addMessage({ role: 'audience', text: clean, heardBy });
    if (this.askHold) {
      this.askHold = null;
      this.clearTimer('ask');
    }
    this.liveHeard = null;
    // The device that heard the person (closest to them) answers.
    this.questions.push({ text: clean, answerer: heardBy === 'B' ? 'B' : 'A', ts: now });
    this.lastActivityAt = 0;
    this.held = null; // drop a pre-generated line, the question comes first
    this.clearTimer('human');

    if (this.phase === 'thinking' && !this.answering) {
      // Cancel the normal AI turn in progress; answer the audience instead.
      this.gen++;
      this.phase = 'idle';
      this.currentSpeaker = null;
    }
    this.broadcast();
    if (this.phase === 'idle') this.advance();
    return { ok: true };
  }

  destroy() {
    this.stopInternals();
    db.endSession(this.sessionDbId);
  }
}

const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export class RoomManager {
  constructor(io) {
    this.io = io;
    this.rooms = new Map();
    // Clean up abandoned rooms every 10 minutes
    setInterval(() => this.cleanup(), 10 * 60 * 1000).unref();
  }
  create() {
    let code;
    do {
      code = Array.from({ length: 5 }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join('');
    } while (this.rooms.has(code));
    const room = new Room(code, this.io);
    this.rooms.set(code, room);
    return room;
  }
  get(code) {
    return code ? this.rooms.get(String(code).toUpperCase()) : undefined;
  }
  count() {
    return this.rooms.size;
  }
  cleanup() {
    const now = Date.now();
    for (const [code, room] of this.rooms) {
      const anyone = room.devices.A?.connected || room.devices.B?.connected;
      if (!anyone && now - room.touchedAt > 2 * 60 * 60 * 1000) {
        room.destroy();
        this.rooms.delete(code);
      }
    }
  }
}
