const events = db.event_pages.countDocuments({});
const performers = db.performers.countDocuments({});
const reviews = db.reviews.countDocuments({});

print(`event_pages=${events}, performers=${performers}, reviews=${reviews}`);

if (events === 0 && performers === 0 && reviews === 0) {
  print('CACHE_LAB_SEED_STATE=EMPTY');
} else if (events > 0 && performers > 0) {
  print('CACHE_LAB_SEED_STATE=READY');
} else {
  print('CACHE_LAB_SEED_STATE=PARTIAL');
}
