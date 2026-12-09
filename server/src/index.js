import express from 'express';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import cors from 'cors';
import { Server } from 'socket.io';
import { config } from './config.js';
import { RoomManager } from './room.js';
import { registerSocketHandlers } from './sockets.js';
import { initDb, dbStatus } from './db.js';
import { aiConfigured } from './ai.js';

const originCheck = (origin, cb) => {
  if (!origin || config.allowedOrigins.length === 0 || config.allowedOrigins.includes(origin)) return cb(null, true);
  cb(new Error(`Origin not allowed: ${origin}`));
};

const app = express();
app.set('trust proxy', true); // behind Cloudflare Tunnel / reverse proxies
app.use(cors({ origin: originCheck }));
app.use(express.json({ limit: '50kb' }));

const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: originCheck },
  pingInterval: 10000,
  pingTimeout: 8000,
  maxHttpBufferSize: 100_000,
});
const manager = new RoomManager(io);
registerSocketHandlers(io, manager);

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    ai: { configured: aiConfigured(), model: config.ai.model, baseUrl: config.ai.baseUrl },
    db: dbStatus(),
    rooms: manager.count(),
  });
});

// Serve the built React app (client/dist) so ONE public URL serves everything.
if (fs.existsSync(path.join(config.clientDist, 'index.html'))) {
  app.use(express.static(config.clientDist));
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api') || req.path.startsWith('/socket.io')) return next();
    res.sendFile(path.join(config.clientDist, 'index.html'));
  });
} else {
  app.get('/', (_req, res) =>
    res.type('text').send('VoiceDuo backend is running. Build the client (npm run build) or run the Vite dev server.')
  );
}

await initDb();
server.listen(config.port, '0.0.0.0', () => {
  console.log(`\n  VoiceDuo server  ->  http://localhost:${config.port}`);
  console.log(`  AI: ${aiConfigured() ? `${config.ai.model} @ ${config.ai.baseUrl}` : 'NOT CONFIGURED (set AI_API_KEY in server/.env)'}`);
  console.log(`  DB: ${dbStatus()}\n`);
});
