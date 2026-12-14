try {
  const status = rs.status();
  print(`Replica Set уже инициализирован: ${status.set}`);
} catch (error) {
  if (error.codeName !== "NotYetInitialized") throw error;
  const result = rs.initiate({
    _id: "rs0",
    members: [{ _id: 0, host: "mongo:27017" }],
  });
  if (result.ok !== 1) throw new Error(`Не удалось инициализировать rs0: ${tojson(result)}`);
  print("Replica Set rs0 инициализирован");
}
