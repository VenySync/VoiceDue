// Text-to-speech using the browser's speechSynthesis, with workarounds for
// Chrome/Android quirks (lazy voice loading, long-utterance cut-off, missing onend).

const synth = typeof window !== 'undefined' ? window.speechSynthesis : null;
let voices = [];
let stopFlag = false;
let fallbackTimer = null;
let currentFinish = null;

function loadVoices() {
  if (!synth) return;
  voices = synth.getVoices() || [];
}
if (synth) {
  loadVoices();
  synth.addEventListener?.('voiceschanged', loadVoices);
}

export const ttsSupported = () => Boolean(synth && window.SpeechSynthesisUtterance);

/** Must be called inside a user gesture (button tap) once, so mobile browsers allow audio later. */
export function unlockAudio() {
  if (!ttsSupported()) return;
  try {
    const u = new SpeechSynthesisUtterance(' ');
    u.volume = 0;
    synth.speak(u);
  } catch {
    /* ignore */
  }
}

export const ttsLangFor = (language) => (language === 'en' ? 'en-IN' : 'ta-IN');

function pickVoice(lang, index = 0) {
  if (!voices.length) loadVoices();
  const norm = (l) => String(l || '').replace('_', '-').toLowerCase();
  const target = norm(lang);
  const base = target.split('-')[0];
  let list = voices.filter((v) => norm(v.lang) === target);
  if (!list.length) list = voices.filter((v) => norm(v.lang).startsWith(base + '-') || norm(v.lang) === base);
  if (!list.length) return null;
  // Prefer natural / Google voices when available
  list.sort((a, b) => score(b) - score(a));
  return list[index % list.length];
}
function score(v) {
  const n = v.name.toLowerCase();
  return (n.includes('natural') ? 3 : 0) + (n.includes('google') ? 2 : 0) + (v.localService ? 1 : 0);
}

export function hasVoiceFor(lang) {
  return Boolean(pickVoice(lang));
}

/** Split into short chunks: avoids Chrome's ~15s utterance cut-off. */
export function splitIntoChunks(text, max = 180) {
  const sentences = String(text)
    .split(/(?<=[.!?।…])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const chunks = [];
  for (const s of sentences) {
    if (s.length <= max) {
      chunks.push(s);
      continue;
    }
    let rest = s;
    while (rest.length > max) {
      let cut = rest.lastIndexOf(',', max);
      if (cut < 40) cut = rest.lastIndexOf(' ', max);
      if (cut < 40) cut = max;
      chunks.push(rest.slice(0, cut + 1).trim());
      rest = rest.slice(cut + 1).trim();
    }
    if (rest) chunks.push(rest);
  }
  return chunks.length ? chunks : [String(text)];
}

// Each speaker sounds a little different
const VOICE_STYLE = {
  A: { voiceIndex: 0, pitch: 1.0, rate: 1.0 },
  B: { voiceIndex: 1, pitch: 1.2, rate: 1.03 },
};

function speakChunk(chunk, { lang, voice, pitch, rate }) {
  return new Promise((resolve) => {
    const u = new SpeechSynthesisUtterance(chunk);
    u.lang = voice?.lang || lang;
    if (voice) u.voice = voice;
    u.pitch = pitch;
    u.rate = rate;
    let done = false;
    const finish = (result) => {
      if (done) return;
      done = true;
      clearTimeout(fallbackTimer);
      currentFinish = null;
      resolve(result);
    };
    currentFinish = finish;
    u.onend = () => finish('ok');
    u.onerror = (e) => finish(e.error === 'interrupted' || e.error === 'canceled' ? 'stopped' : `error:${e.error}`);
    // Some Android builds never fire onend - estimate the duration as a safety net.
    clearTimeout(fallbackTimer);
    fallbackTimer = setTimeout(() => finish('timeout'), 4000 + chunk.length * 110);
    synth.speak(u);
  });
}

/**
 * Speak text. Resolves { stopped, warning } when finished.
 */
export async function speakText(text, { language = 'en', role = 'A' } = {}) {
  if (!ttsSupported()) {
    // Wait roughly as long as reading would take so the conversation keeps its rhythm.
    await new Promise((r) => setTimeout(r, Math.min(15000, 1500 + text.length * 60)));
    return { stopped: false, warning: 'This browser cannot speak (no text-to-speech). Try Chrome.' };
  }
  stopFlag = false;
  const lang = ttsLangFor(language);
  const style = VOICE_STYLE[role] || VOICE_STYLE.A;
  const voice = pickVoice(lang, style.voiceIndex);
  const warning = !voice && lang.startsWith('ta')
    ? 'No Tamil voice found on this device. Install "Tamil" in your phone/PC text-to-speech settings (Google TTS).'
    : null;

  synth.cancel(); // clear anything stuck in the queue
  await new Promise((r) => setTimeout(r, 60));
  if (synth.paused) synth.resume();

  for (const chunk of splitIntoChunks(text)) {
    if (stopFlag) return { stopped: true, warning };
    const result = await speakChunk(chunk, { lang, voice, pitch: style.pitch, rate: style.rate });
    if (result === 'stopped') return { stopped: true, warning };
    if (result.startsWith('error:')) {
      const code = result.slice(6);
      if (code === 'not-allowed') {
        return { stopped: false, warning: 'Audio is blocked. Tap anywhere on the page once to allow sound.' };
      }
      // other errors: skip this chunk, continue with the next
    }
  }
  return { stopped: false, warning };
}

export function stopSpeaking() {
  stopFlag = true;
  clearTimeout(fallbackTimer);
  currentFinish?.('stopped');
  try {
    synth?.cancel();
  } catch {
    /* ignore */
  }
}
