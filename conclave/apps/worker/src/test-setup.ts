// Ensure the worker captures non-empty test credentials when modules load.
process.env.OPENAI_API_KEY = 'sk-test-fake-key-for-unit-tests';
process.env.CONCLAVE_CREDENTIALS_KEY ??= Buffer.alloc(32, 11).toString('base64');
