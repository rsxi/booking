package com.example.booking.appointments;

import static com.example.booking.security.SecurityUtils.AUTHORITIES_CLAIM;
import static com.example.booking.security.SecurityUtils.JWT_ALGORITHM;

import java.time.*;
import java.util.*;
import java.util.stream.Collectors;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.security.oauth2.jwt.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.ObjectMapper;

@Service
public class AppointmentService {

    public static final ZoneId ZONE = ZoneId.of("Europe/Moscow");
    private final JdbcTemplate db;
    private final JwtEncoder encoder;
    private final ObjectMapper json;
    private final boolean demoAuth;

    public AppointmentService(JdbcTemplate db, JwtEncoder encoder, ObjectMapper json, @Value("${booking.demo-auth.enabled:false}") boolean demoAuth) {
        this.db = db;
        this.encoder = encoder;
        this.json = json;
        this.demoAuth = demoAuth;
    }

    public record AuthRequest(String phone, String code, String firstName, String lastName, String businessName, Boolean administrator) {}
    public record Person(UUID id, String phone, String firstName, String lastName, String businessName, boolean administrator) {}
    public record AuthResponse(String token, Person person) {}
    public record ScheduleRequest(List<Integer> weekdays, LocalTime opensAt, LocalTime closesAt, String mode, Integer capacity) {}
    public record Calendar(UUID id, UUID ownerId, List<Integer> weekdays, LocalTime opensAt, LocalTime closesAt, String mode, int capacity) {}
    public record PublicCalendar(UUID id, String title, List<Integer> weekdays, LocalTime opensAt, LocalTime closesAt, String mode, int capacity, String timezone) {}
    public record Slot(String startsAt, String time, int available) {}
    public record BookingRequest(UUID calendarId, OffsetDateTime startsAt) {}
    public record Appointment(UUID id, UUID calendarId, String business, String startsAt, String status, String clientName, String clientPhone) {}
    public record WebhookStatus(UUID id, UUID appointmentId, int attempts, String deliveredAt, String lastError) {}

    private static final RowMapper<Person> PERSON = (r, i) -> new Person(r.getObject("id", UUID.class), r.getString("phone"),
        r.getString("first_name"), r.getString("last_name"), r.getString("business_name"), r.getBoolean("administrator"));
    private static final RowMapper<Calendar> CALENDAR = (r, i) -> new Calendar(r.getObject("id", UUID.class), r.getObject("owner_id", UUID.class),
        Arrays.stream(r.getString("weekdays").split(",")).map(Integer::valueOf).toList(), r.getObject("opens_at", LocalTime.class),
        r.getObject("closes_at", LocalTime.class), r.getString("mode"), r.getInt("capacity"));

    static ResponseStatusException error(HttpStatus status, String message) { return new ResponseStatusException(status, message); }

    static String phone(String value) {
        if (value == null || !value.matches("[+0-9 ()-]+")) throw error(HttpStatus.BAD_REQUEST, "Укажите корректный номер телефона");
        String digits = value.replaceAll("\\D", "");
        if (digits.length() == 11 && digits.startsWith("8")) digits = "7" + digits.substring(1);
        if (digits.length() < 8 || digits.length() > 15 || digits.startsWith("0")) throw error(HttpStatus.BAD_REQUEST, "Укажите номер телефона в международном формате");
        return "+" + digits;
    }

    static String field(String value, String name, int max, boolean required) {
        String s = value == null ? null : value.strip();
        if (s == null || s.isBlank()) {
            if (required) throw error(HttpStatus.BAD_REQUEST, "Заполните поле: " + name);
            return null;
        }
        if (s.length() > max) throw error(HttpStatus.BAD_REQUEST, "Слишком длинное поле: " + name);
        return s;
    }

    @Transactional
    public AuthResponse authenticate(AuthRequest req) {
        if (!demoAuth) throw error(HttpStatus.SERVICE_UNAVAILABLE, "Тестовая телефонная авторизация выключена");
        if (!"0000".equals(req.code())) throw error(HttpStatus.UNAUTHORIZED, "Неверный код подтверждения");
        String phone = phone(req.phone());
        List<Person> existing = db.query("select * from booking_person where phone = ?", PERSON, phone);
        if (existing.isEmpty()) {
            if (!Boolean.TRUE.equals(req.administrator()) && (req.firstName() == null || req.firstName().isBlank())
                && (req.lastName() == null || req.lastName().isBlank())) {
                throw error(HttpStatus.NOT_FOUND, "Номер ещё не зарегистрирован. Создайте аккаунт, чтобы продолжить.");
            }
            String first = field(req.firstName(), "Имя", 80, true);
            String last = field(req.lastName(), "Фамилия", 80, true);
            String business = Boolean.TRUE.equals(req.administrator()) ? field(req.businessName(), "Название бизнеса", 120, false) : null;
            db.update("insert into booking_person(id,phone,first_name,last_name,business_name,administrator) values (?,?,?,?,?,?) on conflict(phone) do nothing",
                UUID.randomUUID(), phone, first, last, business, Boolean.TRUE.equals(req.administrator()));
        }
        Person current = db.queryForObject("select * from booking_person where phone = ? for update", PERSON, phone);
        if (Boolean.TRUE.equals(req.administrator()) && !current.administrator()) {
            String first = field(req.firstName(), "Имя", 80, true);
            String last = field(req.lastName(), "Фамилия", 80, true);
            db.update("update booking_person set administrator=true, first_name=?, last_name=?, business_name=? where id=?",
                first, last, field(req.businessName(), "Название бизнеса", 120, false), current.id());
            current = person(current.id());
        }
        Instant now = Instant.now();
        JwtClaimsSet claims = JwtClaimsSet.builder().subject(current.id().toString()).issuedAt(now).expiresAt(now.plus(Duration.ofHours(12)))
            .claim(AUTHORITIES_CLAIM, "ROLE_USER").build();
        String jwt = encoder.encode(JwtEncoderParameters.from(JwsHeader.with(JWT_ALGORITHM).build(), claims)).getTokenValue();
        return new AuthResponse(jwt, current);
    }

    public Person person(UUID id) {
        return db.query("select * from booking_person where id=?", PERSON, id).stream().findFirst()
            .orElseThrow(() -> error(HttpStatus.UNAUTHORIZED, "Пользователь не найден"));
    }

    private Person admin(UUID id) {
        Person p = person(id);
        if (!p.administrator()) throw error(HttpStatus.FORBIDDEN, "Доступно администратору бизнеса");
        return p;
    }

    public Calendar ownCalendar(UUID owner) {
        admin(owner);
        return db.query("select * from booking_calendar where owner_id=?", CALENDAR, owner).stream().findFirst().orElse(null);
    }

    @Transactional
    public Calendar saveCalendar(UUID owner, ScheduleRequest req) {
        admin(owner);
        // Lock the owner first so concurrent initial schedule creations cannot duplicate a calendar.
        db.queryForObject("select id from booking_person where id=? for update", UUID.class, owner);
        List<Integer> days = req.weekdays() == null ? List.of() : req.weekdays();
        if (days.isEmpty() || days.stream().anyMatch(d -> d == null || d < 1 || d > 7)) throw error(HttpStatus.BAD_REQUEST, "Выберите рабочие дни");
        days = days.stream().distinct().sorted().toList();
        LocalTime open = req.opensAt(), close = req.closesAt();
        if (open == null || close == null || open.getSecond() != 0 || close.getSecond() != 0 || open.getNano() != 0 || close.getNano() != 0
            || Duration.between(open, close).toMinutes() < 60) throw error(HttpStatus.BAD_REQUEST, "Рабочий интервал должен быть не короче 60 минут");
        String mode = req.mode();
        if (!"INDIVIDUAL".equals(mode) && !"GROUP".equals(mode)) throw error(HttpStatus.BAD_REQUEST, "Выберите формат записи");
        int capacity = "INDIVIDUAL".equals(mode) ? 1 : Optional.ofNullable(req.capacity()).orElse(0);
        if (capacity < 1 || capacity > 100) throw error(HttpStatus.BAD_REQUEST, "Количество участников — от 1 до 100");
        Optional<Calendar> previous = db.query("select * from booking_calendar where owner_id=? for update", CALENDAR, owner).stream().findFirst();
        UUID id = previous.map(Calendar::id).orElseGet(UUID::randomUUID);
        Calendar proposed = new Calendar(id, owner, days, open, close, mode, capacity);
        if (previous.isPresent()) {
            var rows = db.query("select starts_at, count(*) as n from booking_appointment where calendar_id=? and status='ACTIVE' and starts_at>now() group by starts_at",
                (r, i) -> Map.entry(r.getObject("starts_at", OffsetDateTime.class), r.getInt("n")), id);
            if (rows.stream().anyMatch(e -> !validSlot(proposed, e.getKey()) || e.getValue() > capacity))
                throw error(HttpStatus.CONFLICT, "Новое расписание конфликтует с будущими записями");
        }
        String weekdays = days.stream().map(String::valueOf).collect(Collectors.joining(","));
        db.update("""
            insert into booking_calendar(id,owner_id,weekdays,opens_at,closes_at,capacity,mode) values (?,?,?,?,?,?,?)
            on conflict(owner_id) do update set weekdays=excluded.weekdays, opens_at=excluded.opens_at,
                closes_at=excluded.closes_at, capacity=excluded.capacity, mode=excluded.mode
            """, id, owner, weekdays, open, close, capacity, mode);
        return proposed;
    }

    private Calendar calendar(UUID id, boolean lock) {
        return db.query("select * from booking_calendar where id=?" + (lock ? " for update" : ""), CALENDAR, id).stream().findFirst()
            .orElseThrow(() -> error(HttpStatus.NOT_FOUND, "Календарь не найден"));
    }

    private static String title(Person p) {
        return p.businessName() == null ? p.firstName() + " " + p.lastName() : p.businessName();
    }

    public PublicCalendar publicCalendar(UUID id) {
        Calendar c = calendar(id, false);
        return new PublicCalendar(c.id(), title(person(c.ownerId())), c.weekdays(), c.opensAt(), c.closesAt(), c.mode(), c.capacity(), ZONE.getId());
    }

    static boolean validSlot(Calendar c, OffsetDateTime starts) {
        if (starts == null) return false;
        ZonedDateTime local = starts.atZoneSameInstant(ZONE);
        LocalTime time = local.toLocalTime();
        long offset = Duration.between(c.opensAt(), time).toMinutes();
        return c.weekdays().contains(local.getDayOfWeek().getValue()) && !time.isBefore(c.opensAt())
            && offset % 60 == 0 && time.getSecond() == 0 && time.getNano() == 0
            && offset + 60 <= Duration.between(c.opensAt(), c.closesAt()).toMinutes();
    }

    public List<Slot> slots(UUID id, LocalDate date) {
        Calendar c = calendar(id, false);
        LocalDate today = LocalDate.now(ZONE);
        if (date.isBefore(today) || date.isAfter(today.plusDays(90))) return List.of();
        if (!c.weekdays().contains(date.getDayOfWeek().getValue())) return List.of();
        OffsetDateTime begin = date.atStartOfDay(ZONE).toOffsetDateTime(), end = date.plusDays(1).atStartOfDay(ZONE).toOffsetDateTime();
        var counts = new HashMap<Instant, Integer>();
        db.query("select starts_at,count(*) as n from booking_appointment where calendar_id=? and status='ACTIVE' and starts_at>=? and starts_at<? group by starts_at",
            r -> { counts.put(r.getObject("starts_at", OffsetDateTime.class).toInstant(), r.getInt("n")); }, id, begin, end);
        List<Slot> slots = new ArrayList<>();
        long length = Duration.between(c.opensAt(), c.closesAt()).toMinutes();
        for (long offset = 0; offset + 60 <= length; offset += 60) {
            LocalTime t = c.opensAt().plusMinutes(offset);
            OffsetDateTime start = date.atTime(t).atZone(ZONE).toOffsetDateTime();
            if (start.toInstant().isBefore(Instant.now())) continue;
            int remaining = Math.max(0, c.capacity() - counts.getOrDefault(start.toInstant(), 0));
            slots.add(new Slot(start.toString(), t.toString(), remaining));
        }
        return slots;
    }

    @Transactional
    public Appointment book(UUID client, BookingRequest req) {
        Person p = person(client);
        if (req.calendarId() == null || req.startsAt() == null) throw error(HttpStatus.BAD_REQUEST, "Выберите дату и время");
        // A calendar row is the serialization point across booking, cancellation and schedule updates.
        Calendar c = calendar(req.calendarId(), true);
        OffsetDateTime start = req.startsAt();
        LocalDate day = start.atZoneSameInstant(ZONE).toLocalDate();
        if (!validSlot(c, start) || !start.toInstant().isAfter(Instant.now()) || day.isAfter(LocalDate.now(ZONE).plusDays(90)))
            throw error(HttpStatus.BAD_REQUEST, "Выбранное время недоступно");
        Integer duplicate = db.queryForObject("select count(*) from booking_appointment where calendar_id=? and starts_at=? and client_id=? and status='ACTIVE'",
            Integer.class, c.id(), start, client);
        if (duplicate != null && duplicate > 0) throw error(HttpStatus.CONFLICT, "У вас уже есть запись на это время");
        Integer n = db.queryForObject("select count(*) from booking_appointment where calendar_id=? and starts_at=? and status='ACTIVE'", Integer.class, c.id(), start);
        if (n != null && n >= c.capacity()) throw error(HttpStatus.CONFLICT, "Свободных мест больше нет");
        UUID appointment = UUID.randomUUID(), event = UUID.randomUUID();
        Person owner = person(c.ownerId());
        db.update("insert into booking_appointment(id,calendar_id,client_id,starts_at,status) values (?,?,?,?,'ACTIVE')", appointment, c.id(), client, start);
        var payload = Map.of("eventId", event.toString(), "type", "booking.created", "appointmentId", appointment.toString(),
            "calendarId", c.id().toString(), "startsAt", start.toString(), "durationMinutes", 60,
            "client", Map.of("firstName", p.firstName(), "lastName", p.lastName(), "phone", p.phone()), "business", title(owner));
        try {
            db.update("insert into booking_outbox(id,appointment_id,payload) values (?,?,cast(? as jsonb))", event, appointment, json.writeValueAsString(payload));
        } catch (Exception e) { throw new IllegalStateException("Cannot persist booking event", e); }
        return new Appointment(appointment, c.id(), title(owner), start.atZoneSameInstant(ZONE).toOffsetDateTime().toString(), "ACTIVE",
            p.firstName() + " " + p.lastName(), p.phone());
    }

    @Transactional
    public void cancel(UUID client, UUID id) {
        person(client);
        UUID c = db.query("select calendar_id from booking_appointment where id=? and client_id=?", (r, i) -> r.getObject(1, UUID.class), id, client)
            .stream().findFirst().orElseThrow(() -> error(HttpStatus.NOT_FOUND, "Запись не найдена"));
        calendar(c, true);
        // Idempotent cancellation; appointment is retained for history.
        db.update("update booking_appointment set status='CANCELLED', cancelled_at=now() where id=? and client_id=? and status='ACTIVE'", id, client);
    }

    private List<Appointment> appointments(String only, UUID id) {
        return db.query("""
            select a.id, a.calendar_id, a.starts_at, a.status, o.first_name as owner_first, o.last_name as owner_last, o.business_name,
                p.first_name, p.last_name, p.phone
            from booking_appointment a join booking_calendar c on a.calendar_id=c.id
            join booking_person o on o.id=c.owner_id join booking_person p on p.id=a.client_id
            where """ + " " + only + " order by a.starts_at desc", (r, i) -> new Appointment(r.getObject("id", UUID.class),
            r.getObject("calendar_id", UUID.class), Optional.ofNullable(r.getString("business_name")).orElse(r.getString("owner_first") + " " + r.getString("owner_last")),
            r.getObject("starts_at", OffsetDateTime.class).atZoneSameInstant(ZONE).toOffsetDateTime().toString(), r.getString("status"),
            r.getString("first_name") + " " + r.getString("last_name"), r.getString("phone")), id);
    }

    public List<Appointment> mine(UUID client) { person(client); return appointments("a.client_id=?", client); }
    public List<Appointment> owned(UUID owner) { admin(owner); return appointments("c.owner_id=?", owner); }

    public List<WebhookStatus> webhookStatuses(UUID owner) {
        admin(owner);
        return db.query("""
            select o.id, o.appointment_id, o.attempts, o.delivered_at, o.last_error
            from booking_outbox o join booking_appointment a on a.id=o.appointment_id join booking_calendar c on c.id=a.calendar_id
            where c.owner_id=? order by a.created_at desc
            """, (r, i) -> new WebhookStatus(r.getObject(1,UUID.class), r.getObject(2,UUID.class), r.getInt(3),
            Optional.ofNullable(r.getObject(4,OffsetDateTime.class)).map(Object::toString).orElse(null), r.getString(5)), owner);
    }
}
