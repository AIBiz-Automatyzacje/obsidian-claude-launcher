'use strict';

// Pamięć odpowiedzi GET między przerysowaniami ekranu. Kliknięcie chipa albo rozwinięcie
// wiersza przerysowuje ekran z tymi samymi danymi — bez niej każde czekało na kilka
// zapytań do serwera. Zapis i zmiana wykryta w statusie czyszczą pamięć.
//
// Listy i kalendarz (INSTANT) po nawigacji pokazują od razu ostatnią znaną odpowiedź, a
// świeżą dociągają w tle; `onFresh` przerysowuje ekran tylko, gdy dane się zmieniły.
// Pojedyncza rutyna i ustawienia tu nie należą: formularz wypełniony starymi danymi
// nadpisałby przy zapisie zmianę zrobioną gdzie indziej.

const TTL_MS = 30_000;
const STALE_MAX_MS = 10 * 60_000;
const INSTANT = /^\/api\/(jobs|schedule|schedule\/day|usage|runs|runs\/recent)(\?|$)/;

function createResponseCache(now = Date.now, { onFresh = () => {} } = {}) {
  const entries = new Map();

  function load(client, path, key) {
    const entry = { at: now(), promise: client.get(path), stale: false };
    entries.set(key, entry);
    // Błędu nie pamiętamy: „Spróbuj ponownie” musi naprawdę spróbować.
    entry.promise.then((res) => { if (!res.ok && entries.get(key) === entry) entries.delete(key); });
    return entry;
  }

  function revalidate(client, path, key, old) {
    if (old.refreshing) return;
    old.refreshing = true;
    Promise.all([old.promise, client.get(path)]).then(([before, res]) => {
      // W międzyczasie zapis wyczyścił pamięć — ta odpowiedź może być sprzed zapisu.
      if (entries.get(key) !== old) return;
      if (res.ok) entries.set(key, { at: now(), promise: Promise.resolve(res), stale: false });
      else entries.delete(key);
      if (!res.ok || JSON.stringify(before.data) !== JSON.stringify(res.data)) onFresh();
    });
  }

  return {
    clear: () => entries.clear(),
    markStale: () => { for (const entry of entries.values()) entry.stale = true; },
    wrap(client) {
      const mutate = (call) => async (...args) => {
        try {
          return await call(...args);
        } finally {
          entries.clear();
        }
      };
      return {
        ...client,
        get(path) {
          const key = `${client.baseUrl}${path}`;
          const hit = entries.get(key);
          const age = hit ? now() - hit.at : Infinity;
          if (hit && !hit.stale && age < TTL_MS) return hit.promise;
          if (hit && INSTANT.test(path) && age < STALE_MAX_MS) {
            revalidate(client, path, key, hit);
            return hit.promise;
          }
          return load(client, path, key).promise;
        },
        post: mutate(client.post),
        put: mutate(client.put),
        del: mutate(client.del),
      };
    },
  };
}

module.exports = { createResponseCache, TTL_MS, STALE_MAX_MS };
