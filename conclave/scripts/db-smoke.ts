import { prisma } from '../packages/db';

async function main() {
  let userId: string | undefined;

  try {
    const user = await prisma.user.create({
      data: {
        email: 'conclave-ci-' + Date.now() + '@example.test',
        name: 'Conclave CI',
      },
    });
    userId = user.id;

    await prisma.session.create({
      data: {
        sessionToken: 'ci-session-' + Date.now(),
        generation: 'ci-generation',
        userId: user.id,
        expires: new Date(Date.now() + 60_000),
      },
    });

    const room = await prisma.room.create({
      data: {
        ownerId: user.id,
        title: 'Database smoke test',
      },
    });

    const agent = await prisma.agent.create({
      data: {
        ownerId: user.id,
        name: 'CI Agent',
        provider: 'openai',
        model: 'gpt-4o',
      },
    });

    await prisma.roomMember.create({
      data: {
        roomId: room.id,
        agentId: agent.id,
        position: 0,
      },
    });

    await prisma.roomRun.create({
      data: {
        roomId: room.id,
        status: 'running',
        startedAt: new Date(),
      },
    });

    await prisma.message.create({
      data: {
        roomId: room.id,
        senderType: 'agent',
        senderId: agent.id,
        content: 'Database smoke test message',
      },
    });

    await prisma.agentMemory.create({
      data: {
        agentId: agent.id,
        content: 'Agent-private test memory',
        source: 'ci',
      },
    });

    await prisma.userMemory.create({
      data: {
        userId: user.id,
        content: 'User memory visible to agents',
        visibility: 'agents',
        source: 'ci',
      },
    });

    await prisma.roomMemory.create({
      data: {
        roomId: room.id,
        content: 'Room-shared test memory',
        source: 'ci',
      },
    });

    await prisma.roomEvent.create({
      data: {
        roomId: room.id,
        eventType: 'ci_smoke_test',
        payload: { ok: true },
      },
    });

    const [roomCount, agentMemoryCount, userMemoryCount, roomMemoryCount] =
      await Promise.all([
        prisma.room.count({ where: { id: room.id } }),
        prisma.agentMemory.count({ where: { agentId: agent.id } }),
        prisma.userMemory.count({ where: { userId: user.id } }),
        prisma.roomMemory.count({ where: { roomId: room.id } }),
      ]);

    if (
      roomCount !== 1 ||
      agentMemoryCount !== 1 ||
      userMemoryCount !== 1 ||
      roomMemoryCount !== 1
    ) {
      throw new Error('One or more database relation checks failed');
    }

    console.log('PostgreSQL smoke test passed: rooms, agents, runs, messages and all memory scopes.');
  } finally {
    if (userId) {
      await prisma.user.deleteMany({ where: { id: userId } });
    }
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error('PostgreSQL smoke test failed:', error);
  process.exitCode = 1;
});
