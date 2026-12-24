# The single-container image is a local DEMO bundle; a production deployment
# should run PostgreSQL independently (e.g. as a managed database).
FROM eclipse-temurin:21-jre-jammy AS java-runtime
FROM postgres:17.7-bookworm
COPY --from=java-runtime /opt/java/openjdk /opt/java/openjdk
ENV JAVA_HOME=/opt/java/openjdk
ENV PATH="/opt/java/openjdk/bin:${PATH}" \
    SPRING_PROFILES_ACTIVE=prod \
    SPRING_DOCKER_COMPOSE_ENABLED=false \
    BOOKING_DEMO_AUTH_ENABLED=true \
    MANAGEMENT_HEALTH_MAIL_ENABLED=false \
    BOOKING_DATA_DIR=/var/lib/postgresql/data \
    PGDATA=/var/lib/postgresql/data/pgdata
WORKDIR /app
COPY target/booking-0.0.1-SNAPSHOT.jar /app/booking.jar
COPY --chmod=0755 docker/entrypoint.sh /usr/local/bin/booking-entrypoint
USER postgres
EXPOSE 8080
STOPSIGNAL SIGTERM
ENTRYPOINT ["/usr/local/bin/booking-entrypoint"]
