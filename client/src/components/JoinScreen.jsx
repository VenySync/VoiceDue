import { useState } from 'react';
import { LaptopIcon, PhoneIcon } from './Icons.jsx';

const isMobile = typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);

export default function JoinScreen({ connected, busy, defaultCode, defaultRole, onCreate, onJoin }) {
  const [code, setCode] = useState(defaultCode || '');
  const [role, setRole] = useState(defaultRole || (isMobile ? 'B' : 'A'));
  const secure = window.isSecureContext;

  return (
    <div className="join">
      <div className="join-hero">
        <div className="logo-dots" aria-hidden>
          <span className="dot a" />
          <span className="dot b" />
        </div>
        <h1>VoiceDuo</h1>
        <p>Two AIs. One on a laptop, one on a phone. Talking to each other — and to you.</p>
        <div className={`pill ${connected ? 'ok' : 'warn'}`}>
          <span className="led" /> {connected ? 'Server connected' : 'Connecting to server…'}
        </div>
        {!secure && (
          <div className="banner warn">
            This page is not on HTTPS. The microphone only works on <b>https://</b> or <b>localhost</b> — open the
            Cloudflare Tunnel link instead.
          </div>
        )}
      </div>

      <div className="join-cards">
        <section className="card join-card">
          <div className="join-icon a"><LaptopIcon /></div>
          <h2>Laptop · Speaker A</h2>
          <p>Start a new show. You’ll get a code and QR for the phone.</p>
          <button className="btn primary" disabled={!connected || busy} onClick={onCreate}>
            {busy ? 'Please wait…' : 'Create room'}
          </button>
        </section>

        <section className="card join-card">
          <div className="join-icon b"><PhoneIcon /></div>
          <h2>Join a room</h2>
          <p>Enter the code shown on the laptop.</p>
          <input
            className="input code-input"
            value={code}
            maxLength={5}
            placeholder="CODE"
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
            onKeyDown={(e) => e.key === 'Enter' && code.length === 5 && onJoin(code, role)}
          />
          <div className="seg">
            <button className={role === 'A' ? 'on' : ''} onClick={() => setRole('A')}>Speaker A · Laptop</button>
            <button className={role === 'B' ? 'on' : ''} onClick={() => setRole('B')}>Speaker B · Mobile</button>
          </div>
          <button className="btn primary" disabled={!connected || busy || code.length !== 5} onClick={() => onJoin(code, role)}>
            Join as Speaker {role}
          </button>
        </section>
      </div>
      <p className="hint">Tip: use Chrome on both devices. Allow the microphone when asked.</p>
    </div>
  );
}
