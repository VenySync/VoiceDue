import { useEffect, useRef, useState } from 'react';

const SR = typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null;

/**
 * Continuous speech recognition that is switched on/off by `active`.
 * - Restarts itself when the browser stops it (Chrome stops after silence).
 * - Calls onInterim(text) while someone is talking, onFinal(text) when they finish a sentence.
 * - `active` must be false while ANY AI voice is playing (echo prevention).
 */
export function useSpeechRecognition({ lang, active, onInterim, onFinal, onError }) {
  const [status, setStatus] = useState(SR ? 'idle' : 'unsupported'); // idle | listening | denied | error | unsupported
  const recRef = useRef(null);
  const activeRef = useRef(active);
  const runningRef = useRef(false);
  const blockedRef = useRef(false);
  const restartTimer = useRef(null);
  const failures = useRef(0);
  const lastFinal = useRef({ text: '', at: 0 });
  const cbs = useRef({ onInterim, onFinal, onError });
  cbs.current = { onInterim, onFinal, onError };

  activeRef.current = active;

  // (Re)create the recognizer when the language changes
  useEffect(() => {
    if (!SR) return undefined;
    const rec = new SR();
    rec.lang = lang;
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    rec.onstart = () => {
      runningRef.current = true;
      setStatus('listening');
    };

    rec.onresult = (event) => {
      failures.current = 0;
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const text = (res[0]?.transcript || '').trim();
        if (!text) continue;
        if (res.isFinal) {
          const now = Date.now();
          // Android Chrome sometimes delivers the same final result twice
          if (text.toLowerCase() === lastFinal.current.text && now - lastFinal.current.at < 4000) continue;
          lastFinal.current = { text: text.toLowerCase(), at: now };
          if (activeRef.current) cbs.current.onFinal?.(text);
        } else {
          interim += ' ' + text;
        }
      }
      if (interim.trim() && activeRef.current) cbs.current.onInterim?.(interim.trim());
    };

    rec.onerror = (event) => {
      const err = event.error;
      if (err === 'no-speech' || err === 'aborted') return; // normal
      if (err === 'not-allowed' || err === 'service-not-allowed') {
        blockedRef.current = true;
        setStatus('denied');
        cbs.current.onError?.(
          'Microphone permission denied. Tap the lock icon in the address bar → allow Microphone, then reload the page.'
        );
        return;
      }
      failures.current += 1;
      setStatus('error');
      const msg = {
        'audio-capture': 'No microphone found, or another app is using it.',
        network: 'Speech recognition needs internet (Google speech service). Check your connection.',
        'language-not-supported': `Speech recognition does not support "${lang}" on this browser.`,
      }[err] || `Speech recognition error: ${err}`;
      if (failures.current === 1 || failures.current % 5 === 0) cbs.current.onError?.(msg);
    };

    rec.onend = () => {
      runningRef.current = false;
      if (!blockedRef.current) setStatus((s) => (s === 'error' ? s : 'idle'));
      if (activeRef.current && !blockedRef.current) {
        const delay = Math.min(5000, 250 * 2 ** Math.min(failures.current, 4));
        clearTimeout(restartTimer.current);
        restartTimer.current = setTimeout(() => startRec(), delay);
      }
    };

    recRef.current = rec;
    if (activeRef.current) startRec();

    return () => {
      clearTimeout(restartTimer.current);
      rec.onend = null;
      rec.onresult = null;
      rec.onerror = null;
      try {
        rec.abort();
      } catch {
        /* ignore */
      }
      runningRef.current = false;
      recRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang]);

  function startRec() {
    const rec = recRef.current;
    if (!rec || runningRef.current || !activeRef.current || blockedRef.current) return;
    try {
      rec.start();
      runningRef.current = true;
    } catch {
      // "already started" - ignore
    }
  }

  // Switch on/off
  useEffect(() => {
    if (!SR) return;
    if (active) {
      startRec();
    } else {
      clearTimeout(restartTimer.current);
      const rec = recRef.current;
      if (rec && runningRef.current) {
        try {
          rec.abort(); // abort = throw away anything half-heard (e.g. our own AI voice)
        } catch {
          /* ignore */
        }
      }
      if (!blockedRef.current) setStatus((s) => (s === 'unsupported' ? s : 'idle'));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  /** Let the user retry after fixing permissions */
  const reset = () => {
    blockedRef.current = false;
    failures.current = 0;
    setStatus('idle');
    startRec();
  };

  return { supported: Boolean(SR), status, reset };
}
