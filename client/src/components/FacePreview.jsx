import RobotFace from './RobotFace.jsx';

// Open /?preview to see every mood of both faces (design check).
const MOODS = ['idle', 'speaking', 'thinking', 'watching', 'listening', 'sleeping'];

export default function FacePreview() {
  return (
    <div style={{ background: '#000', minHeight: '100vh', padding: 20, display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fill, minmax(380px, 1fr))' }}>
      {['A', 'B'].flatMap((r) =>
        MOODS.map((m) => (
          <div key={r + m} style={{ border: '1px solid #222', borderRadius: 14, padding: 8 }}>
            <div style={{ color: '#888', font: '13px system-ui' }}>{r === 'A' ? 'Nila' : 'Arun'} · {m}</div>
            <RobotFace role={r} mood={m} look={m === 'watching' ? (r === 'A' ? 1 : -1) : 0} />
          </div>
        ))
      )}
    </div>
  );
}
