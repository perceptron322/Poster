const status = db.adminCommand({ replSetGetStatus: 1 });

if (status.ok === 1) {
  print('Replica Set уже инициализирован');
} else if (status.code === 94 || status.codeName === 'NotYetInitialized') {
  const result = rs.initiate({
    _id: 'rs0',
    members: [{ _id: 0, host: 'mongo:27017' }],
  });

  if (result.ok !== 1) {
    throw new Error(`Не удалось инициализировать Replica Set: ${JSON.stringify(result)}`);
  }

  print('Replica Set rs0 инициализирован');
} else {
  throw new Error(`Ошибка проверки Replica Set: ${JSON.stringify(status)}`);
}
