const hello = db.adminCommand({ hello: 1 });

if (!hello.isWritablePrimary) {
  throw new Error('MongoDB не находится в состоянии PRIMARY');
}

const report = db.event_report_summary.findOne({ _id: 'summary' });

if (!report) {
  throw new Error('Материализованный отчёт отсутствует');
}

print('Replica Set: PRIMARY');
print('Материализованный отчёт: OK');
print(`Обновлён: ${report.refreshed_at.toISOString()}`);
