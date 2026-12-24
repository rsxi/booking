# Результаты повторной проверки

Проверка исходного опубликованного GHCR-образа (commit 5173bb6): скачивание без авторизации, запуск его runtime и entrypoint в изолированной Linux-среде, PostgreSQL, health UP, весь API E2E и загрузка HTML/JS/CSS — SUCCESS.

После исправления сценария входа незарегистрированного пользователя:
- TypeScript strict type check: SUCCESS.
- Vite production build: SUCCESS.
- Maven package: SUCCESS.
- Java JUnit: 2 tests, 0 failures, 0 errors.
- React AuthForm and landing page: 4 tests, 0 failures.
- API E2E on the image runtime, using updated application build: SUCCESS.
- PASS: registration, login, invalid code and authentication boundary
- PASS: private admin calendars, stable public links and slots
- PASS: optional business name, working days, fixed 60-minute slots, invalid times and stable public link
- PASS: concurrent group capacity, cancellation and released slot
- PASS: individual slot concurrency, multi-business client account, schedule edit guard
- PASS: transactional outbox delivered all booking-created events to test receiver
- ALL SMOKE TESTS PASSED

- React SPA integration with actual backend: 1 full user-route test passed (administrator registration, public calendar, client booking and cancellation, released slot, webhook). This is a component-level DOM test, not an interactive Chrome session.
- Updated Docker image will be built by the repository's GitHub Actions; the published previous image was independently downloaded and executed as above.
