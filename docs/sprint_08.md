## Реализация сценария Redis и персистентности
# Сценарий: Временное резервирование билетов. Используются две структуры: Hash (poster:stock:event:{id}) для учёта остатка и String с TTL (poster:reservation:...) для временной блокировки пользователя.
# Атомарность: Гарантируется Lua-скриптом, который выполняет проверку наличия, списание стока (HINCRBY) и установку блокировки (SET EX) как единую неразрывную операцию, полностью исключая race condition.
# Безопасность и надёжность: Настроен строгий ACL (пользователь poster_app ограничен паттернами poster:*, event:*, booking:* и лишён прав @dangerous). Выбран режим персистентности AOF (appendfsync everysec) для сохранения данных при сбоях.
# Как проверить:
make test-redis-restart — автоматическая проверка успешного восстановления данных из AOF после перезапуска контейнера.
curl -X POST http://localhost:8081/api/v1/events/1/reservations -b cookies.txt — первый запрос вернёт 201 Created, а повторный тем же пользователем мгновенно вернёт 409 Conflict, подтверждая работу атомарной блокировки.


## Интеграционное тестирование
Реализован полноценный интеграционный тест TestReservationIntegrationScenario в internal/api/integration_test.go.
Что проверяет: Полный HTTP-цикл: регистрация → создание события → инициализация Redis → успешное резервирование (201) → защита от дублей (409) → освобождение резерва (204) → проверка восстановления стока в Redis.
Как запустить: make setup (для поднятия БД), затем go test -v ./internal/api -run TestReservationIntegrationScenario.
Тест использует реальные подключения к PostgreSQL, MongoDB и Redis, эмулируя поведение реального клиента через httptest.Server.

make test-integration     ## Интеграционные тесты HTTP-сценариев (CRUD + атомарное резервирование)

make test-integration-count      ## Проверка идемпотентности: те же тесты дважды подряд (-count=2)



db.event_pages.updateMany(
  {},
  [
    {
      $set: {
        gallery: [
          { $switch: {
              branches: [
                { case: { $eq: ["$event.type", "concert"] },  then: "https://ponominalu.ru/media/i/536x360/36-89-3689f2ef03b759439e924dfac311758d.jpg" },
                { case: { $eq: ["$event.type", "lecture"] },  then: "https://avatars.dzeninfra.ru/get-zen_doc/271828/pub_685ae6e43834b13f50d463cd_685aeb38590b5e03dfe17105/scale_1200" },
                { case: { $eq: ["$event.type", "theatre"] },  then: "https://cdn.culture.ru/images/313e195e-1619-5433-8ba5-e2da2290a6a5" },
                { case: { $eq: ["$event.type", "festival"] }, then: "https://avatars.mds.yandex.net/i?id=9d8d489d89e99c325e61c465fc1712f4ee0c1c6d-3980708-images-thumbs&n=13" },
              ],
              default: "https://avatars.mds.yandex.net/i?id=2d8113cffd5acf1d96e8b7154da6becc_l-5332192-images-thumbs&n=13"
          }},
          { $switch: {
              branches: [
                { case: { $eq: ["$event.type", "concert"] },  then: "https://avatars.mds.yandex.net/i?id=89f95ad1232e1031441de64a13a9031e_l-5381901-images-thumbs&n=13" },
                { case: { $eq: ["$event.type", "lecture"] },  then: "https://avatars.mds.yandex.net/i?id=bf4e4e44482b29712a4f60e5e34ac22111285d42-9705232-images-thumbs&n=13" },
                { case: { $eq: ["$event.type", "theatre"] },  then: "https://avatars.mds.yandex.net/i?id=9648b2b532bd2d9432bee68204d41651_l-5326992-images-thumbs&n=13" },
                { case: { $eq: ["$event.type", "festival"] }, then: "https://avatars.mds.yandex.net/i?id=e71df400053676c4825ca9a25f047267_l-4320611-images-thumbs&n=13" },
              ],
              default: "https://avatars.mds.yandex.net/i?id=8d0924640f09c6489e8157fa0fe5ac1d_l-5026366-images-thumbs&n=13"
          }}
        ]
      }
    }
  ]
)