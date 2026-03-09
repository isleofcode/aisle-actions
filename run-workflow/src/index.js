const core = require('@actions/core');
const { HttpClient } = require('@actions/http-client');

function extractBranch(ref) {
  if (!ref) return undefined;
  const match = ref.match(/^refs\/heads\/(.+)$/);
  return match ? match[1] : undefined;
}

async function run() {
  const webhookUrl = core.getInput('webhook-url', { required: true });
  const apiKey = core.getInput('api-key');
  const payload = JSON.parse(core.getInput('payload') || '{}');

  const ref = process.env.GITHUB_REF;

  const enrichedPayload = {
    sha: process.env.GITHUB_SHA,
    ref,
    branch: extractBranch(ref),
    actor: process.env.GITHUB_ACTOR,
    repository: process.env.GITHUB_REPOSITORY,
    event_name: process.env.GITHUB_EVENT_NAME,
    workflow: process.env.GITHUB_WORKFLOW,
    run_id: process.env.GITHUB_RUN_ID,
    ...payload,
  };

  if (apiKey) core.setSecret(apiKey);

  const client = new HttpClient('aisle-run-workflow');
  const headers = {
    ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
  };

  const response = await client.postJson(webhookUrl, enrichedPayload, headers);

  if (response.statusCode === 202 || response.statusCode === 200) {
    const runId = response.result?.entrypoint_run_id;
    core.setOutput('run-id', runId);
    core.setOutput('status', response.result?.status || 'accepted');
    core.info(`Workflow triggered. Run ID: ${runId}`);
  } else {
    core.setFailed(`API returned ${response.statusCode}: ${JSON.stringify(response.result)}`);
  }
}

run().catch(err => core.setFailed(err.message));

module.exports = { run, extractBranch };
