# 0008: REST for commands, whole states over STOMP

Status: accepted (2026-12-27). ADR 0010 lets accounts get lost tokens back

## Context

Phones lose connections; players have no login. ADR 0003 chose Spring's STOMP broker.

## Decision

- **Commands** are REST. Each gets a definite answer, errors as elsewhere, also while the WebSocket reconnects.
- **State** is pushed: each participant gets its whole own view on `/user/queue/game`. Reconnecting is no special case; secrets are left out in one place.
- **A random token** per participant, not a login. A player's join carries a secret random id, so retrying after a lost response works. M4 uses its JWT only to create and join games.
- `spring-boot-starter-websocket`, and [`@stomp/stompjs`](https://github.com/stomp-js/stompjs) 7.5.

What we tried on Spring Boot 4.2.1, nginx 1.30.9 and Chromium:

- Without a filter, subscribing to `/queue/**` received other users' messages, and a `SEND` to `/user/<name>/queue/game` forged one. So an inbound interceptor lets through only connecting, unsubscribing, heartbeats and that one `SUBSCRIBE`.
- A state sent from `SessionSubscribeEvent` was lost in 240 of 1500 connections; from `afterMessageHandled` of `UserDestinationMessageHandler`, in none.
- An `ERROR` sent to `clientOutboundChannel` closes that session, but is lost during another send, so it waits. stompjs then reconnects unless deactivated.
- Clients that did not read stalled Spring's outbound pool. So sends use virtual threads, ordered by `setPreservePublishOrder`.
- nginx closed a connection without heartbeats after 60 s; with them it stayed open. A silent client was dropped after 19 s.
- `X-Forwarded-Proto` without `X-Forwarded-Port` broke the same-origin check on port 8090.
- 100 simultaneous answers through nginx, without game logic: under 50 ms, push included.

## Alternatives

- **Commands over STOMP** use a warm connection, but need their own replies and errors, and vanish on a dead one. A new REST connection costs a few round trips of time bonus.
- **Small events on shared topics** send less, but need catching up and per-topic access rules.
- **Polling** is simplest, but players would start at different times.
- **A plain WebSocket with JSON** is enough for one instance, but drops ADR 0003's route to several.

## Consequences

- Every change costs a message per affected participant. Skipping to the newest state is allowed.
- `afterMessageHandled` relies on the in-memory broker; M8 needs another way to send the first state.
- A lost token cannot be recovered; the player then joins as someone new.
