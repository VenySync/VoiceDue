import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

export default function InvitePanel({ code }) {
  const base = (import.meta.env.VITE_PUBLIC_URL || window.location.origin).replace(/\/+$/, '');
  const link = `${base}/?room=${code}&role=B`;
  const [qr, setQr] = useState('');
  const local = /localhost|127\.0\.0\.1/.test(base);

  useEffect(() => {
    QRCode.toDataURL(link, { margin: 1, width: 220, color: { dark: '#0b0f1a', light: '#ffffff' } })
      .then(setQr)
      .catch(() => setQr(''));
  }, [link]);

  return (
    <section className="card invite">
      <div className="card-head">
        <h3>Connect the phone (Speaker B)</h3>
      </div>
      <div className="invite-body">
        {qr && <img src={qr} alt="QR code to join" width={150} height={150} />}
        <div>
          <div className="muted">Room code</div>
          <div className="big-code">{code}</div>
          <div className="muted small break">{link}</div>
          {local && (
            <div className="banner warn small">
              You opened the laptop on localhost, so the phone can’t use this link. Open the laptop through the
              public https:// tunnel URL, or type the code on the phone.
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
