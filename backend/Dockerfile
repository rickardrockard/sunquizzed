FROM eclipse-temurin:25.0.5.1_2-jdk-noble AS build
WORKDIR /build
COPY .mvn .mvn
COPY mvnw pom.xml ./
RUN ./mvnw -B -ntp dependency:go-offline
# Only the main sources: a change to a test must not rebuild the application.
COPY src/main src/main
# The tests need Docker, so they run outside the image build (see README.md).
RUN ./mvnw -B -ntp package -Dmaven.test.skip=true \
    && java -Djarmode=tools -jar target/backend.jar extract --layers --destination extracted

FROM eclipse-temurin:25.0.5.1_2-jre-noble
WORKDIR /app
# Most stable layers first. The files stay owned by root and readable by everyone,
# so any user id can run the application and none can change it.
COPY --from=build /build/extracted/dependencies/ ./
COPY --from=build /build/extracted/spring-boot-loader/ ./
COPY --from=build /build/extracted/snapshot-dependencies/ ./
COPY --from=build /build/extracted/application/ ./
# The mount point of the uploaded files: a new volume takes over its owner.
RUN install -d -m 0775 -o 10001 -g 0 /var/lib/sunquizzed/media
# Pools of native memory for glibc, of which it would make eight for each processor. What a busy moment
# leaves free in them is kept, so the memory would grow with the processors, up to the limit.
ENV MALLOC_ARENA_MAX=2
# A default only: OpenShift replaces the user id and keeps group 0.
USER 10001:0
EXPOSE 8080
# Pictures are decoded in the process that holds every live game. Out of memory, it may no longer
# answer at all, so it ends instead, to be started again. The heap is a share of the container's
# memory: the rest is for what decoding and uploads take outside the heap, threads and classes.
ENTRYPOINT ["java", "-XX:+ExitOnOutOfMemoryError", "-XX:MaxRAMPercentage=25", "-jar", "backend.jar"]
