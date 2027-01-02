'use strict';

// Dzień i tydzień w Kalendarzu: podział przebiegów na grupy, skrót dnia pod miesiącem
// i siatka tygodnia (rutyna × dzień). Czyste funkcje na odpowiedzi /api/schedule/day.

const { describeStatus } = require('./run-status');
const { describeCron, parseCron } = require('./schedule');
const { groupPlanned, dayKey, parseDayKey, MONTHS_GENITIVE } = require('./calendar');

const isBusy = (run) => run.status === 'running' || run.status === 'queued';
const isFailed = (run) => describeStatus(run.status).tone === 'danger';

// Każdy przebieg trafia do dokładnie jednej grupy; plan stoi osobno.
function dayGroups({ runs, planned }) {
  const groups = { failed: [], attention: [], busy: [], done: [], skipped: [], planned: groupPlanned(planned) };
  for (const run of runs) {
    if (isFailed(run)) groups.failed.push(run);
    else if (describeStatus(run.status).tone === 'attention') groups.attention.push(run);
    else if (isBusy(run)) groups.busy.push(run);
    else if (run.status === 'skipped') groups.skipped.push(run);
    else groups.done.push(run);
  }
  return groups;
}

// Skrót dnia pod kalendarzem: najpierw problemy, potem to, co trwa i co dopiero ruszy,
// a na końcu najnowsze zrobione.
function dayPreview(day, limit = 3) {
  const g = dayGroups(day);
  const rows = [
    ...[...g.failed, ...g.attention, ...g.busy].map((run) => ({ run })),
    ...g.planned.map((plan) => ({ plan })),
    ...[...g.done].reverse().map((run) => ({ run })),
    ...g.skipped.map((run) => ({ run })),
  ];
  return rows.slice(0, limit);
}

function dayCounts({ runs, planned }) {
  // Pominięte i czekające nie są przebiegami (tak samo liczy je kalendarz miesiąca).
  const done = runs.filter((r) => r.status !== 'skipped' && r.status !== 'queued').length;
  return { done, failed: runs.filter(isFailed).length, planned: planned.length };
}

const shiftDay = (key, days) => {
  const d = parseDayKey(key);
  return dayKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() + days));
};

// Siedem dni od poniedziałku tygodnia, w którym jest `key`.
function weekDays(key) {
  const monday = shiftDay(key, -((parseDayKey(key).getDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => shiftDay(monday, i));
}

// „14–20 grudnia”, a na przełomie miesięcy „28 grudnia – 3 stycznia”.
function weekLabel(days) {
  const [a, b] = [parseDayKey(days[0]), parseDayKey(days[days.length - 1])];
  const month = (d) => MONTHS_GENITIVE[d.getMonth()];
  return a.getMonth() === b.getMonth()
    ? `${a.getDate()}–${b.getDate()} ${month(b)}`
    : `${a.getDate()} ${month(a)} – ${b.getDate()} ${month(b)}`;
}

// Stan rutyny w jednym dniu. Porażka wygrywa z późniejszym sukcesem, bo właśnie jej się
// tu szuka; sam plan, kolejka i trwający przebieg to jeszcze nie „zrobione”.
function dayMark(runs, planned) {
  if (runs.some(isFailed)) return 'failed';
  if (runs.some((r) => describeStatus(r.status).tone === 'attention')) return 'attention';
  if (runs.some((r) => !isBusy(r) && r.status !== 'skipped')) return 'done';
  return planned.length || runs.some(isBusy) ? 'plan' : '';
}

// days: [{ date, runs, planned }]. Wiersz dostaje tylko rutyna, która w tym tygodniu działała
// albo ma działać. Przebiegi usuniętej rutyny nie mają wiersza.
function weekRows(days, jobs) {
  return jobs
    .map((job) => ({
      job,
      marks: days.map((day) => dayMark(day.runs.filter((r) => r.job_id === job.id), day.planned.filter((p) => p.job_id === job.id))),
    }))
    .filter(({ marks }) => marks.some(Boolean));
}

// Najbliższe zaplanowane przebiegi, rutyna najwyżej raz dziennie.
function nextPlanned(days, limit = 3) {
  return days.flatMap((day) => groupPlanned(day.planned)).slice(0, limit);
}

// Krótko, kiedy rutyna działa. Dni tygodnia widać w kolumnach, więc zostaje sama godzina.
function whenLabel(job) {
  const spec = parseCron(job.cron_expr);
  if (spec.kind === 'manual') return job.webhook_token ? 'na sygnał' : 'ręcznie';
  if (spec.time) return spec.time;
  if (spec.kind === 'interval') return `co ${spec.minutes} min`;
  if (spec.kind === 'hourly') return 'co godzinę';
  return describeCron(job.cron_expr);
}

module.exports = { dayGroups, dayPreview, dayCounts, dayMark, shiftDay, weekDays, weekLabel, weekRows, nextPlanned, whenLabel };
