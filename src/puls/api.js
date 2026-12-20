'use strict';

// Wywołania API Pulsa używane przez ekrany. Cienka warstwa nad klientem: ścieżki i
// kształt ciał w jednym miejscu, żeby ekran nie składał URL-i sam.

function createPulsApi(client) {
  const id = (v) => encodeURIComponent(String(v));
  return {
    status: () => client.get('/api/status'),
    jobs: () => client.get('/api/jobs'),
    job: (jobId) => client.get(`/api/jobs/${id(jobId)}`),
    createJob: (fields) => client.post('/api/jobs', fields),
    updateJob: (jobId, fields) => client.put(`/api/jobs/${id(jobId)}`, fields),
    deleteJob: (jobId) => client.del(`/api/jobs/${id(jobId)}`),
    toggleJob: (jobId) => client.post(`/api/jobs/${id(jobId)}/toggle`),
    // Ręczne uruchomienie = „Uruchom test”: nigdy nie jest ciche (plan 2.0, #7).
    triggerJob: (jobId) => client.post(`/api/jobs/${id(jobId)}/trigger`),
    createWebhook: (jobId) => client.post(`/api/jobs/${id(jobId)}/webhook`),
    deleteWebhook: (jobId) => client.del(`/api/jobs/${id(jobId)}/webhook`),
    skills: () => client.get('/api/skills'),
    recentRuns: (perJob = 5) => client.get(`/api/runs/recent?per_job=${id(perJob)}`),
    runs: ({ jobId, limit = 20, status } = {}) => {
      const q = new URLSearchParams({ limit: String(limit), fields: 'meta' });
      if (jobId) q.set('job_id', String(jobId));
      if (status) q.set('status', status);
      return client.get(`/api/runs?${q}`);
    },
    run: (runId) => client.get(`/api/runs/${id(runId)}`),
    killRun: (runId) => client.post(`/api/runs/${id(runId)}/kill`),
    env: () => client.get('/api/env'),
  };
}

module.exports = { createPulsApi };
