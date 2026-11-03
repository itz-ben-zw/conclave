export interface RoomEventCursor {
  id: string;
  createdAt: Date;
}

/**
 * Builds a deterministic keyset cursor for room events.
 *
 * The ID tie-breaker is required because multiple events can share the same
 * database timestamp. Callers must advance this cursor only after a frame has
 * been accepted by the SSE response stream.
 */
export function buildRoomEventCursorFilter(
  roomId: string,
  cursor: RoomEventCursor
) {
  return {
    roomId,
    OR: [
      { createdAt: { gt: cursor.createdAt } },
      { createdAt: cursor.createdAt, id: { gt: cursor.id } },
    ],
  };
}
