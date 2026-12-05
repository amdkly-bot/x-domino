import worker from './engine.js';

function query(statements, isBatch = false) {
  const operation = JSON.parse(AndroidDatabase.execute(JSON.stringify(statements), isBatch));
  if (operation.error) throw new Error(operation.error);
  return operation.results;
}

const db = {
  prepare(sql) {
    return {
      bind(...args) {
        const statement = kind => query([{ sql, args, kind }])[0];
        return {
          first: () => statement('all').results[0] ?? null,
          all: () => statement('all'),
          run: () => statement('run'),
          descriptor: { sql, args, kind: 'run' }
        };
      }
    };
  },
  batch(statements) {
    return query(statements.map(statement => statement.descriptor), true);
  }
};

window.dispatchDomino = async (id, envelope) => {
  try {
    const { method, path, headers, body } = JSON.parse(envelope);
    const request = new Request(location.origin + path, { method, headers, body: body ?? undefined });
    const response = await worker.fetch(request, { DB: db });
    AndroidDatabase.reply(id, JSON.stringify({ status: response.status, body: await response.text() }));
  } catch {
    AndroidDatabase.reply(id, JSON.stringify({ status: 500, body: '{"error":"تعذر تشغيل الغرفة المحلية."}' }));
  }
};

AndroidDatabase.ready();
