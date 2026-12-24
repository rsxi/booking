package com.example.booking.appointments;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Duration;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@Component
public class BookingWebhook {

    private final JdbcTemplate db;
    private final URI endpoint;
    private final String secret;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3)).build();

    public BookingWebhook(JdbcTemplate db, @Value("${booking.webhook.url:http://localhost:8080/api/booking/demo/webhook}") String url,
        @Value("${booking.webhook.secret:demo-local-only}") String secret) {
        this.db = db;
        this.endpoint = URI.create(url);
        this.secret = secret;
    }

    record Event(UUID id, String payload, int attempts) {}

    @Scheduled(fixedDelay = 2000, initialDelay = 5000)
    @Transactional
    public void sendPending() {
        var events = db.query("""
            select id, payload::text, attempts from booking_outbox
            where delivered_at is null and attempts < 12 and next_attempt_at <= now()
            order by next_attempt_at limit 5 for update skip locked
            """, (r, i) -> new Event(r.getObject(1, UUID.class), r.getString(2), r.getInt(3)));
        for (Event event : events) {
            String failure = null;
            try {
                var request = HttpRequest.newBuilder(endpoint).timeout(Duration.ofSeconds(5))
                    .header("Content-Type", "application/json").header("X-Webhook-Secret", secret)
                    .header("Idempotency-Key", event.id().toString()).POST(HttpRequest.BodyPublishers.ofString(event.payload())).build();
                int result = http.send(request, HttpResponse.BodyHandlers.discarding()).statusCode();
                if (result < 200 || result >= 300) failure = "HTTP " + result;
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                failure = "Interrupted";
            } catch (Exception e) {
                failure = e.getClass().getSimpleName();
            }
            if (failure == null) db.update("update booking_outbox set attempts=attempts+1, delivered_at=now(), last_error=null where id=?", event.id());
            else db.update("update booking_outbox set attempts=attempts+1, next_attempt_at=now()+make_interval(secs => ?), last_error=? where id=?",
                Math.min(300, 2 << Math.min(event.attempts(), 7)), failure, event.id());
        }
    }

    @RestController
    @RequestMapping("/api/booking/demo")
    public static class DemoReceiver {
        private final JdbcTemplate db;
        private final String secret;
        private final ObjectMapper json;

        public DemoReceiver(JdbcTemplate db, @Value("${booking.webhook.secret:demo-local-only}") String secret, ObjectMapper json) {
            this.db = db; this.secret = secret; this.json = json;
        }

        @PostMapping("/webhook")
        @ResponseStatus(HttpStatus.NO_CONTENT)
        @Transactional
        public void receive(@RequestHeader(value="X-Webhook-Secret", required=false) String supplied, @RequestHeader(value="Idempotency-Key", required=false) String key,
            @RequestBody JsonNode payload) {
            if (supplied == null || !MessageDigest.isEqual(secret.getBytes(StandardCharsets.UTF_8), supplied.getBytes(StandardCharsets.UTF_8)))
                throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
            try {
                UUID id = UUID.fromString(key);
                if (!id.toString().equals(payload.path("eventId").asText()) || !"booking.created".equals(payload.path("type").asText()))
                    throw new IllegalArgumentException();
                db.update("insert into booking_webhook_receipt(id,payload) values (?,cast(? as jsonb)) on conflict(id) do nothing", id, json.writeValueAsString(payload));
            } catch (IllegalArgumentException e) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid webhook");
            }
        }
    }
}
