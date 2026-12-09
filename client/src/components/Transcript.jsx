import { useEffect, useRef } from 'react';

export default function Transcript({ items, names }) {
  const endRef = useRef(null);
  const boxRef = useRef(null);

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    // Only auto-scroll if the user is already near the bottom
    // (scroll only the list, not the whole page - important on phones)
    if (box.scrollHeight - box.scrollTop - box.clientHeight < 160) box.scrollTo({ top: box.scrollHeight, behavior: 'smooth' });
  }, [items.length]);

  return (
    <section className="card transcript">
      <div className="card-head">
        <h3>Live transcript</h3>
        <span className="muted">{items.length} lines</span>
      </div>
      <div className="transcript-list" ref={boxRef}>
        {items.length === 0 && <div className="empty">The conversation will appear here.</div>}
        {items.map((m) => {
          const who = m.role === 'audience' ? 'Audience' : names[m.role];
          const cls = m.role === 'audience' ? 'aud' : m.role.toLowerCase();
          return (
            <div key={m.id} className={`line ${cls}`}>
              <div className="line-head">
                <b>{who}</b>
                {m.role !== 'audience' && <span className="tag">{m.role === 'A' ? 'Laptop' : 'Mobile'}</span>}
                {m.kind === 'answer' && <span className="tag answer">Answer</span>}
                {m.role === 'audience' && m.heardBy && <span className="tag">heard by {m.heardBy === 'A' ? 'laptop' : 'mobile'}</span>}
                <time>{new Date(m.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</time>
              </div>
              <div className="line-text">{m.text}</div>
            </div>
          );
        })}
        <div ref={endRef} />
      </div>
    </section>
  );
}
