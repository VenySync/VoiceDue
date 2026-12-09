import { UsersIcon } from './Icons.jsx';

export default function StageStatus({ room, myRole, onAsk, onCancelAsk }) {
  const n = room.settings.names;
  let title = 'Ready';
  let sub = 'Set a topic and press Start.';
  let tone = 'idle';

  if (room.status === 'paused') {
    title = 'Paused';
    sub = 'Press Resume to continue the conversation.';
  } else if (room.status === 'running') {
    if (room.waiting) {
      title = 'Waiting for device';
      sub = !room.devices.A.connected ? 'Speaker A (laptop) is offline…' : 'Speaker B (mobile) is offline — scan the QR / enter the code on the phone.';
      tone = 'warn';
    } else if (room.askHold) {
      title = room.askHold.auto ? 'Audience interrupted — listening…' : 'Listening to your question…';
      sub = `Speak now near the ${room.askHold.role === 'A' ? 'laptop' : 'phone'} — the AIs are paused`;
      tone = 'human';
    } else if (room.phase === 'thinking') {
      title = `${n[room.currentSpeaker]} is thinking…`;
      sub = room.answering ? 'Preparing an answer for the audience' : 'AI is generating a reply';
      tone = 'think';
    } else if (room.phase === 'speaking') {
      title = `${n[room.currentSpeaker]} is speaking`;
      sub = room.answering ? 'Answering the audience question' : room.settings.bargeIn !== false ? 'Speak up any time to interrupt with a question' : 'Microphones are paused so the AI does not hear itself';
      tone = 'speak';
    } else if (room.humanActive) {
      title = 'Audience member speaking…';
      sub = 'The AIs are waiting for you to finish';
      tone = 'human';
    } else {
      title = 'Listening for the audience';
      sub = 'Ask a question now — or the AIs continue';
      tone = 'listen';
    }
  }

  return (
    <div className={`stage-status ${tone}`}>
      <div className="orb" aria-hidden>
        <span />
        <span />
        <span />
      </div>
      <div className="stage-title">{title}</div>
      <div className="stage-sub">{sub}</div>
      <div className="stage-badges">
        {room.status === 'running' && (room.humanActive || room.pendingQuestions > 0 || room.answering) && (
          <span className="badge human">
            <UsersIcon width={14} height={14} />
            {room.answering
              ? 'Audience question'
              : room.pendingQuestions > 0
                ? `${room.pendingQuestions} question${room.pendingQuestions > 1 ? 's' : ''} queued`
                : 'Audience talking'}
          </span>
        )}
        {room.phase === 'thinking' && <span className="badge think">AI processing</span>}
      </div>
      {room.answering && <div className="question-quote">“{room.answering.question}”</div>}
      {room.liveHeard && !room.answering && room.status === 'running' && (
        <div className="live-caption">
          <span>{room.liveHeard.role === 'A' ? 'Laptop' : 'Phone'} hears:</span> {room.liveHeard.text}
        </div>
      )}
      {room.status === 'running' && !room.waiting && (
        room.askHold ? (
          <button className="btn ask cancel" onClick={onCancelAsk}>Cancel question</button>
        ) : (
          <button className="btn ask" onClick={onAsk}>✋ Ask a question</button>
        )
      )}
    </div>
  );
}
