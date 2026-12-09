import { useEffect, useState } from 'react';

/**
 * Faces built from the artwork in /public/faces (cut out of the user's design).
 *  - Nila (Speaker A, laptop): purple moon eyes
 *  - Arun (Speaker B, phone):  orange sun eyes
 * Open eye art is mirrored for the other eye; the wink art is used for blinking.
 * mood: 'idle' | 'speaking' | 'thinking' | 'watching' | 'listening' | 'sleeping'
 */

// [x, y, width, height] of each part in the original artwork (pixels)
const LAYOUT = {
  A: {
    key: 'nila',
    viewBox: '10 130 945 610',
    mouthCx: 482,
    browL: [126, 163, 236, 79],
    browR: [612, 221, 203, 85],
    eye: [29, 257, 370, 276], // left eye; right eye = mirror
    eyeRx: 565,
    wink: [573, 356, 306, 162], // right closed eye; left = mirror
    winkLx: 61,
    winkRx: 597,
    blush: [666, 529, 184, 121], // right blush; left = mirror
    blushLx: 114,
    mouth: [387, 564, 190, 147],
    glow: '#a78bfa',
  },
  B: {
    key: 'arun',
    viewBox: '905 130 920 620',
    mouthCx: 1364.5,
    browL: [1022, 163, 273, 118],
    browR: [1442, 172, 262, 110],
    eye: [931, 247, 358, 294],
    eyeRx: 1440,
    wink: [1444, 330, 314, 172],
    winkLx: 953,
    winkRx: 1462,
    blush: [1560, 516, 184, 122],
    blushLx: 985,
    mouth: [1241, 546, 247, 183],
    glow: '#ffa53a',
  },
};

const src = (k, part) => `/faces/${k}-${part}.png`;

/** Random blinks, sometimes a wink (right eye only, like the artwork) */
function useBlink(mood) {
  const [blink, setBlink] = useState(null); // null | 'both' | 'wink'
  useEffect(() => {
    if (mood === 'sleeping') return undefined;
    let timer;
    const t = [];
    const schedule = () => {
      timer = setTimeout(() => {
        const wink = (mood === 'idle' || mood === 'watching') && Math.random() < 0.2;
        setBlink(wink ? 'wink' : 'both');
        t.push(setTimeout(() => setBlink(null), wink ? 700 : 150));
        if (!wink && Math.random() < 0.2) {
          t.push(setTimeout(() => setBlink('both'), 300));
          t.push(setTimeout(() => setBlink(null), 450));
        }
        schedule();
      }, 2000 + Math.random() * 3000);
    };
    schedule();
    return () => {
      clearTimeout(timer);
      t.forEach(clearTimeout);
    };
  }, [mood]);
  return mood === 'sleeping' ? 'both' : blink;
}

/** Mouth openness while talking (0..1), changes ~9 times a second */
function useTalk(mood) {
  const [o, setO] = useState(0.6);
  useEffect(() => {
    if (mood !== 'speaking') return undefined;
    const iv = setInterval(() => {
      const r = Math.random();
      setO(r < 0.15 ? 0.05 : 0.3 + r * 0.7);
    }, 110);
    return () => clearInterval(iv);
  }, [mood]);
  return o;
}

/** <image> that can be mirrored horizontally around its own centre */
function Part({ href, box, x, mirror = false, style, className }) {
  const [bx, by, w, h] = box;
  const px = x ?? bx;
  return (
    <image
      href={href}
      x={px}
      y={by}
      width={w}
      height={h}
      className={className}
      style={style}
      transform={mirror ? `translate(${2 * px + w} 0) scale(-1 1)` : undefined}
    />
  );
}

export default function RobotFace({ role = 'A', mood = 'idle', look = 0 }) {
  const L = LAYOUT[role] || LAYOUT.A;
  const k = L.key;
  const blink = useBlink(mood);
  const o = useTalk(mood);

  const leftClosed = blink === 'both';
  const rightClosed = blink === 'both' || blink === 'wink';

  // mouth size per mood (scaled from its top edge)
  let sx = 0.9;
  let sy = 0.75;
  if (mood === 'speaking') {
    sx = 0.9 + o * 0.12;
    sy = 0.35 + o * 0.85;
  } else if (mood === 'listening') {
    sx = 0.5;
    sy = 0.55;
  } else if (mood === 'thinking') {
    sx = 0.55;
    sy = 0.28;
  } else if (mood === 'sleeping') {
    sx = 0.5;
    sy = 0.18;
  }
  const [mx, my, mw] = L.mouth;
  const mouthStyle = {
    transformOrigin: `${mx + mw / 2}px ${my + 6}px`,
    transform: `scale(${sx}, ${sy})`,
    transition: 'transform 0.1s ease-out',
  };

  // whole-face tilt: look at the other AI / look up while thinking
  const [vx, vy, vw, vh] = L.viewBox.split(' ').map(Number);
  const cx = vx + vw / 2;
  const cy = vy + vh / 2;
  let faceT = 'translate(0px, 0px) rotate(0deg)';
  if (mood === 'watching') faceT = `translate(${look * 24}px, 0px) rotate(${look * 4}deg)`;
  if (mood === 'thinking') faceT = 'translate(-14px, -10px) rotate(-5deg)';
  if (mood === 'listening') faceT = 'translate(0px, -6px) scale(1.04)';

  const eyeHidden = { opacity: 0 };
  const eyeShown = { opacity: 1 };

  return (
    <svg className={`robot img-face ${k} mood-${mood}`} viewBox={L.viewBox} role="img" aria-label={k}>
      <g style={{ transformOrigin: `${cx}px ${cy}px`, transform: faceT, transition: 'transform 0.45s ease' }}>
        <g className="brows">
          <Part href={src(k, 'browL')} box={L.browL} />
          <Part href={src(k, 'browR')} box={L.browR} />
        </g>

        {/* left eye: open art, or mirrored wink art when closed */}
        <Part href={src(k, 'eye')} box={L.eye} style={leftClosed ? eyeHidden : eyeShown} />
        <Part href={src(k, 'wink')} box={L.wink} x={L.winkLx} mirror style={leftClosed ? eyeShown : eyeHidden} />

        {/* right eye: mirrored open art, or wink art when closed */}
        <Part href={src(k, 'eye')} box={L.eye} x={L.eyeRx} mirror style={rightClosed ? eyeHidden : eyeShown} />
        <Part href={src(k, 'wink')} box={L.wink} x={L.winkRx} style={rightClosed ? eyeShown : eyeHidden} />

        {/* blush */}
        <Part href={src(k, 'blush')} box={L.blush} x={L.blushLx} mirror className="blush" />
        <Part href={src(k, 'blush')} box={L.blush} className="blush" />

        {/* mouth */}
        <Part href={src(k, 'mouth')} box={L.mouth} style={mouthStyle} />

        {mood === 'thinking' && (
          <g className="think-dots" fill={L.glow}>
            <circle cx={vx + vw - 150} cy={vy + 70} r="12" />
            <circle cx={vx + vw - 110} cy={vy + 52} r="12" />
            <circle cx={vx + vw - 70} cy={vy + 34} r="12" />
          </g>
        )}
      </g>
    </svg>
  );
}
