const core = require('@actions/core');
const { HttpClient } = require('@actions/http-client');

async function run() {
  const entrypointId = core.getInput('entrypoint-id', { required: true });
  const apiKey = core.getInput('api-key');
  const apiUrl = core.getInput('api-url');
  const payload = JSON.parse(core.getInput('payload') || '{}');

  // Inject GitHub context into payload
  const enrichedPayload = {
    ...payload,
    _github: {
      repository: process.env.GITHUB_REPOSITORY,
      sha: process.env.GITHUB_SHA,
      ref: process.env.GITHUB_REF,
      actor: process.env.GITHUB_ACTOR,
      workflow: process.env.GITHUB_WORKFLOW,
      run_id: process.env.GITHUB_RUN_ID,
      event_name: process.env.GITHUB_EVENT_NAME,
    },
  };

  if (apiKey) core.setSecret(apiKey);

  const client = new HttpClient('aisle-run-workflow');
  const url = `${apiUrl}/run_aisle/entrypoints/${entrypointId}`;
  const headers = {
    ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
  };

  const response = await client.postJson(url, enrichedPayload, headers);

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

module.exports = { run };
