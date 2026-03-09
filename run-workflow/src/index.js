const crypto = require('crypto');
const core = require('@actions/core');
const { HttpClient } = require('@actions/http-client');

function extractBranch(ref) {
  if (!ref) return undefined;
  const match = ref.match(/^refs\/heads\/(.+)$/);
  return match ? match[1] : undefined;
}

function signPayload(body, secret) {
  const hmac = crypto.createHmac('sha256', secret);
  hmac.update(body);
  return 'sha256=' + hmac.digest('hex');
}

async function run() {
  const webhookUrl = core.getInput('webhook-url', { required: true });
  const webhookSecret = core.getInput('webhook-secret', { required: true });
  const payload = JSON.parse(core.getInput('payload') || '{}');

  core.setSecret(webhookSecret);

  const ref = process.env.GITHUB_REF;

  const enrichedPayload = {
    sha: process.env.GITHUB_SHA,
    ref,
    branch: extractBranch(ref),
    actor: process.env.GITHUB_ACTOR,
    repository: process.env.GITHUB_REPOSITORY,
    event_type: process.env.GITHUB_EVENT_NAME,
    workflow: process.env.GITHUB_WORKFLOW,
    run_id: process.env.GITHUB_RUN_ID,
    ...payload,
  };

  const body = JSON.stringify(enrichedPayload);
  const deliveryId = crypto.randomUUID();

  const client = new HttpClient('aisle-run-workflow');
  const headers = {
    'Content-Type': 'application/json',
    'X-Hub-Signature-256': signPayload(body, webhookSecret),
    'X-GitHub-Event': process.env.GITHUB_EVENT_NAME || 'push',
    'X-GitHub-Delivery': deliveryId,
  };

  // Use post() instead of postJson() to send the exact bytes we signed
  const response = await client.post(webhookUrl, body, headers);
  const responseBody = await response.readBody();
  const statusCode = response.message.statusCode;
  let result;
  try {
    result = JSON.parse(responseBody);
  } catch {
    result = responseBody;
  }

  if (statusCode === 202 || statusCode === 200) {
    const runId = result?.entrypoint_run_id;
    core.setOutput('run-id', runId);
    core.setOutput('status', result?.status || 'accepted');
    core.info(`Workflow triggered. Run ID: ${runId}`);
  } else {
    core.setFailed(`API returned ${statusCode}: ${JSON.stringify(result)}`);
  }
}

run().catch(err => core.setFailed(err.message));

module.exports = { run, extractBranch, signPayload };
