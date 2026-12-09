import { LaptopIcon, PhoneIcon } from './Icons.jsx';

const MIC_LABEL = {
  listening: 'Listening',
  idle: 'Ready',
  muted: 'Muted',
  denied: 'Permission denied',
  error: 'Error',
  unsupported: 'Not supported',
  unknown: '—',
};

export default function SpeakerCard({ role, room, isYou }) {
  const name = room.settings.names[role];
  const dev = room.devices[role];
  const speaking = room.phase === 'speaking' && room.currentSpeaker === role;
  const thinking = room.phase === 'thinking' && room.currentSpeaker === role;
  const next = room.status === 'running' && !speaking && !thinking && room.nextSpeaker === role && room.phase !== 'thinking';
  const answering = room.answering?.role === role;

  let state = 'Idle';
  if (!dev.connected) state = 'Offline';
  else if (speaking) state = answering ? 'Answering audience' : 'Speaking';
  else if (thinking) state = answering ? 'Preparing answer…' : 'Thinking…';
  else if (dev.mic === 'listening') state = 'Listening';
  else if (next) state = 'Up next';

  const micClass = dev.mic === 'listening' ? 'ok' : ['denied', 'error', 'unsupported'].includes(dev.mic) ? 'bad' : 'dim';

  return (
    <section className={`card speaker ${role.toLowerCase()} ${speaking ? 'speaking' : ''} ${thinking ? 'thinking' : ''}`}>
      <div className="speaker-top">
        <div className="avatar">
          {role === 'A' ? <LaptopIcon width={30} height={30} /> : <PhoneIcon width={30} height={30} />}
          {speaking && <span className="ring" />}
        </div>
        <div>
          <div className="speaker-label">Speaker {role} · {role === 'A' ? 'Laptop' : 'Mobile'}</div>
          <div className="speaker-name">
            {name} {isYou && <span className="you">this device</span>}
          </div>
        </div>
      </div>

      <div className="wave" aria-hidden>
        {Array.from({ length: 18 }).map((_, i) => (
          <span key={i} style={{ animationDelay: `${(i % 6) * 0.09}s` }} />
        ))}
      </div>

      <ul className="stats">
        <li>
          <span>Connection</span>
          <b className={dev.connected ? 'ok' : 'bad'}>{dev.connected ? 'Online' : 'Offline'}</b>
        </li>
        <li>
          <span>Microphone</span>
          <b className={micClass}>{dev.connected ? MIC_LABEL[dev.mic] || '—' : '—'}</b>
        </li>
        <li>
          <span>Status</span>
          <b className={speaking ? 'hot' : thinking ? 'warm' : ''}>{state}</b>
        </li>
      </ul>
    </section>
  );
}
