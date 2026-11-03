// Ensure the worker captures a non-empty test key when its module loads.
process.env.OPENAI_API_KEY = 'sk-test-fake-key-for-unit-tests';
