// Пересчитывает компактный аналитический отчёт в отдельную коллекцию.
// Один документ с фиксированным _id заменяет весь предыдущий снимок.
const reportPipeline = [
  { $match: { 'rating.count': { $gt: 0 } } },
  { $facet: {
      by_type: [
        { $group: { _id: '$event.type', count: { $sum: 1 }, avg_rating: { $avg: '$rating.avg' } } },
        { $sort: { count: -1, _id: 1 } },
        { $project: { _id: 0, type: '$_id', count: 1, avg_rating: { $round: ['$avg_rating', 2] } } },
      ],
      by_rating_bucket: [
        { $bucket: {
            groupBy: '$rating.avg',
            boundaries: [0, 3.0, 4.0, 4.5, 5.01],
            default: 'Other',
            output: { count: { $sum: 1 }, avg_rating: { $avg: '$rating.avg' } },
          } },
        { $sort: { _id: 1 } },
        { $project: { _id: 0, range: '$_id', count: 1, avg_rating: { $round: ['$avg_rating', 2] } } },
      ],
      top_rated_events: [
        { $sort: { 'rating.avg': -1, 'rating.count': -1, _id: 1 } },
        { $limit: 5 },
        { $project: {
            _id: 0,
            event_id: '$_id',
            title: '$event.title',
            type: '$event.type',
            rating_avg: '$rating.avg',
            rating_count: '$rating.count',
          } },
      ],
    } },
  { $project: {
      _id: { $literal: 'summary' },
      by_type: 1,
      by_rating_bucket: 1,
      top_rated_events: 1,
      refreshed_at: '$$NOW',
      source_collection: { $literal: 'event_pages' },
    } },
  { $merge: { into: 'event_report_summary', on: '_id', whenMatched: 'replace', whenNotMatched: 'insert' } },
];

db.event_pages.aggregate(reportPipeline, { allowDiskUse: true });

const report = db.event_report_summary.findOne({ _id: 'summary' });
if (!report) throw new Error('Отчёт не сформирован: event_report_summary.summary отсутствует');
print(`Отчёт обновлён: ${report.refreshed_at.toISOString()}`);
print(`Типов: ${report.by_type.length}; диапазонов рейтинга: ${report.by_rating_bucket.length}; событий в топе: ${report.top_rated_events.length}`);
