import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import AdmZip from 'adm-zip';
dotenv.config();

const app = express();
app.use(cors());
app.use(express.json());

let runtimeConfig = {
  token: process.env.GITHUB_TOKEN || '',
  owner: process.env.GITHUB_OWNER || '',
  repo: process.env.GITHUB_REPO || '',
  workflowId: process.env.GITHUB_WORKFLOW_ID || 'api-tests.yml',
  ref: process.env.GITHUB_REF || 'master'
};

const headers = () => ({
  Accept: 'application/vnd.github+json',
  Authorization: `Bearer ${runtimeConfig.token}`,
  'X-GitHub-Api-Version': '2022-11-28'
});
const api = (path) => `https://api.github.com/repos/${runtimeConfig.owner}/${runtimeConfig.repo}${path}`;
const configured = () => runtimeConfig.token && runtimeConfig.owner && runtimeConfig.repo;

app.get('/api/config', (_req, res) => res.json({
  owner: runtimeConfig.owner, repo: runtimeConfig.repo,
  workflowId: runtimeConfig.workflowId, ref: runtimeConfig.ref,
  tokenConfigured: Boolean(runtimeConfig.token)
}));

app.post('/api/config', (req, res) => {
  const { token, owner, repo, workflowId, ref } = req.body;
  const normalizedOwner = String(owner || '').trim();
  const normalizedRepo = String(repo || '').trim();
  if (!normalizedOwner || !normalizedRepo) {
    return res.status(400).json({ error: 'Repository owner and repository name are required.' });
  }
  if (/\s/.test(normalizedOwner) || /[\/\\]/.test(normalizedOwner)) {
    return res.status(400).json({ error: 'Repository owner must be the GitHub username or organization name, without spaces or a URL.' });
  }
  if (/\s/.test(normalizedRepo) || /[\/\\]/.test(normalizedRepo)) {
    return res.status(400).json({ error: 'Repository name must contain only the repository name, without spaces or a URL.' });
  }
  runtimeConfig = {
    token: String(token || runtimeConfig.token).trim(),
    owner: normalizedOwner, repo: normalizedRepo,
    workflowId: String(workflowId || 'api-tests.yml').trim(), ref: String(ref || 'main').trim()
  };
  res.json({ ok: true, tokenConfigured: Boolean(runtimeConfig.token) });
});

app.get('/api/connection', async (_req, res) => {
  if (!configured()) return res.status(400).json({ error: 'Add GitHub token, owner and repository in GitHub Configuration.' });
  try {
    const r = await fetch(api(''), { headers: headers() });
    const data = await r.json();
    if (!r.ok) return res.status(r.status).json({ error: data.message || 'GitHub connection failed' });
    res.json({ ok: true, fullName: data.full_name, private: data.private, defaultBranch: data.default_branch });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/workflows', async (_req, res) => {
  if (!configured()) return res.status(400).json({ error: 'GitHub is not configured.' });
  try {
    const r = await fetch(api('/actions/workflows'), { headers: headers() });
    const data = await r.json();
    if (!r.ok) return res.status(r.status).json({ error: data.message });
    res.json(data.workflows || []);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/run', async (req, res) => {
  if (!configured()) return res.status(400).json({ error: 'GitHub is not configured.' });
  const { workflowId, ref, feature, environment, api_base_url } = req.body;
  try {
    const r = await fetch(api(`/actions/workflows/${encodeURIComponent(workflowId || runtimeConfig.workflowId)}/dispatches`), {
      method: 'POST', headers: { ...headers(), 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ref: ref || runtimeConfig.ref,
        inputs: {
          feature: feature || 'full-suite',
          environment: environment || 'tst',
          api_base_url: api_base_url || 'https://dummyjson.com'
        }
      })
    });
    if (!r.ok) {
      const data = await r.json().catch(() => ({}));
      const message = data.message || `GitHub returned ${r.status}.`;
      if (r.status === 403 || (r.status === 422 && /ref|workflow|resource/i.test(message))) {
        return res.status(r.status).json({
          error: `${message} Grant Actions: Read and write to the PAT. For a classic PAT, also grant repo and workflow scopes.`
        });
      }
      return res.status(r.status).json({ error: message });
    }
    res.json({ ok: true, message: 'Workflow dispatch accepted by GitHub Actions. Refresh runs in a few seconds.' });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/runs', async (_req, res) => {
  if (!configured()) return res.status(400).json({ error: 'GitHub is not configured.' });
  try {
    const r = await fetch(api('/actions/runs?per_page=20'), { headers: headers() });
    const data = await r.json();
    if (!r.ok) return res.status(r.status).json({ error: data.message });
    res.json(data.workflow_runs || []);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/runs/:runId/logs', async (req, res) => {
  if (!configured()) return res.status(400).json({ error: 'GitHub is not configured.' });
  try {
    const jobsResponse = await fetch(api(`/actions/runs/${req.params.runId}/jobs?per_page=100`), { headers: headers() });
    const jobsData = await jobsResponse.json();
    if (!jobsResponse.ok) return res.status(jobsResponse.status).json({ error: jobsData.message });

    const jobs = [];
    for (const job of jobsData.jobs || []) {
      const steps = (job.steps || []).map(step => ({
        name: step.name,
        status: step.status,
        conclusion: step.conclusion,
        started_at: step.started_at,
        completed_at: step.completed_at,
        number: step.number
      }));
      jobs.push({
        id: job.id,
        name: job.name,
        status: job.status,
        conclusion: job.conclusion,
        started_at: job.started_at,
        completed_at: job.completed_at,
        runner_name: job.runner_name,
        steps
      });
    }

    let textLogs = '';
    const logsResponse = await fetch(api(`/actions/runs/${req.params.runId}/logs`), {
      headers: { ...headers(), Accept: 'application/vnd.github+json' },
      redirect: 'follow'
    });
    if (logsResponse.ok) {
      if (logsResponse.headers.get('content-type')?.includes('application/json')) {
        const logsData = await logsResponse.json();
        textLogs = logsData.message || '';
      } else {
        textLogs = 'GitHub redirected the full run log as a downloadable archive. Use the downloaded archive for raw job output.';
      }
    }

    res.json({ jobs, textLogs });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/artifacts/:runId', async (req, res) => {
  if (!configured()) return res.status(400).json({ error: 'GitHub is not configured.' });
  try {
    const r = await fetch(api(`/actions/runs/${req.params.runId}/artifacts`), { headers: headers() });
    const data = await r.json();
    if (!r.ok) return res.status(r.status).json({ error: data.message });
    res.json(data.artifacts || []);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/artifacts/:runId/:artifactId/download', async (req, res) => {
  if (!configured()) return res.status(400).json({ error: 'GitHub is not configured.' });
  try {
    const r = await fetch(api(`/actions/artifacts/${req.params.artifactId}/zip`), {
      headers: headers(),
      redirect: 'follow'
    });
    if (!r.ok) return res.status(r.status).json({ error: 'Artifact download failed.' });
    res.setHeader('Content-Type', r.headers.get('content-type') || 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${req.params.artifactId}.zip"`);
    res.send(Buffer.from(await r.arrayBuffer()));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

const summarizeJson = (data) => {
  if (!data) return null;
  if (Array.isArray(data)) {
    let passed = 0, failed = 0, skipped = 0;
    const scenarios = [];
    data.forEach(feature => {
      (feature.elements || []).forEach(element => {
        const statuses = (element.steps || []).map(step => step.result?.status).filter(Boolean);
        const status = statuses.includes('failed') ? 'failed' : statuses.includes('undefined') ? 'failed' : statuses.every(value => value === 'passed') ? 'passed' : 'skipped';
        if (status === 'passed') passed++;
        else if (status === 'failed') failed++;
        else skipped++;
        scenarios.push({ name: element.name || feature.name || 'Unnamed scenario', status, duration: 0 });
      });
    });
    if (scenarios.length) return { passed, failed, skipped, total: scenarios.length, tests: scenarios };
  }
  if (typeof data === 'object') {
    if (data.stats || data.summary) {
      const stats = data.stats || data.summary;
      const passed = Number(stats.passes ?? stats.passed ?? 0);
      const failed = Number(stats.failures ?? stats.failed ?? 0);
      const skipped = Number(stats.skipped ?? stats.pending ?? 0);
      const total = Number(stats.tests ?? stats.total ?? passed + failed + skipped);
      return { passed, failed, skipped, total, tests: [] };
    }
    if (data.passed !== undefined || data.failed !== undefined || data.skipped !== undefined) {
      const passed = Number(data.passed || 0), failed = Number(data.failed || 0), skipped = Number(data.skipped || 0);
      return { passed, failed, skipped, total: Number(data.total ?? passed + failed + skipped), tests: Array.isArray(data.tests) ? data.tests : [] };
    }
  }
  return null;
};

app.get('/api/artifacts/:runId/summary', async (req, res) => {
  if (!configured()) return res.status(400).json({ error: 'GitHub is not configured.' });
  try {
    const artifactsResponse = await fetch(api(`/actions/runs/${req.params.runId}/artifacts`), { headers: headers() });
    const artifactsData = await artifactsResponse.json();
    if (!artifactsResponse.ok) return res.status(artifactsResponse.status).json({ error: artifactsData.message });
    const summaries = [];
    const tests = [];
    for (const artifact of artifactsData.artifacts || []) {
      if (artifact.expired) continue;
      const archiveResponse = await fetch(api(`/actions/artifacts/${artifact.id}/zip`), { headers: headers(), redirect: 'follow' });
      if (!archiveResponse.ok) continue;
      const zip = new AdmZip(Buffer.from(await archiveResponse.arrayBuffer()));
      for (const entry of zip.getEntries()) {
        if (entry.isDirectory || !entry.entryName.toLowerCase().endsWith('.json')) continue;
        try {
          const data = JSON.parse(entry.getData().toString('utf8'));
          const summary = summarizeJson(data);
          if (summary) {
            summaries.push({ artifact: artifact.name, file: entry.entryName, ...summary });
            tests.push(...summary.tests.map(test => ({ ...test, artifact: artifact.name })));
          } else if (Array.isArray(data) && data[0]?.status && data[0]?.name) {
            let passed = 0, failed = 0, skipped = 0;
            data.forEach(test => {
              if (test.status === 'passed' || test.status === 'PASSED') passed++;
              else if (test.status === 'failed' || test.status === 'FAILED' || test.status === 'broken') failed++;
              else skipped++;
              tests.push({ name: test.name, status: String(test.status).toLowerCase(), duration: test.stop && test.start ? test.stop - test.start : 0, artifact: artifact.name });
            });
            summaries.push({ artifact: artifact.name, file: entry.entryName, passed, failed, skipped, total: passed + failed + skipped, tests: [] });
          }
        } catch {}
      }
    }
    const totals = summaries.reduce((acc, summary) => ({
      passed: acc.passed + summary.passed,
      failed: acc.failed + summary.failed,
      skipped: acc.skipped + summary.skipped,
      total: acc.total + summary.total
    }), { passed: 0, failed: 0, skipped: 0, total: 0 });
    res.json({ summaries, tests, ...totals, artifacts: artifactsData.artifacts || [] });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/test-cases', async (_req, res) => {
  if (!configured()) return res.status(400).json({ error: 'GitHub is not configured.' });
  try {
    const runsResponse = await fetch(api('/actions/runs?per_page=20'), { headers: headers() });
    const runsData = await runsResponse.json();
    if (!runsResponse.ok) return res.status(runsResponse.status).json({ error: runsData.message });
    const completedRun = (runsData.workflow_runs || []).find(run =>
      run.status === 'completed' &&
      String(run.path || '').endsWith(runtimeConfig.workflowId)
    );
    if (!completedRun) {
      return res.json({ run: null, cases: [], source: 'No completed workflow run found.' });
    }

    const artifactsResponse = await fetch(api(`/actions/runs/${completedRun.id}/artifacts`), { headers: headers() });
    const artifactsData = await artifactsResponse.json();
    if (!artifactsResponse.ok) return res.status(artifactsResponse.status).json({ error: artifactsData.message });

    const cases = [];
    for (const artifact of artifactsData.artifacts || []) {
      if (artifact.expired) continue;
      const archiveResponse = await fetch(api(`/actions/artifacts/${artifact.id}/zip`), { headers: headers(), redirect: 'follow' });
      if (!archiveResponse.ok) continue;
      const zip = new AdmZip(Buffer.from(await archiveResponse.arrayBuffer()));
      for (const entry of zip.getEntries()) {
        if (entry.isDirectory || !entry.entryName.toLowerCase().endsWith('.json')) continue;
        try {
          const data = JSON.parse(entry.getData().toString('utf8'));
          if (Array.isArray(data)) {
            data.forEach(feature => {
              (feature.elements || []).forEach(element => {
                const statuses = (element.steps || []).map(step => step.result?.status).filter(Boolean);
                const status = statuses.includes('failed') ? 'Failed'
                  : statuses.includes('undefined') ? 'Failed'
                  : statuses.every(value => value === 'passed') ? 'Passed'
                  : 'Skipped';
                const duration = (element.steps || []).reduce((total, step) => total + (step.result?.duration || 0), 0) / 1000000;
                cases.push({
                  id: element.id || `${feature.name}-${element.name}`,
                  name: element.name || 'Unnamed scenario',
                  area: feature.name || 'API',
                  tags: (element.tags || []).map(tag => tag.name).join(' ') || '@api',
                  status,
                  duration: duration ? `${(duration / 1000).toFixed(1)}s` : '—'
                });
              });
            });
          }
        } catch {}
      }
    }

    const uniqueCases = Array.from(new Map(cases.map(testCase => [testCase.id || testCase.name, testCase])).values());
    res.json({
      run: {
        id: completedRun.id,
        name: completedRun.name,
        conclusion: completedRun.conclusion,
        created_at: completedRun.created_at,
        head_branch: completedRun.head_branch,
        html_url: completedRun.html_url
      },
      cases: uniqueCases,
      source: uniqueCases.length ? 'Latest completed GitHub Actions artifact report' : 'No supported JSON report found in the latest run.'
    });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

const port = process.env.PORT || 4000;
app.listen(port, () => console.log(`API server listening on http://localhost:${port}`));