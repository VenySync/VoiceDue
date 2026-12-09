// Optional MySQL persistence. If DB_ENABLED is not "true" or MySQL is unreachable,
// the app keeps working with in-memory history only.
import { config } from './config.js';

let pool = null;
let status = config.db.enabled ? 'connecting' : 'disabled';

export async function initDb() {
  if (!config.db.enabled) return;
  try {
    const mysql = await import('mysql2/promise');
    pool = mysql.createPool({
      host: config.db.host,
      port: config.db.port,
      user: config.db.user,
      password: config.db.password,
      database: config.db.database,
      charset: 'utf8mb4',
      waitForConnections: true,
      connectionLimit: 5,
    });
    await pool.query('SELECT 1');
    status = 'connected';
    console.log(`[db] MySQL connected (${config.db.host}/${config.db.database})`);
  } catch (err) {
    status = `error: ${err.message}`;
    pool = null;
    console.warn(`[db] MySQL unavailable, continuing without it: ${err.message}`);
  }
}

export const dbStatus = () => status;

async function safe(fn) {
  if (!pool) return null;
  try {
    return await fn(pool);
  } catch (err) {
    console.warn('[db] query failed:', err.message);
    return null;
  }
}

export function createSession({ roomCode, topic, language, nameA, nameB }) {
  return safe(async (p) => {
    const [r] = await p.execute(
      'INSERT INTO conversation_sessions (room_code, topic, language, speaker_a_name, speaker_b_name) VALUES (?, ?, ?, ?, ?)',
      [roomCode, topic, language, nameA, nameB]
    );
    return r.insertId;
  });
}

export function saveMessage(sessionId, msg) {
  if (!sessionId) return null;
  return safe((p) =>
    p.execute(
      'INSERT INTO conversation_messages (session_id, message_uuid, speaker, kind, text, heard_by) VALUES (?, ?, ?, ?, ?, ?)',
      [sessionId, msg.id, msg.role === 'audience' ? 'AUDIENCE' : msg.role, msg.kind || 'talk', msg.text, msg.heardBy || null]
    )
  );
}

export function endSession(sessionId) {
  if (!sessionId) return null;
  return safe((p) => p.execute('UPDATE conversation_sessions SET ended_at = CURRENT_TIMESTAMP WHERE id = ?', [sessionId]));
}
