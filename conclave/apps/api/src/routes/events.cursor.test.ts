import { describe, expect, it } from 'vitest';
import { buildRoomEventCursorFilter } from './events.cursor';

describe('room event keyset cursor', () => {
  it('scopes every page to the requested room', () => {
    const cursor = { id: 'event-100', createdAt: new Date('2026-11-04T10:00:00.000Z') };

    expect(buildRoomEventCursorFilter('room-1', cursor)).toEqual({
      roomId: 'room-1',
      OR: [
        { createdAt: { gt: cursor.createdAt } },
        { createdAt: cursor.createdAt, id: { gt: 'event-100' } },
      ],
    });
  });

  it('uses the event ID as a deterministic tie-breaker for equal timestamps', () => {
    const timestamp = new Date('2026-11-04T10:00:00.000Z');
    const filter = buildRoomEventCursorFilter('room-1', {
      id: 'event-m',
      createdAt: timestamp,
    });

    expect(filter.OR).toContainEqual({
      createdAt: timestamp,
      id: { gt: 'event-m' },
    });
  });

  it('does not use a moving wall-clock timestamp as the page cursor', () => {
    const timestamp = new Date('2026-11-04T10:00:00.000Z');
    const filter = buildRoomEventCursorFilter('room-1', {
      id: 'event-500',
      createdAt: timestamp,
    });

    expect(filter.OR).toContainEqual({ createdAt: { gt: timestamp } });
    expect(filter.OR).not.toContainEqual({ createdAt: { gte: expect.any(Date) } });
  });
});
