print('=== Отчёт 2: Сводная аналитика мероприятий ($facet + $bucket) ===\n');

const facetPipeline = [
  { $match: { 'rating.count': { $gt: 0 } } },

  { $facet: {
      by_type: [
        { $group: {
            _id: '$event.type',
            count: { $sum: 1 },
            avg_rating: { $avg: '$rating.avg' }
        }},
        { $sort: { count: -1 } },
        { $project: {
            _id: 0,
            type: '$_id',
            count: 1,
            avg_rating: { $round: ['$avg_rating', 2] }
        }}
      ],

      by_rating_bucket: [
        { $bucket: {
            groupBy: '$rating.avg',
            boundaries: [0, 3.0, 4.0, 4.5, 5.01],
            default: 'Other',
            output: {
              count: { $sum: 1 },
              avg_rating_in_bucket: { $avg: '$rating.avg' }
            }
          }
        },
        { $sort: { _id: 1 } }
      ],

      top_rated_events: [
        { $sort: { 'rating.avg': -1, 'rating.count': -1 } },
        { $limit: 5 },
        { $project: {
            _id: 0,
            title: '$event.title',
            type: '$event.type',
            rating_avg: '$rating.avg',
            rating_count: '$rating.count'
        }}
      ]
  }}
];

const facetResults = db.event_pages.aggregate(facetPipeline).toArray()[0];

print('--- 1. Распределение по типам мероприятий ---');
facetResults.by_type.forEach(item => {
  print(`Тип: ${item.type.padEnd(10)} | Количество: ${item.count} | Средний рейтинг: ${item.avg_rating}`);
});

print('\n--- 2. Распределение по рейтингу ($bucket) ---');
facetResults.by_rating_bucket.forEach(bucket => {
  const rangeLabel = bucket._id === 'Other' ? 'Другое' : `>= ${bucket._id}`;
  const avg = Math.round(bucket.avg_rating_in_bucket * 100) / 100;
  print(`Рейтинг ${rangeLabel.padEnd(10)} | Количество: ${bucket.count} | Ср. рейтинг в группе: ${avg}`);
});

print('\n--- 3. Топ-5 мероприятий по рейтингу ---');
facetResults.top_rated_events.forEach((event, index) => {
  print(`${index + 1}. "${event.title}" (${event.type}) — Рейтинг: ${event.rating_avg} (${event.rating_count} отзывов)`);
});

print('\n✅ Отчёт 2 успешно выполнен.');