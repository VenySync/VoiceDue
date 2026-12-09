import { useEffect, useState } from 'react';
import { MicIcon, MicOffIcon } from './Icons.jsx';

export default function ControlPanel({ room, micEnabled, onToggleMic, micStatus, onMicRetry, onStart, onPause, onResume, onStop, onSettings, onAsk }) {
  const s = room.settings;
  const [topic, setTopic] = useState(s.topic);
  const [nameA, setNameA] = useState(s.names.A);
  const [nameB, setNameB] = useState(s.names.B);
  const [question, setQuestion] = useState('');

  // keep form in sync when the other device changes settings
  useEffect(() => setTopic(s.topic), [s.topic]);
  useEffect(() => setNameA(s.names.A), [s.names.A]);
  useEffect(() => setNameB(s.names.B), [s.names.B]);

  const form = () => ({ topic, names: { A: nameA, B: nameB } });
  const running = room.status === 'running';
  const paused = room.status === 'paused';

  const ask = () => {
    if (!question.trim()) return;
    onAsk(question.trim());
    setQuestion('');
  };

  return (
    <section className="card controls">
      <div className="card-head">
        <h3>Show controls</h3>
        <span className={`pill small ${running ? 'ok' : paused ? 'warn' : ''}`}>
          <span className="led" /> {room.status}
        </span>
      </div>

      <label className="field">
        <span>Topic</span>
        <input className="input" value={topic} maxLength={160} onChange={(e) => setTopic(e.target.value)}
          onBlur={() => topic.trim() && topic !== s.topic && onSettings({ topic })} placeholder="e.g. AI in education" />
      </label>

      <div className="row2">
        <label className="field">
          <span>Speaker A name</span>
          <input className="input" value={nameA} maxLength={24} onChange={(e) => setNameA(e.target.value)}
            onBlur={() => nameA.trim() && onSettings({ names: { A: nameA, B: nameB } })} />
        </label>
        <label className="field">
          <span>Speaker B name</span>
          <input className="input" value={nameB} maxLength={24} onChange={(e) => setNameB(e.target.value)}
            onBlur={() => nameB.trim() && onSettings({ names: { A: nameA, B: nameB } })} />
        </label>
      </div>

      <div className="field">
        <span>Language</span>
        <div className="seg">
          {[
            ['en', 'English'],
            ['ta', 'தமிழ்'],
            ['mixed', 'Tanglish'],
          ].map(([v, label]) => (
            <button key={v} className={s.language === v ? 'on' : ''} onClick={() => onSettings({ language: v })}>
              {label}
            </button>
          ))}
        </div>
      </div>

      <label className="field">
        <span>Pause between turns: {(s.gapMs / 1000).toFixed(1)}s <em className="muted">(time for audience to jump in)</em></span>
        <input type="range" min="500" max="4000" step="250" value={s.gapMs} onChange={(e) => onSettings({ gapMs: Number(e.target.value) })} />
      </label>

      <label className="toggle">
        <input type="checkbox" checked={s.bargeIn !== false} onChange={(e) => onSettings({ bargeIn: e.target.checked })} />
        <span>Audience can interrupt while an AI is talking</span>
      </label>

      <div className="btn-row">
        {!running && !paused && <button className="btn primary" onClick={() => onStart(form())}>▶ Start conversation</button>}
        {running && <button className="btn" onClick={onPause}>❚❚ Pause</button>}
        {paused && <button className="btn primary" onClick={onResume}>▶ Resume</button>}
        {(running || paused) && <button className="btn" onClick={() => onStart(form())}>↻ Restart</button>}
        {(running || paused) && <button className="btn danger" onClick={onStop}>■ Stop</button>}
      </div>

      <div className="divider" />

      <div className="mic-row">
        <button className={`btn mic ${micEnabled ? 'on' : ''}`} onClick={onToggleMic}>
          {micEnabled ? <MicIcon width={18} height={18} /> : <MicOffIcon width={18} height={18} />}
          {micEnabled ? 'Mic on (this device)' : 'Mic off (this device)'}
        </button>
        <span className="muted small">
          {micStatus === 'unsupported'
            ? 'Voice input not supported here — use Chrome.'
            : micStatus === 'denied'
              ? <>Mic blocked. Allow it in browser settings, then <a href="#" onClick={(e) => { e.preventDefault(); onMicRetry(); }}>retry</a>.</>
              : micStatus === 'listening'
                ? 'Listening for audience questions'
                : 'Mic pauses automatically while an AI speaks'}
        </span>
      </div>

      <div className="field">
        <span>Backup: type an audience question</span>
        <div className="ask-row">
          <input className="input" value={question} maxLength={300} placeholder="e.g. How can AI help students?"
            onChange={(e) => setQuestion(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && ask()} disabled={!running} />
          <button className="btn" onClick={ask} disabled={!running || !question.trim()}>Ask</button>
        </div>
      </div>
    </section>
  );
}
