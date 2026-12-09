export function registerSocketHandlers(io, manager) {
  io.on('connection', (socket) => {
    const deviceId = String(socket.handshake.auth?.deviceId || '').slice(0, 80);
    if (!deviceId) {
      socket.emit('room:error', 'Missing device id. Reload the page.');
      socket.disconnect(true);
      return;
    }
    socket.data.deviceId = deviceId;

    const ack = (cb, payload) => {
      if (typeof cb === 'function') cb(payload);
    };
    const currentRoom = () => manager.get(socket.data.code);

    // Wrap handlers that need the socket to be a member of a room
    const inRoom = (fn) => (payload, cb) => {
      const room = currentRoom();
      if (!room || !room.isMember(socket)) return ack(cb, { ok: false, error: 'You are not connected to a room. Rejoin.' });
      try {
        const result = fn(room, payload && typeof payload === 'object' ? payload : {});
        ack(cb, result || { ok: true });
      } catch (err) {
        console.error('[socket] handler error', err);
        ack(cb, { ok: false, error: 'Server error' });
      }
    };

    socket.on('room:create', (_payload, cb) => {
      const room = manager.create();
      console.log(`[room ${room.code}] created`);
      ack(cb, { ok: true, code: room.code });
    });

    socket.on('room:join', (payload, cb) => {
      const code = String(payload?.code || '').trim().toUpperCase();
      const role = payload?.role;
      if (!['A', 'B'].includes(role)) return ack(cb, { ok: false, error: 'Choose Speaker A (laptop) or Speaker B (mobile).' });
      const room = manager.get(code);
      if (!room) return ack(cb, { ok: false, error: `Room "${code}" not found. Check the code or create a new room on the laptop.` });

      const prev = currentRoom();
      if (prev && (prev !== room || socket.data.role !== role)) prev.release(socket);

      const res = room.claim(role, deviceId, socket);
      if (!res.ok) return ack(cb, res);
      socket.data.code = code;
      socket.data.role = role;
      socket.join(code);
      console.log(`[room ${code}] Speaker ${role} joined (${deviceId.slice(0, 8)})`);
      ack(cb, { ok: true, code, role, state: room.publicState(), history: room.history });
    });

    socket.on('room:leave', inRoom((room) => {
      room.release(socket);
      socket.data.code = null;
      socket.data.role = null;
    }));

    socket.on('session:start', inRoom((room, p) => { room.start(p); }));
    socket.on('session:pause', inRoom((room) => room.pause()));
    socket.on('session:resume', inRoom((room) => room.resume()));
    socket.on('session:stop', inRoom((room) => room.stop()));
    socket.on('settings:update', inRoom((room, p) => room.updateSettings(p)));

    socket.on('tts:done', inRoom((room, p) => room.finishSpeech(String(p.turnId || ''), socket.data.role)));
    socket.on('device:status', inRoom((room, p) => room.setDeviceStatus(socket.data.role, p)));
    socket.on('audience:interim', inRoom((room, p) => room.onAudienceActivity(socket.data.role, p.text)));
    socket.on('audience:ask', inRoom((room) => room.startAsk(socket.data.role)));
    socket.on('audience:askCancel', inRoom((room) => room.endAsk()));
    socket.on('audience:final', inRoom((room, p) => room.onAudienceFinal(p, socket.data.role)));

    socket.on('disconnect', () => {
      currentRoom()?.onDisconnect(socket);
    });
  });
}
