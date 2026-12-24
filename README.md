# Запись.онлайн — прототип сервиса онлайн-записи

Работающий MVP для сервисного бизнеса: регистрация администратора и клиента по телефону, настройка недельного расписания, публичная ссылка, индивидуальные и групповые записи, личный кабинет клиента, отмена и имитация внешнего webhook-получателя.

**Стек:** JHipster 9.5.0, Java 21, Spring Boot 4.2, Spring Security JWT, React + TypeScript (Vite), PostgreSQL 17, Liquibase, Docker, GitHub Actions / GHCR.

> Только демонстрационный режим. Код подтверждения **0000**, настоящие SMS не отправляются. При запуске опубликуйте порт только на localhost. Не публикуйте этот демо-сервис в открытом интернете и не вводите реальные персональные данные.

## 1. Открытие исходников в IntelliJ IDEA и тесты

1. Распакуйте архив, откройте папку `booking-demo` в IntelliJ IDEA как Maven-проект (`pom.xml`).
2. Установите Project SDK: Java 21. Дождитесь импорта Maven.
3. Запустите класс `AppointmentServiceTest` в `src/test/java/com/example/booking/appointments`. Он не требует PostgreSQL или Docker: 2 unit-теста телефона и расчёта слотов.

Тот же запуск из терминала проекта:

```bash
./mvnw -Dskip.installnodenpm -Dskip.npm -Dspotless.skip=true -Dcheckstyle.skip=true test
```

Node.js 24 понадобится для локальной сборки интерфейса; для unit-тестов он не нужен. Для полноценной сборки из исходников (не требуется, если образ собирает GitHub Actions):

```bash
bash scripts/build.sh
docker build -t booking-demo:local .
docker run --rm -p 127.0.0.1:8080:8080 booking-demo:local
```

## 2. Push в GitHub и создание публичного образа

1. Создайте новый **публичный пустой** репозиторий (например, `booking-demo`).
2. В каталоге с `pom.xml` и `.github/workflows/publish.yml` выполните:

```bash
git init -b main
git add .
git commit -m "Initial booking service prototype"
git remote add origin https://github.com/OWNER/REPO.git
git push -u origin main
```

3. Во вкладке **Actions** запустится `Test and publish booking image`. Workflow:
   - устанавливает Java 21 и Node.js 24;
   - проверяет типы React, запускает 4 теста формы входа, собирает frontend и backend, запускает 2 Java unit-теста;
   - собирает **один** Docker-образ с приложением и PostgreSQL;
   - запускает этот образ через `docker run`, выполняет HTTP E2E-сценарии (включая параллельные запросы) и проверяет пользовательский маршрут React с реальным backend;
   - только после успеха публикует образы `linux/amd64` и `linux/arm64` в `ghcr.io/owner/repo:latest` и `sha-<commit>`.
   - PR проходят сборку и тесты, но не публикуют образы.

Workflow использует встроенный `GITHUB_TOKEN` с `packages: write`; отдельные токены или секреты заводить не нужно. Убедитесь, что GitHub Actions разрешены в настройках репозитория.

4. **Один раз после первой публикации**: на GitHub откройте **Packages → пакет → Package settings → Danger Zone → Change visibility → Public**. Публичность исходного репозитория сама по себе не делает пакет публичным. Публичный пакет позволяет скачивать образ без входа. [Документация GitHub](https://docs.github.com/en/packages/learn-github-packages/configuring-a-packages-access-control-and-visibility).

Предыдущая версия успешно опубликована в GHCR. После push исправленной версии workflow повторит сборку и проверки.

## 3. Запуск одного готового образа (команда для проверяющего)

На машине проверяющего требуется только Docker Desktop / Docker Engine. Java, Node.js, Git, Maven и Compose **не нужны**. Если Docker не установлен, скачайте [Docker Desktop](https://www.docker.com/products/docker-desktop/), установите и запустите его.

```bash
docker run --rm --pull=always -p 127.0.0.1:8080:8080 ghcr.io/rsxi/booking:latest
```

Подождите около 30–60 секунд, откройте [http://localhost:8080](http://localhost:8080). Код подтверждения **0000**.

В одной команде запускаются backend, frontend и встроенный PostgreSQL (база создаётся и мигрируется автоматически). Вариант выше временный: остановка контейнера удалит его анонимный том. Для сохранения данных:

```bash
docker run -d --name booking-demo --stop-timeout 30 -p 127.0.0.1:8080:8080 -v booking-demo-data:/var/lib/postgresql/data ghcr.io/rsxi/booking:latest
docker logs -f booking-demo
```

Остановка: `docker stop booking-demo`; повторный запуск: `docker start booking-demo`. На Apple Silicon будет автоматически выбран ARM64-образ после публикации multi-arch.

Для ручной проверки: [TEST-SCENARIOS.md](TEST-SCENARIOS.md) (15 сценариев). Начните с кнопки «Регистрация администратора»; «Войти» предназначена для уже зарегистрированного номера. Автоматический API-тест работающего образа:

```bash
python3 scripts/smoke_test.py
```

Скрипт создаёт синтетические аккаунты и записи; не запускайте его на рабочей базе.

## 4. Как устроено приложение

```text
React SPA (public calendar / admin / client)
                    |
                    | HTTPS в production; HTTP localhost в demo
                    v
Spring Boot / JHipster monolith
  ├── JWT + телефонная авторизация (demo)
  ├── AppointmentController
  ├── AppointmentService: бизнес-правила и транзакции
  ├── BookingWebhook: outbox worker
  └── DemoReceiver: тестовый HTTP webhook-получатель
                    |
                    v
PostgreSQL / Liquibase
  booking_person — аккаунты по уникальному номеру
  booking_calendar — расписание и публичный UUID
  booking_appointment — записи и статусы
  booking_outbox — очередь исходящих событий
  booking_webhook_receipt — полученные события, idempotency
```

Этот объём не требует микросервисов, брокера сообщений, Kubernetes или внешнего сервиса авторизации. PostgreSQL включён в тот же Docker-образ исключительно для запуска одной командой на демонстрации; в production его следует вынести в независимый экземпляр или managed database. Launcher инициализирует PostgreSQL, генерирует локальные секреты, запускает Java и корректно останавливает процессы. БД доступна только внутри контейнера. JHipster предоставил основу приложения, сборку, Spring Security, структуру, конфигурацию и инструменты. Бизнес-логика реализована в отдельном пакете `appointments`; исходный JDL и конфигурация генератора сохранены. Стандартные REST-операции JHipster управления пользователями закрыты, чтобы не раскрывать ненужные для прототипа функции.

**Защита от overbooking.** Покупка места, отмена и изменение расписания блокируют строку календаря через PostgreSQL `SELECT ... FOR UPDATE`. Проверка активных записей и вставка новой записи проходят в одной транзакции. Уникальный частичный индекс запрещает две активные записи одного клиента на одно время. Это работает и в нескольких экземплярах backend, ценой сериализации операций внутри одного календаря.

**Webhook.** При создании записи событие сохраняется в outbox в той же транзакции. Фоновый worker отправляет его HTTP POST, допускает повторную доставку при ошибке и использует ID события как ключ идемпотентности. Встроенный demo receiver принимает и сохраняет события; статус виден администратору. Чтобы направить события во внешнюю систему, задайте `BOOKING_WEBHOOK_URL` и `BOOKING_WEBHOOK_SECRET`. Не отправляйте тестовые либо реальные данные в неизвестные сервисы.

**Доступ.** UUID публичного календаря не раскрывает данные клиентов. Администратор видит только свой календарь и записи к нему; клиент видит и отменяет только свои записи у любых администраторов. JWT действует 12 часов.

## 5. Ограничения MVP и следующий шаг к production

- Простая недельная повторяемость, одна длительность записи (60 минут), горизонт записи 90 дней, единый часовой пояс Europe/Moscow. Нет исключений/выходных из расписания, раздельного времени по дням и ночных интервалов.
- Тестовый PIN разрешён только при `BOOKING_DEMO_AUTH_ENABLED=true`. В production нужен SMS-провайдер, одноразовые коды с TTL, ограничения попыток, TLS, управление секретами, политика хранения персональных данных и аудит.
- Launcher генерирует случайные пароль PostgreSQL и JWT secret при инициализации и хранит их в локальном томе. PostgreSQL не публикует порт наружу. Для отдельной БД можно задать стандартные `SPRING_DATASOURCE_URL`, `SPRING_DATASOURCE_USERNAME`, `SPRING_DATASOURCE_PASSWORD` и `JHIPSTER_SECURITY_AUTHENTICATION_JWT_BASE64_SECRET`; при этом внутренний PostgreSQL не запускается.
- Outbox выполняет до 12 попыток с ограниченным экспоненциальным backoff. В production добавить мониторинг и ручную повторную отправку окончательно не доставленных событий.
- Нет оплаты, рассылок, мультифилиальности: это не требуется заданием. Код прототипа не ориентирован на публичную production-эксплуатацию.
