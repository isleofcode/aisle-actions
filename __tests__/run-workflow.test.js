const crypto = require('crypto');
const core = require('@actions/core');
const { HttpClient } = require('@actions/http-client');

jest.mock('@actions/core');
jest.mock('@actions/http-client');

// Store original env
const originalEnv = process.env;

beforeEach(() => {
  jest.clearAllMocks();

  // Setup default GitHub env vars
  process.env = {
    ...originalEnv,
    GITHUB_REPOSITORY: 'org/repo',
    GITHUB_SHA: 'abc123',
    GITHUB_REF: 'refs/heads/main',
    GITHUB_ACTOR: 'octocat',
    GITHUB_WORKFLOW: 'CI',
    GITHUB_RUN_ID: '12345',
    GITHUB_EVENT_NAME: 'push',
  };

  // Default input values
  core.getInput.mockImplementation((name) => {
    const inputs = {
      'webhook-url': 'https://api.aisle.sh/run_aisle/entrypoints/ep-123',
      'webhook-secret': 'test-secret',
      'payload': '{}',
    };
    return inputs[name] || '';
  });
});

afterEach(() => {
  process.env = originalEnv;
});

function mockHttpResponse(statusCode, result) {
  const mockPost = jest.fn().mockResolvedValue({
    message: { statusCode },
    readBody: jest.fn().mockResolvedValue(JSON.stringify(result)),
  });
  HttpClient.mockImplementation(() => ({ post: mockPost }));
  return mockPost;
}

describe('run-workflow action', () => {
  test('calls API with correct URL and signature headers', async () => {
    const mockPost = mockHttpResponse(202, {
      entrypoint_run_id: 'run-456',
      status: 'accepted',
    });

    jest.isolateModules(() => {
      require('../run-workflow/src/index');
    });

    await new Promise(resolve => setTimeout(resolve, 0));

    expect(mockPost).toHaveBeenCalledWith(
      'https://api.aisle.sh/run_aisle/entrypoints/ep-123',
      expect.any(String),
      expect.objectContaining({
        'X-GitHub-Event': 'push',
        'X-GitHub-Delivery': expect.any(String),
        'X-Hub-Signature-256': expect.stringMatching(/^sha256=[a-f0-9]{64}$/),
      })
    );
  });

  test('computes valid HMAC-SHA256 signature over exact sent body', async () => {
    const mockPost = mockHttpResponse(202, {
      entrypoint_run_id: 'run-456',
      status: 'accepted',
    });

    jest.isolateModules(() => {
      require('../run-workflow/src/index');
    });

    await new Promise(resolve => setTimeout(resolve, 0));

    const sentBody = mockPost.mock.calls[0][1];
    const sentHeaders = mockPost.mock.calls[0][2];
    const signature = sentHeaders['X-Hub-Signature-256'];

    // Verify the signature matches the exact string body that was sent
    const expected = 'sha256=' + crypto.createHmac('sha256', 'test-secret').update(sentBody).digest('hex');
    expect(signature).toBe(expected);
  });

  test('sets run-id and status outputs on 202 response', async () => {
    mockHttpResponse(202, {
      entrypoint_run_id: 'run-456',
      status: 'accepted',
    });

    jest.isolateModules(() => {
      require('../run-workflow/src/index');
    });

    await new Promise(resolve => setTimeout(resolve, 0));

    expect(core.setOutput).toHaveBeenCalledWith('run-id', 'run-456');
    expect(core.setOutput).toHaveBeenCalledWith('status', 'accepted');
  });

  test('includes GitHub context as top-level fields', async () => {
    const mockPost = mockHttpResponse(202, {
      entrypoint_run_id: 'run-456',
      status: 'accepted',
    });

    jest.isolateModules(() => {
      require('../run-workflow/src/index');
    });

    await new Promise(resolve => setTimeout(resolve, 0));

    const sentPayload = JSON.parse(mockPost.mock.calls[0][1]);
    expect(sentPayload.sha).toBe('abc123');
    expect(sentPayload.ref).toBe('refs/heads/main');
    expect(sentPayload.branch).toBe('main');
    expect(sentPayload.actor).toBe('octocat');
    expect(sentPayload.repository).toBe('org/repo');
    expect(sentPayload.event_name).toBe('push');
    expect(sentPayload.workflow).toBe('CI');
    expect(sentPayload.run_id).toBe('12345');
  });

  test('extracts branch from refs/heads/ prefix', async () => {
    const mockPost = mockHttpResponse(202, {
      entrypoint_run_id: 'run-456',
      status: 'accepted',
    });

    jest.isolateModules(() => {
      require('../run-workflow/src/index');
    });

    await new Promise(resolve => setTimeout(resolve, 0));

    const sentPayload = JSON.parse(mockPost.mock.calls[0][1]);
    expect(sentPayload.branch).toBe('main');
  });

  test('sets branch to undefined for tag refs', async () => {
    process.env.GITHUB_REF = 'refs/tags/v1.0.0';

    const mockPost = mockHttpResponse(202, {
      entrypoint_run_id: 'run-456',
      status: 'accepted',
    });

    jest.isolateModules(() => {
      require('../run-workflow/src/index');
    });

    await new Promise(resolve => setTimeout(resolve, 0));

    const sentPayload = JSON.parse(mockPost.mock.calls[0][1]);
    expect(sentPayload.branch).toBeUndefined();
    expect(sentPayload.ref).toBe('refs/tags/v1.0.0');
  });

  test('payload fields override GitHub context', async () => {
    core.getInput.mockImplementation((name) => {
      const inputs = {
        'webhook-url': 'https://api.aisle.sh/run_aisle/entrypoints/ep-123',
        'webhook-secret': 'test-secret',
        'payload': '{"actor": "custom-actor", "environment": "production"}',
      };
      return inputs[name] || '';
    });

    const mockPost = mockHttpResponse(202, {
      entrypoint_run_id: 'run-456',
      status: 'accepted',
    });

    jest.isolateModules(() => {
      require('../run-workflow/src/index');
    });

    await new Promise(resolve => setTimeout(resolve, 0));

    const sentPayload = JSON.parse(mockPost.mock.calls[0][1]);
    expect(sentPayload.actor).toBe('custom-actor');
    expect(sentPayload.environment).toBe('production');
    expect(sentPayload.sha).toBe('abc123');
  });

  test('fails the action on non-2xx response', async () => {
    mockHttpResponse(500, { error: 'Internal Server Error' });

    jest.isolateModules(() => {
      require('../run-workflow/src/index');
    });

    await new Promise(resolve => setTimeout(resolve, 0));

    expect(core.setFailed).toHaveBeenCalledWith(
      expect.stringContaining('500')
    );
  });

  test('fails the action when API is unreachable', async () => {
    HttpClient.mockImplementation(() => ({
      post: jest.fn().mockRejectedValue(new Error('ECONNREFUSED')),
    }));

    jest.isolateModules(() => {
      require('../run-workflow/src/index');
    });

    await new Promise(resolve => setTimeout(resolve, 0));

    expect(core.setFailed).toHaveBeenCalledWith('ECONNREFUSED');
  });

  test('masks webhook-secret in logs', async () => {
    mockHttpResponse(202, { entrypoint_run_id: 'run-456', status: 'accepted' });

    jest.isolateModules(() => {
      require('../run-workflow/src/index');
    });

    await new Promise(resolve => setTimeout(resolve, 0));

    expect(core.setSecret).toHaveBeenCalledWith('test-secret');
  });

  test('sends unique X-GitHub-Delivery per request', async () => {
    const mockPost = mockHttpResponse(202, {
      entrypoint_run_id: 'run-456',
      status: 'accepted',
    });

    jest.isolateModules(() => {
      require('../run-workflow/src/index');
    });

    await new Promise(resolve => setTimeout(resolve, 0));

    const deliveryId = mockPost.mock.calls[0][2]['X-GitHub-Delivery'];
    expect(deliveryId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  });

  test('handles empty/missing payload gracefully', async () => {
    core.getInput.mockImplementation((name) => {
      const inputs = {
        'webhook-url': 'https://api.aisle.sh/run_aisle/entrypoints/ep-123',
        'webhook-secret': 'test-secret',
        'payload': '',
      };
      return inputs[name] || '';
    });

    const mockPost = mockHttpResponse(202, {
      entrypoint_run_id: 'run-456',
      status: 'accepted',
    });

    jest.isolateModules(() => {
      require('../run-workflow/src/index');
    });

    await new Promise(resolve => setTimeout(resolve, 0));

    const sentPayload = JSON.parse(mockPost.mock.calls[0][1]);
    expect(sentPayload.sha).toBe('abc123');
    expect(sentPayload.repository).toBe('org/repo');
  });

  test('handles 200 response as success', async () => {
    mockHttpResponse(200, {
      entrypoint_run_id: 'run-789',
      status: 'completed',
    });

    jest.isolateModules(() => {
      require('../run-workflow/src/index');
    });

    await new Promise(resolve => setTimeout(resolve, 0));

    expect(core.setOutput).toHaveBeenCalledWith('run-id', 'run-789');
    expect(core.setOutput).toHaveBeenCalledWith('status', 'completed');
    expect(core.setFailed).not.toHaveBeenCalled();
  });
});
