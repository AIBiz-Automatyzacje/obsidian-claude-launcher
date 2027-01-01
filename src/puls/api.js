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
    runs: ({ jobId, limit = 20, status, hideRoutine = false, hideQuiet = false } = {}) => {
      const q = new URLSearchParams({ limit: String(limit), fields: 'meta' });
      if (jobId) q.set('job_id', String(jobId));
      if (status) q.set('status', status);
      if (hideRoutine) q.set('hide_routine', '1');
      if (hideQuiet) q.set('hide_quiet', '1');
      return client.get(`/api/runs?${q}`);
    },
    run: (runId) => client.get(`/api/runs/${id(runId)}`),
    killRun: (runId) => client.post(`/api/runs/${id(runId)}/kill`),
    env: () => client.get('/api/env'),
    // Krok 4: Użycie, Harmonogram, Ustawienia.
    usage: (days) => client.get(`/api/usage?days=${id(days)}`),
    schedule: ({ from, to, jobId }) => {
      const q = new URLSearchParams({ from, to });
      if (jobId) q.set('job_id', String(jobId));
      return client.get(`/api/schedule?${q}`);
    },
    scheduleDay: ({ date, jobId }) => {
      const q = new URLSearchParams({ date });
      if (jobId) q.set('job_id', String(jobId));
      return client.get(`/api/schedule/day?${q}`);
    },
    update: () => client.get('/api/update'),
    startUpdate: () => client.post('/api/update'),
    updateChannel: () => client.get('/api/settings/update-channel'),
    setUpdateChannel: (channel) => client.put('/api/settings/update-channel', { channel }),
    power: () => client.get('/api/settings/power'),
    setPower: (mode) => client.put('/api/settings/power', { keep_awake: mode }),
    concurrency: () => client.get('/api/settings/concurrency'),
    setConcurrency: (n) => client.put('/api/settings/concurrency', { max_concurrent: n }),
    notifications: () => client.get('/api/settings/notifications'),
    setNotifications: (fields) => client.put('/api/settings/notifications', fields),
    pushNotificationsToServer: () => client.post('/api/settings/notifications/push-to-vps'),
    // { action: 'reply' | 'close' | 'download', … } — opis w scripts/inbox/card-action.mjs.
    inboxAction: (body) => client.post('/api/inbox/actions', body),
    inboxMembers: () => client.get('/api/inbox/members'),
    serverStatus: () => client.get('/api/vps/status'),
  };
}

module.exports = { createPulsApi };
