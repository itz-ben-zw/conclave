import '@fastify/session';
import '@fastify/cookie';

declare module 'fastify' {
  interface FastifyRequest {
    session: any;
  }
}

declare module '@fastify/session' {
  interface FastifySessionObject {
    userId?: string;
  }
}