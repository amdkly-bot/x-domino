// Hibernatable WebSocket signal hub: one Durable Object instance per room.
// Carries only { type: 'sync', revision, ts } so hands/authorization stay strictly in HTTP responses.
export class RoomHub {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (request.method === 'POST' && url.pathname === '/broadcast') {
      const message = await request.text();
      for (const socket of this.ctx.getWebSockets()) {
        try {
          socket.send(message);
        } catch {
          try { socket.close(1011, 'closed'); } catch {}
        }
      }
      return new Response(null, { status: 204 });
    }
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('Expected WebSocket upgrade', { status: 426 });
    }
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(ws, message) {
    if (message === 'ping') {
      try { ws.send('pong'); } catch {}
    }
  }

  webSocketClose(ws, code, reason) {
    try { ws.close(code || 1000, reason || ''); } catch {}
  }

  webSocketError(ws) {
    try { ws.close(1011, 'error'); } catch {}
  }
}

function notifyRoomHub(env, context, channel, code, revision) {
  if (!env?.ROOM_HUB || !code) return;
  const stub = env.ROOM_HUB.get(env.ROOM_HUB.idFromName(channel + ':' + code));
  const work = stub.fetch(new Request('https://room-hub/broadcast', {
    method: 'POST',
    body: JSON.stringify({ type: 'sync', channel, revision, ts: Date.now() })
  })).catch(() => {});
  if (context?.waitUntil) context.waitUntil(work);
}

function upgradeRoomSocket(request, env, channel, code) {
  if (!env?.ROOM_HUB) return new Response('WebSocket hub unavailable', { status: 501 });
  if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
    return new Response('Expected WebSocket upgrade', { status: 426 });
  }
  const stub = env.ROOM_HUB.get(env.ROOM_HUB.idFromName(channel + ':' + code));
  return stub.fetch(request);
}
