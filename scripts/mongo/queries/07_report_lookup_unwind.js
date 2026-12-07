print('=== Отчёт 1: Мероприятия и их исполнители ($lookup + $unwind) ===\n');

db.event_pages.createIndex(
  { 'event.status': 1 },
  { name: 'idx_event_status' }
);

print('Индексы под отчёт проверены/созданы: event_pages{event.status:1}\n');

const pipeline = [
  { $match: { 'event.status': { $in: ['published', 'finished'] } } },
  { $unwind: { path: '$performer_ids', preserveNullAndEmptyArrays: true } },
  { $lookup: {
      from: 'performers',
      localField: 'performer_ids',
      foreignField: '_id',
      as: 'performer_info'
  }},
  { $unwind: { path: '$performer_info', preserveNullAndEmptyArrays: true } },
  { $project: {
      _id: 0,
      event_id: '$_id',
      event_title: '$event.title',
      event_type: '$event.type',
      performer_name: { $ifNull: ['$performer_info.name', 'Не указан'] },
      performer_kind: { $ifNull: ['$performer_info.kind', 'Не указан'] }
  }},
  { $sort: { event_type: 1, event_title: 1, performer_name: 1 } },
  { $limit: 20 }
];

const results = db.event_pages.aggregate(pipeline).toArray();

print(`Найдено записей: ${results.length}\n`);
results.forEach(doc => {
  print(`[${doc.event_type.toUpperCase()}] "${doc.event_title}" — Исполнитель: ${doc.performer_name} (${doc.performer_kind})`);
});

print('\n✅ Отчёт 1 успешно выполнен.');