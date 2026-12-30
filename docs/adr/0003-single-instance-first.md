# 0003: One backend instance first, scale out later

Status: accepted (user, 2026-12-26). Corrected 2026-12-29: `GameStore` hands out the live `Game`, which `GameService` changes under the game's lock, so a shared store cannot simply replace the one in memory. M8 needs another way for the games: see `docs/backlog.md`. They survive a restart since ADR 0021

## Context

The first target is up to a few hundred players in total. The long-term target is a cluster with several backend replicas. A shared broker and shared game state would add complexity before the game exists.

## Decision

- One modular Spring Boot application, not microservices.
- Live game state and message publishing are accessed only through interfaces. The first implementations are in-memory state and Spring's simple STOMP broker.
- M8 adds shared implementations, such as an external STOMP broker and a shared state store, chosen from the M7 load test.

## Consequences

- Restarting the backend ends running games until M8, unless a task decides otherwise.
- Code outside the implementations must not assume that all players are connected to the same instance.
