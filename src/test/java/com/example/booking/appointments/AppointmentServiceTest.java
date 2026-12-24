package com.example.booking.appointments;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

class AppointmentServiceTest {

    @Test
    void normalizesPhoneNumbers() {
        assertThat(AppointmentService.phone("8 (900) 123-45-67")).isEqualTo("+79001234567");
        assertThat(AppointmentService.phone("+7 900 123 45 67")).isEqualTo("+79001234567");
        assertThat(AppointmentService.phone("+1 212 555 0100")).isEqualTo("+12125550100");
        assertThatThrownBy(() -> AppointmentService.phone("invalid")).isInstanceOf(ResponseStatusException.class);
    }

    @Test
    void acceptsOnlyFullHourSlotsAlignedToOpeningAndWorkingDays() {
        var calendar = new AppointmentService.Calendar(UUID.randomUUID(), UUID.randomUUID(), List.of(1, 2, 3, 4, 5),
            LocalTime.of(9, 30), LocalTime.of(17, 0), "GROUP", 3);
        // 28 December 2026 is Monday.
        assertThat(AppointmentService.validSlot(calendar, OffsetDateTime.parse("2026-12-28T09:30:00+03:00"))).isTrue();
        assertThat(AppointmentService.validSlot(calendar, OffsetDateTime.parse("2026-12-28T06:30:00Z"))).isTrue();
        assertThat(AppointmentService.validSlot(calendar, OffsetDateTime.parse("2026-12-28T10:00:00+03:00"))).isFalse();
        assertThat(AppointmentService.validSlot(calendar, OffsetDateTime.parse("2026-12-28T16:30:00+03:00"))).isFalse();
        assertThat(AppointmentService.validSlot(calendar, OffsetDateTime.parse("2026-12-27T09:30:00+03:00"))).isFalse();
    }
}
