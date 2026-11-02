import { vi } from 'vitest';

// Mock the OpenAI SDK at the module level so no real API calls are made
vi.mock('openai', () => {
  const mockCreate = vi.fn();
  const mockModelsList = vi.fn();
  return {
    default: class OpenAI {
      responses = { create: mockCreate };
      models = { list: mockModelsList };
      constructor(_config: { apiKey?: string; baseURL?: string }) {}
    },
  };
});

// Set a fake API key for tests
process.env.OPENAI_API_KEY = 'sk-test-fake-key-for-integration-tests';