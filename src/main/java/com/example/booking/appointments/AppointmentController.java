package com.example.booking.appointments;

import static com.example.booking.appointments.AppointmentService.*;

import java.security.Principal;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/booking")
public class AppointmentController {

    private final AppointmentService service;
    public AppointmentController(AppointmentService service) { this.service = service; }

    private UUID user(Principal principal) {
        if (principal == null) throw error(HttpStatus.UNAUTHORIZED, "Необходимо войти");
        try { return UUID.fromString(principal.getName()); }
        catch (IllegalArgumentException e) { throw error(HttpStatus.UNAUTHORIZED, "Необходимо войти по номеру телефона"); }
    }

    @PostMapping("/auth")
    public AuthResponse auth(@RequestBody AuthRequest request) { return service.authenticate(request); }

    @GetMapping("/me")
    public Person me(Principal p) { return service.person(user(p)); }

    @GetMapping("/calendar")
    public ResponseEntity<Calendar> ownCalendar(Principal p) {
        Calendar c = service.ownCalendar(user(p));
        return c == null ? ResponseEntity.noContent().build() : ResponseEntity.ok(c);
    }

    @PutMapping("/calendar")
    public Calendar save(Principal p, @RequestBody ScheduleRequest req) { return service.saveCalendar(user(p), req); }

    @GetMapping("/public/{id}")
    public PublicCalendar publicCalendar(@PathVariable UUID id) { return service.publicCalendar(id); }

    @GetMapping("/public/{id}/slots")
    public List<Slot> slots(@PathVariable UUID id, @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date) {
        return service.slots(id, date);
    }

    @PostMapping("/appointments")
    @ResponseStatus(HttpStatus.CREATED)
    public Appointment book(Principal p, @RequestBody BookingRequest req) { return service.book(user(p), req); }

    @GetMapping("/appointments")
    public List<Appointment> mine(Principal p) { return service.mine(user(p)); }

    @DeleteMapping("/appointments/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void cancel(Principal p, @PathVariable UUID id) { service.cancel(user(p), id); }

    @GetMapping("/calendar/appointments")
    public List<Appointment> owned(Principal p) { return service.owned(user(p)); }

    @GetMapping("/calendar/webhooks")
    public List<WebhookStatus> webhooks(Principal p) { return service.webhookStatuses(user(p)); }
}
