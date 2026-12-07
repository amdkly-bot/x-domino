const moveActions = new Set(['play', 'give', 'tayr', 'drawPass']);
const maxDeltaBytes = 2048;
const maxSyncFrames = 8;
const maxJournalBytes = 12 * 1024;
const syncEncoder = new TextEncoder();

function sameRoomValue(left, right) {
  return left === right || JSON.stringify(left) === JSON.stringify(right);
}

// A patch is scoped to one already-authorized publicRoom projection.
function roomDiff(before, after, path = [], changes = []) {
  if (before === after) return changes;
  if (Array.isArray(before) && Array.isArray(after)) {
    if (path.length === 1 && path[0] === 'chat' && after.length && before.length) {
      const kept = before.findIndex(message => sameRoomValue(message, after[0]));
      if (kept >= 0 && before.slice(kept).every((message, index) => sameRoomValue(message, after[index]))) {
        if (kept) changes.push([path, 0, kept, []]);
        const retained = before.length - kept;
        if (after.length > retained) changes.push([path, retained, 0, after.slice(retained)]);
        return changes;
      }
    }
    if (before.length === after.length) {
      after.forEach((value, index) => roomDiff(before[index], value, [...path, index], changes));
      return changes;
    }
    let start = 0;
    let end = 0;
    while (start < Math.min(before.length, after.length) && sameRoomValue(before[start], after[start])) start++;
    while (end < Math.min(before.length, after.length) - start &&
           sameRoomValue(before[before.length - 1 - end], after[after.length - 1 - end])) end++;
    changes.push([path, start, before.length - start - end, after.slice(start, after.length - end)]);
  } else if (before && after && typeof before === 'object' && typeof after === 'object' &&
             !Array.isArray(before) && !Array.isArray(after)) {
    for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
      if (path.length || !['revision', 'turnInMs', 'botInMs', 'serverNow'].includes(key)) {
        roomDiff(before[key], after[key], [...path, key], changes);
      }
    }
  } else {
    changes.push(after === undefined ? [path] : [path, after]);
  }
  return changes;
}

function roomSyncFrame(previous, room, revision, now) {
  const version = room.gameRevision;
  const last = room.engine?.lastMove;
  const played = version !== previous.gameRevision && room.roundKey === previous.roundKey &&
    !sameRoomValue(previous.engine?.lastMove, last) ? last : null;
  const frame = {
    revision,
    turnVersion: version,
    baseTurnVersion: previous.gameRevision,
    seat: played?.player ?? played?.from ?? previous.engine?.currentTurn ?? null,
    tile: played?.type === 'PLAY' || played?.type === 'SUBSTITUTE' ? played.tile : null,
    arm: played?.arm ?? null,
    nextTurn: room.engine?.currentTurn ?? null,
    timerEndsAt: room.botDueAt ?? room.turnDueAt ?? null,
    views: {}
  };
  for (const uid of [null, ...room.seats.flatMap(seat => seat.uid && !seat.isBot ? [seat.uid] : [])]) {
    if (uid && !previous.seats.some(seat => seat.uid === uid)) continue;
    const viewId = uid ?? 'watch';
    frame.views[viewId] = roomDiff(
      publicRoom(previous, uid, revision - 1, !uid, now),
      publicRoom(room, uid, revision, !uid, now)
    );
  }
  const history = [...(previous.syncFrames ?? []), frame].slice(-maxSyncFrames);
  while (history.length > 1 && syncEncoder.encode(JSON.stringify(history)).length > maxJournalBytes) history.shift();
  room.syncFrames = syncEncoder.encode(JSON.stringify(history)).length <= maxJournalBytes ? history : [];
}

function syncRoomResponse(room, uid, revision, params, now, spectator = false) {
  const since = params.get('since');
  const candidate = params.get('turnVersion');
  if (since === String(revision) && (candidate === null || candidate === String(room.gameRevision))) {
    return unchangedRoom();
  }
  if (since !== null && /^\d+$/.test(since) && candidate !== null && /^\d+$/.test(candidate)) {
    const baseRevision = Number(since);
    const frames = room.syncFrames ?? [];
    const first = frames.findIndex(frame => frame.revision === baseRevision + 1);
    const changes = [];
    const viewId = spectator ? 'watch' : uid;
    let response;
    let version = Number(candidate);
    let nextRevision = baseRevision + 1;
    for (let index = first; index >= 0 && index < frames.length; index++) {
      const { views, baseTurnVersion, ...frame } = frames[index];
      if (frame.revision !== nextRevision || baseTurnVersion !== version || !Object.hasOwn(views, viewId)) break;
      changes.push(...views[viewId]);
      const delta = {
        ...frame, roomCode: room.roomCode, baseRevision, serverNow: now,
        more: frame.revision < revision, changes
      };
      const payload = JSON.stringify(delta);
      if (syncEncoder.encode(payload).length > maxDeltaBytes) break;
      response = payload;
      nextRevision++;
      version = frame.turnVersion;
    }
    if (response) {
      return new Response(response, {
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
      });
    }
  }
  return json(publicRoom(room, uid, revision, spectator, now));
}
