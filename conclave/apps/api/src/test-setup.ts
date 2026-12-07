process.env.DATABASE_URL ??= 'postgresql://postgres:postgres@127.0.0.1:5432/conclave_test?schema=public';
process.env.PORT ??= '3001';
process.env.FRONTEND_URL ??= 'http://localhost:3000';
process.env.SESSION_SECRET ??= 'conclave-test-session-secret-with-more-than-32-characters';
process.env.CONCLAVE_CREDENTIALS_KEY ??= Buffer.alloc(32, 11).toString('base64');
