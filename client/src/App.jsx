import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { socket, emitAck } from './lib/socket.js';
import { speakText, stopSpeaking, unlockAudio, ttsSupported } from './lib/tts.js';
import { useSpeechRecognition } from './hooks/useSpeechRecognition.js';
import JoinScreen from './components/JoinScreen.jsx';
import ControlPanel from './components/ControlPanel.jsx';
import RobotFace from './components/RobotFace.jsx';
import InvitePanel from './components/InvitePanel.jsx';

const LAST_KEY = 'voiceduo.last';
const sttLangFor = (language) => (language === 'en' ? 'en-IN' : 'ta-IN');
const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

async function ensureMicPermission() {
  if (!window.isSecureContext) {
    return 'Microphone needs HTTPS. Open the https:// tunnel link (or localhost on the laptop).';
  }
  if (!navigator.mediaDevices?.getUserMedia) return null; // let speech recognition ask instead
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    stream.getTracks().forEach((t) => t.stop());
    return null;
  } catch (err) {
    if (err.name === 'NotAllowedError' || err.name === 'SecurityError')
      return 'Microphone permission denied. Tap the lock icon in the address bar → allow Microphone, then reload.';
    if (err.name === 'NotFoundError') return 'No microphone found on this device.';
    if (err.name === 'NotReadableError') return 'The microphone is being used by another app. Close it and try again.';
    return `Microphone error: ${err.message}`;
  }
}

let wakeLock = null;
async function keepScreenOn() {
  try {
    if ('wakeLock' in navigator && document.visibilityState === 'visible') wakeLock = await navigator.wakeLock.request('screen');
  } catch {
    /* not supported - fine */
  }
}

export default function App() {
  const params = useMemo(() => new URLSearchParams(window.location.search), []);
  const last = useMemo(() => {
    try {
      return JSON.parse(localStorage.getItem(LAST_KEY) || 'null');
    } catch {
      return null;
    }
  }, []);

  const [connected, setConnected] = useState(socket.connected);
  const [online, setOnline] = useState(navigator.onLine);
  const [session, setSession] = useState(null); // { code, role }
  const [room, setRoom] = useState(null);
  const [transcript, setTranscript] = useState([]);
  const [toasts, setToasts] = useState([]);
  const [busy, setBusy] = useState(false);
  const [micEnabled, setMicEnabled] = useState(true);
  const [localSpeaking, setLocalSpeaking] = useState(false);
  const [echoGuard, setEchoGuard] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(true);
  const sessionRef = useRef(null);
  const spokenTurns = useRef(new Set());
  const lastInterimSent = useRef(0);

  const notify = useCallback((msg, type = 'error') => {
    if (!msg) return;
    const id = newId();
    setToasts((t) => (t.some((x) => x.msg === msg) ? t : [...t.slice(-3), { id, msg, type }]));
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), type === 'error' ? 8000 : 5000);
  }, []);

  // ---------- socket wiring ----------
  useEffect(() => {
    const rejoin = async () => {
      const s = sessionRef.current;
      if (!s) return;
      const res = await emitAck('room:join', s);
      if (res.ok) {
        setRoom(res.state);
        setTranscript(res.history || []);
      } else {
        notify(`Reconnect failed: ${res.error}`);
      }
    };
    const onConnect = () => {
      setConnected(true);
      rejoin();
    };
    const onDisconnect = (reason) => {
      setConnected(false);
      if (reason !== 'io client disconnect') notify('Lost connection to the server — reconnecting automatically…', 'warn');
    };
    const onState = (state) => setRoom(state);
    const onAdd = (msg) => setTranscript((t) => (t.some((m) => m.id === msg.id) ? t : [...t, msg].slice(-300)));
    const onReset = () => setTranscript([]);
    const onRoomError = (msg) => notify(msg);

    const onSpeak = async (p) => {
      if (spokenTurns.current.has(p.turnId)) return; // duplicate delivery
      spokenTurns.current.add(p.turnId);
      setLocalSpeaking(true);
      let res = { stopped: false };
      try {
        res = await speakText(p.text, { language: p.language, role: p.role });
      } catch (e) {
        notify(`Speech output failed: ${e.message}`);
      }
      if (res.warning) notify(res.warning, 'warn');
      setLocalSpeaking(false);
      socket.emit('tts:done', { turnId: p.turnId, stopped: res.stopped });
    };
    const onStop = () => stopSpeaking();

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('room:state', onState);
    socket.on('transcript:add', onAdd);
    socket.on('transcript:reset', onReset);
    socket.on('room:error', onRoomError);
    socket.on('tts:speak', onSpeak);
    socket.on('tts:stop', onStop);
    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('room:state', onState);
      socket.off('transcript:add', onAdd);
      socket.off('transcript:reset', onReset);
      socket.off('room:error', onRoomError);
      socket.off('tts:speak', onSpeak);
      socket.off('tts:stop', onStop);
    };
  }, [notify]);

  // Internet up/down
  useEffect(() => {
    const up = () => {
      setOnline(true);
      notify('Back online', 'info');
    };
    const down = () => {
      setOnline(false);
      notify('No internet connection on this device.', 'warn');
    };
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    const vis = () => sessionRef.current && keepScreenOn();
    document.addEventListener('visibilitychange', vis);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
      document.removeEventListener('visibilitychange', vis);
    };
  }, [notify]);

  // ---------- echo prevention + barge-in ----------
  // This device never listens while ITS OWN AI is talking (it would hear itself).
  // The OTHER device keeps listening, so an audience member can interrupt; the server
  // throws away anything that is just the AI's voice.
  const mySpeaking = localSpeaking || (room?.phase === 'speaking' && room?.currentSpeaker === session?.role);
  const otherSpeaking = room?.phase === 'speaking' && room?.currentSpeaker !== session?.role;
  useEffect(() => {
    if (mySpeaking) {
      setEchoGuard(true);
      return undefined;
    }
    const t = setTimeout(() => setEchoGuard(false), 700); // let the room echo die down
    return () => clearTimeout(t);
  }, [mySpeaking]);

  const bargeIn = room?.settings.bargeIn !== false;
  // While someone pressed "Ask a question" on THIS device, listen even if this mic was switched off.
  const askingHere = room?.askHold?.role === session?.role;
  const shouldListen = Boolean(
    session &&
      connected &&
      (micEnabled || askingHere) &&
      room?.status === 'running' &&
      !mySpeaking &&
      !echoGuard &&
      (!otherSpeaking || bargeIn)
  );

  const stt = useSpeechRecognition({
    lang: sttLangFor(room?.settings.language || 'en'),
    active: shouldListen,
    onInterim: (text) => {
      const now = Date.now();
      if (now - lastInterimSent.current > 350) {
        lastInterimSent.current = now;
        socket.emit('audience:interim', { text });
      }
    },
    onFinal: async (text) => {
      const res = await emitAck('audience:final', { text, clientMsgId: newId() });
      if (res && res.ok === false) {
        if (res.reason === 'queue-full') notify('Too many questions queued — please wait.', 'warn');
        if (res.reason === 'too-short') notify(`Heard only "${text}" — please ask a full question.`, 'warn');
      }
    },
    onError: (msg) => notify(msg),
  });

  const micStatus = !micEnabled && !askingHere ? 'muted' : stt.status;
  useEffect(() => {
    if (session && connected) socket.emit('device:status', { mic: micStatus });
  }, [micStatus, session, connected, room?.code]);

  // ---------- actions ----------
  const enterRoom = useCallback(
    async (code, role) => {
      setBusy(true);
      unlockAudio(); // needs this tap
      keepScreenOn();
      const micErr = await ensureMicPermission();
      if (micErr) notify(micErr);
      if (!ttsSupported()) notify('This browser cannot speak (no text-to-speech). Please use Chrome.', 'warn');
      const res = await emitAck('room:join', { code, role });
      setBusy(false);
      if (!res.ok) return notify(res.error);
      const s = { code: res.code, role: res.role };
      sessionRef.current = s;
      setSession(s);
      setRoom(res.state);
      setTranscript(res.history || []);
      localStorage.setItem(LAST_KEY, JSON.stringify(s));
      window.history.replaceState(null, '', `?room=${res.code}&role=${res.role}`);
    },
    [notify]
  );

  const createRoom = useCallback(async () => {
    setBusy(true);
    const res = await emitAck('room:create', {});
    setBusy(false);
    if (!res.ok) return notify(res.error);
    await enterRoom(res.code, 'A');
  }, [enterRoom, notify]);

  const leave = async () => {
    stopSpeaking();
    await emitAck('room:leave', {});
    sessionRef.current = null;
    setSession(null);
    setRoom(null);
    setTranscript([]);
    try {
      await wakeLock?.release();
    } catch {
      /* ignore */
    }
    window.history.replaceState(null, '', window.location.pathname);
  };

  const control = (event, payload) =>
    emitAck(event, payload).then((r) => {
      if (r && r.ok === false && r.error) notify(r.error);
    });

  // ---------- render ----------
  if (!session || !room) {
    return (
      <>
        <JoinScreen
          connected={connected}
          busy={busy}
          defaultCode={params.get('room') || last?.code || ''}
          defaultRole={params.get('role') || (params.get('room') ? 'B' : undefined)}
          onCreate={createRoom}
          onJoin={enterRoom}
        />
        <Toasts toasts={toasts} />
      </>
    );
  }

  // ---------- face mood ----------
  const myRole = session.role;
  const otherRole = myRole === 'A' ? 'B' : 'A';
  let mood = 'idle';
  let look = 0;
  if (!connected) mood = 'sleeping';
  else if (mySpeaking) mood = 'speaking';
  else if (room.phase === 'thinking' && room.currentSpeaker === myRole) mood = 'thinking';
  else if (room.status === 'running' && (room.askHold || room.humanActive)) mood = 'listening';
  else if (otherSpeaking) {
    mood = 'watching';
    look = myRole === 'A' ? 1 : -1; // look towards the other device
  }

  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen?.();
    else document.documentElement.requestFullscreen?.().catch(() => {});
  };

  return (
    <div className={`face-screen role-${myRole.toLowerCase()}`} onClick={unlockAudio}>
      <div className="face-wrap" onDoubleClick={toggleFullscreen}>
        <RobotFace role={myRole} mood={mood} look={look} />
      </div>

      {room.error && <div className="face-error">{room.error}</div>}
      {!connected && <div className="face-error">Reconnecting to server…</div>}

      <div className="face-buttons">
        {room.status === 'running' && (
          <button
            className="fab"
            title={room.askHold ? 'Cancel question' : 'Ask a question'}
            onClick={(e) => {
              e.stopPropagation();
              unlockAudio();
              control(room.askHold ? 'audience:askCancel' : 'audience:ask');
            }}
          >
            {room.askHold ? '✕' : '✋'}
          </button>
        )}
        <button className="fab" title="Full screen" onClick={(e) => { e.stopPropagation(); toggleFullscreen(); }}>⛶</button>
        <button className="fab" title="Controls" onClick={(e) => { e.stopPropagation(); setDrawerOpen(true); }}>
          ⚙
          <span className={`fab-dot ${connected && room.devices[otherRole].connected ? 'ok' : 'bad'}`} />
        </button>
      </div>

      {drawerOpen && <div className="drawer-backdrop" onClick={() => setDrawerOpen(false)} />}
      <aside className={`drawer ${drawerOpen ? 'open' : ''}`} onClick={(e) => e.stopPropagation()}>
        <div className="drawer-head">
          <div>
            <div className="muted small">Room</div>
            <div className="drawer-code">{room.code}</div>
          </div>
          <button className="btn ghost small" onClick={() => setDrawerOpen(false)}>Close ✕</button>
        </div>
        <div className="drawer-status">
          <span className={`pill small ${connected ? 'ok' : 'bad'}`}><span className="led" />{connected ? 'Server' : 'Reconnecting'}</span>
          {['A', 'B'].map((r) => (
            <span key={r} className={`pill small ${room.devices[r].connected ? 'ok' : 'bad'}`}>
              <span className="led" />
              {r === myRole ? 'This' : r === 'A' ? 'Laptop' : 'Phone'} · {room.settings.names[r]}
            </span>
          ))}
          <span className={`pill small ${micStatus === 'listening' ? 'ok' : micStatus === 'denied' || micStatus === 'error' ? 'bad' : ''}`}>
            <span className="led" />Mic: {micStatus}
          </span>
          {!online && <span className="pill small bad"><span className="led" />Offline</span>}
        </div>
        {room.liveHeard && room.status === 'running' && (
          <div className="live-caption">
            <span>{room.liveHeard.role === 'A' ? 'Laptop' : 'Phone'} hears:</span> {room.liveHeard.text}
          </div>
        )}
        {!room.devices.B.connected && <InvitePanel code={room.code} />}
        <ControlPanel
          room={room}
          micEnabled={micEnabled}
          micStatus={micStatus}
          onToggleMic={() => setMicEnabled((m) => !m)}
          onMicRetry={stt.reset}
          onStart={(form) => {
            unlockAudio();
            control('session:start', form);
            setDrawerOpen(false);
          }}
          onPause={() => control('session:pause')}
          onResume={() => {
            unlockAudio();
            control('session:resume');
            setDrawerOpen(false);
          }}
          onStop={() => control('session:stop')}
          onSettings={(p) => control('settings:update', p)}
          onAsk={(text) => control('audience:final', { text, clientMsgId: newId() })}
        />
        <button className="btn ghost" style={{ marginTop: 12, width: '100%' }} onClick={leave}>Leave room</button>
      </aside>
      <Toasts toasts={toasts} />
    </div>
  );
}

function Toasts({ toasts }) {
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.type}`}>{t.msg}</div>
      ))}
    </div>
  );
}
