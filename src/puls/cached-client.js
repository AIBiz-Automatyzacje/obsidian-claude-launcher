'use strict';

// Pamięć odpowiedzi GET między przerysowaniami ekranu. Kliknięcie chipa albo rozwinięcie
// wiersza przerysowuje ekran z tymi samymi danymi — bez niej każde czekało na kilka
// zapytań do serwera. Zapis, zmiana wykryta w statusie i nawigacja czyszczą pamięć.

const TTL_MS = 30_000;

function createResponseCache(now = Date.now) {
  const entries = new Map();
  return {
    clear: () => entries.clear(),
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
          if (hit && now() - hit.at < TTL_MS) return hit.promise;
          const entry = { at: now(), promise: client.get(path) };
          entries.set(key, entry);
          // Błędu nie pamiętamy: „Spróbuj ponownie” musi naprawdę spróbować.
          entry.promise.then((res) => { if (!res.ok && entries.get(key) === entry) entries.delete(key); });
          return entry.promise;
        },
        post: mutate(client.post),
        put: mutate(client.put),
        del: mutate(client.del),
      };
    },
  };
}

module.exports = { createResponseCache, TTL_MS };
