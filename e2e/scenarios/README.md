# E2E scenarios: catalogue of messaging events

Business journeys that cross the async pipeline (ms-* -> event_queue -> outbox-* -> Redis Streams
-> post-processors -> ws-service -> socket). One spec per domain in this folder; shared helpers in
`helpers/` and `../helpers/`.

Sources read on 2026-11-04, `origin/main` of each repo: `npm-packages/packages/messaging/src/events/*/payloads.ts`,
`messaging/src/websockets/*/{types,mapping}.ts`, `messaging/src/sagas/gather-registry.ts`,
`shared/src/enums/streams.enum.ts`, `ws-service/config/default.config.json` (scatterGather) and
`ws-service/src/post-processors/**`, `post-processors-runner/*/src/post-processors/**`. Consumers
cross-checked with mesh-mcp `analyze_impact` (16 roots); where mesh returned 0 (stale local
checkouts), `git grep origin/main` of the named repos is the source.

## Stacks

The "Testable" columns below name the stack each event needed when this catalogue was written:

| Stack     | Runners on top of the ms-*, api-gateway and databases (as of 2026-11-04)                |
| :-------- | :-------------------------------------------------------------------------------------- |
| **Now**   | outbox-user, outbox-social, post-processor-social, ws-service                           |
| **Lot 2** | Now + outbox-event, outbox-post, outbox-ranking, post-processor-ranking, worker-ranking |
| **More**  | each row names what is missing                                                          |

Re-checked on 2026-12-02: the `docker-compose.yml` of ci-tools `main` now starts every runner named
in this file (outbox-user, -social, -event, -post, -ranking, -storage, -ws; post-processor-social,
-ranking, -post, -event, -storage, -user; worker-ranking, worker-storage) plus toxiproxy. "Lot 2" and
"More" rows are therefore no longer blocked by a missing runner; the rows themselves were not
re-audited one by one.

ws-service runs with `NODE_ENV=test` in the stack: `GatherReaperService` is disabled
(`ws-service/src/core/services/gather-reaper.service.ts:44`), so an incomplete gather stays
PENDING forever instead of failing after 60 s. A missing runner therefore means no notification
at all, never a `*_failed` one.

## Recipients of WebSocket notifications

- **Gather (saga)**: `BaseWebSocketGatherPostProcessor.processGatherResult`
  (`ws-service/src/post-processors/base-websocket-gather.post-processor.ts:52-85`): success goes to
  the emitter (`notifyUser`, only if its socket is tracked) and to every other socket
  (`broadcastExcept`); failure goes to the emitter only. `user.deleted` goes to the emitter only,
  with `isEmitter: true`.
- **Direct** (likes, comments): `{ isEmitter: true }` to the emitter, `{ isEmitter: false }` to the
  others (`ws-service/src/post-processors/posts/interactions/post-liked.post-processor.ts:47-57`).
- **Personal** (`user.badge_awarded`, `user.impact_score_credited`, storage, jobs): `notifyUser`
  of the target user only.

## User events (`UserEventMessagingType`, 12)

| Event                                                                  | Producer                                                                                                                               | Consumers                                                                             | Observable (REST / WS)                                                         | Testable                                                                                                                                | Scenario                                                                                             |
| :--------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------ | :----------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------- |
| `user.created`                                                         | ms-user SQL trigger (`ms-user/src/migrations/domain/1792400000000-RefreshUserCreatedTrigger.ts:27`), streams social:user, user:created | post-processor-social (node), post-processor-ranking, ws-service (gather creator)     | `GET /social/users/:id` exists; WS `user.created` broadcast                    | Now                                                                                                                                     | user: concurrent sign-ups (+ `e2e/async/user-created-*`)                                             |
| `user.deleted`                                                         | `domain-user/.../postgres-user.repository.ts:166` (requestDeletionWithUserDeleted), 6 streams                                          | post-processor-social, -post, -event, -storage, -ranking; ws-service (gather creator) | `GET /users/:id` 404, login 404 at once; social node and its relations removed | Now (all domains, with the full stack)                                                                                                  | user-deletion: gather, user, social, post, event, storage, ranking                                   |
| `user.deletion_successfull` / `user.deletion_failed`                   | ws-service gather completion (outbox-ws)                                                                                               | post-processor-user `finalizeDeletion`                                                | users row deleted; WS `user.deleted` / `user.deletion_failed` to the user only | Full stack (post-processor-post, -event, -storage, -user, outbox-storage, outbox-ws); failure path not testable without fault injection | user-deletion: `user.deleted` WS once, users row deleted, e-mail reusable; `it.todo` for the failure |
| `user.creation_successfull` / `user.creation_failed`                   | ws-service gather completion (outbox-ws)                                                                                               | none found                                                                            | WS `user.created` (covered above)                                              | More: outbox-ws                                                                                                                         | none                                                                                                 |
| `user.avatar_replaced`                                                 | `postgres-user.repository.ts:262`                                                                                                      | post-processor-storage (`options/user-avatar-replaced.options.ts:10`)                 | old file purged                                                                | More: post-processor-storage, worker-storage, outbox-storage                                                                            | `it.todo`                                                                                            |
| `user.badge_awarded`                                                   | post-processor-user (`core/services/badge-evaluator.service.ts:354`)                                                                   | ws-service (personal)                                                                 | WS to the user                                                                 | More: post-processor-user (+ outbox-ws for creation badges)                                                                             | badges: `badge-scenarios.e2e.spec.ts` (11 of 13 badges, progress route, WS, points, dedup, self-like); `EVENT_HOST_COUNT_1` is `it.todo` (needs `event.geocoded`) |
| `user.impact_score_credited`                                           | post-processor-user (event.finished)                                                                                                   | ws-service (personal)                                                                 | WS to the participant                                                          | More: post-processor-user                                                                                                               | `it.todo`                                                                                            |
| `user.badge_created`, `user.badge_icon_replaced`, `user.badge_deleted` | **none found** (analyze_impact: 0 in 16 roots; git grep origin/main of npm-packages, ms-*, workers-runners)                            | none                                                                                  | none                                                                           | Not testable (no emitter)                                                                                                               | none                                                                                                 |

## Event events (`EventEventMessagingType`, 21)

| Event                                                  | Producer                                                                                                                            | Consumers                                                                                                                                                         | Observable (REST / WS)                                                                                            | Testable                                                                                                         | Scenario                                                                                          |
| :----------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------ |
| `event.created`                                        | `domain-event/.../postgres-event.repository.ts:132`, stream event:created                                                           | post-processor-social (node, CREATED link), post-processor-event (geocoding), post-processor-ranking, post-processor-storage (cover), ws-service (gather creator) | `GET /events/:id`, area search, `GET /social/users/:id/events/created`; WS `event.created` needs GEOCODED_SUCCESS | Lot 2 (REST + graph); More: post-processor-event (WS, geocoding)                                                 | event: geolocated journey, idempotency key, concurrent participations; `it.todo` for WS           |
| `event.geocoded` / `event.geocoding_failed`            | post-processor-event (`event-created.post-processor.ts:91`); **no emitter of `geocoding_failed`** (git grep post-processors-runner) | ws-service gather (GEOCODED_SUCCESS)                                                                                                                              | coordinates from `localisationName`                                                                               | More: post-processor-event                                                                                       | `it.todo`                                                                                         |
| `event.creation_successfull` / `event.creation_failed` | ws-service gather completion (outbox-ws)                                                                                            | post-processor-event (saga DONE), post-processor-user (badge)                                                                                                     | WS `event.created` / `event.creation_failed`                                                                      | More: post-processor-event, outbox-ws, post-processor-user                                                       | `it.todo`                                                                                         |
| `event.deleted`                                        | `postgres-event.repository.ts:255` and `:293` (deleteAllByOrganizer), stream event:deleted                                          | post-processor-social (DETACH DELETE), post-processor-storage (cover), post-processor-ranking, ws-service (gather creator)                                        | `GET /events/:id` 404, gone from search, social node and participations removed; WS `event.deleted` (G1 fixed)    | Lot 2                                                                                                            | event: deletion, ordering with a fence, WS `event.deleted`; post: links dropped on event deletion |
| `event.deletion_successfull` / `event.deletion_failed` | ws-service gather completion                                                                                                        | none found                                                                                                                                                        | WS `event.deleted` / `event.deletion_failed`                                                                      | Lot 2 (success)                                                                                                  | event: WS `event.deleted`                                                                         |
| `event.finished`                                       | `postgres-event.repository.ts:333` (state FINISHED)                                                                                 | post-processor-user (badges, impact score), post-processor-ranking                                                                                                | state FINISHED, repeat is a no-op, reopen refused; score and badges                                               | Lot 2 (state); More: post-processor-user                                                                         | event: finish is final; `it.todo` for credits                                                     |
| `event.cover_replaced`                                 | `postgres-event.repository.ts:195`                                                                                                  | post-processor-storage                                                                                                                                            | coverStatus / coverUrl                                                                                            | More: post-processor-storage, worker-storage, outbox-storage                                                     | `it.todo`                                                                                         |
| `user_event.deleted` / `user_event.deletion_failed`    | post-processor-event (`user-deleted.post-processor.ts:89`, `:167`)                                                                  | ws-service USER_DELETION gather                                                                                                                                   | user's events gone                                                                                                | Full stack (success); failure not testable without fault injection                                               | user-deletion                                                                                     |
| `ranking.ready`                                        | job success mapping (`messaging/src/websockets/events/mapping.ts`, JOB_TO_EVENT_MAPPING)                                            | ws-service job-outbox-success (personal)                                                                                                                          | WS `ranking.ready`                                                                                                | More: no consumer of `ranking:job:outbox:success` found in post-processors-runner (git grep), chain not resolved | none                                                                                              |
| `fallback.*` (8)                                       | ms-event `withFallback` when its database fails                                                                                     | ws-service (personal)                                                                                                                                             | HTTP 206 + WS `event.fallback.*`                                                                                  | Not testable without fault injection                                                                             | none                                                                                              |

## Post events (`PostEventMessagingType`, 14)

| Event                                                                                                      | Producer                                                                                                                                                          | Consumers                                                                                                                                       | Observable (REST / WS)                                                        | Testable                                                           | Scenario                                                               |
| :--------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------- | :----------------------------------------------------------------- | :--------------------------------------------------------------------- |
| `post.created`                                                                                             | `domain-post/.../postgres-post.repository.ts:264`, stream post-created                                                                                            | post-processor-social (node, OWN, LINK_TO_EVENT), post-processor-ranking (fan-out), post-processor-storage (media), ws-service (gather creator) | social node, OWN link, related posts; WS `post.created` to author + broadcast | Lot 2                                                              | post: notification, concurrent posts, ordering; link on event deletion |
| `post.deleted`                                                                                             | `postgres-post.repository.ts:337`, stream post-deleted                                                                                                            | post-processor-social, post-processor-ranking, post-processor-storage, ws-service (gather creator)                                              | `GET /posts/:id` 404, node and OWN link removed; WS `post.deleted`            | Lot 2                                                              | post: deletion, ordering                                               |
| `post.creation_successfull` / `post.creation_failed`, `post.deletion_successfull` / `post.deletion_failed` | ws-service gather completion (outbox-ws); failures also from post-processor-social (`posts/post-created.post-processor.ts`, `post-deleted.post-processor.ts:141`) | post-processor-user (post badge)                                                                                                                | WS `post.created` / `post.creation_failed` ...                                | Lot 2 (WS); More: outbox-ws, post-processor-user (badge)           | covered by the WS asserts above                                        |
| `post.comment.created` / `post.comment.deleted`                                                            | `domain-post/.../postgres-comment.repository.ts:63`, `:95`                                                                                                        | ws-service (direct)                                                                                                                             | WS with `isEmitter`                                                           | Lot 2                                                              | post: comment created / deleted                                        |
| `post.liked` / `post.unliked`                                                                              | `domain-social/.../interaction.service.ts:57`, `:101` (best effort after Neo4j)                                                                                   | ws-service (direct), post-processor-ranking, post-processor-user (badge)                                                                        | likes summary; WS with `isEmitter`, `authorId` = liker                        | Now                                                                | social: like, unlike, refused double like, concurrent likes            |
| `post_event.deleted_success` / `post_event.deleted_failed`                                                 | **none found** (analyze_impact: 0 in 16 roots; git grep post-processors-runner)                                                                                   | none since ws-service#50 (the EVENT_DELETION gather no longer waits for it)                                                                     | none                                                                          | Not testable (no emitter)                                          | none                                                                   |
| `user_post.deleted` / `user_post.deletion_failed`                                                          | post-processor-post (`user-deleted.post-processor.ts:66`, `:143`)                                                                                                 | ws-service USER_DELETION gather                                                                                                                 | user's posts gone                                                             | Full stack (success); failure not testable without fault injection | user-deletion                                                          |

## Social events (`SocialEventMessagingType`, 17)

| Event                                                         | Producer                                                                                                      | Consumers                                                                | Observable                         | Testable                                   | Scenario                              |
| :------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------ | :----------------------------------------------------------------------- | :--------------------------------- | :----------------------------------------- | :------------------------------------ |
| `user_social.created`                                         | post-processor-social (`users/user-created.post-processor.ts:62`)                                             | ws-service USER_CREATION gather                                          | WS `user.created`                  | Now                                        | user                                  |
| `user_social.deleted` / `_deletion_failed`                    | post-processor-social (`users/user-deleted.post-processor.ts:64`, `:137`)                                     | ws-service USER_DELETION gather                                          | node removed                       | Now (node); full stack (relations, gather) | user, user-deletion                   |
| `event_social.created`                                        | post-processor-social (`events/event-created.post-processor.ts:70`)                                           | ws-service EVENT_CREATION gather                                         | node + CREATED link                | Lot 2                                      | event                                 |
| `event_social.deleted` / `_deletion_failed`                   | post-processor-social (`events/event-deleted.post-processor.ts:88`, `:149`)                                   | ws-service EVENT_DELETION gather (`EVENT_SOCIAL_DELETED`, ws-service#50) | node removed; WS `event.deleted`   | Lot 2                                      | event                                 |
| `social_event.deleted_success` / `_failed`                    | **none found** (analyze_impact: 0 in 16 roots)                                                                | none since ws-service#50                                                 | none                               | Not testable (no emitter)                  | none                                  |
| `post_social.created` / `post_social.deleted` (+ `_failed`)   | post-processor-social (`posts/post-created.post-processor.ts:116`, `posts/post-deleted.post-processor.ts:81`) | ws-service POST_* gathers                                                | WS `post.created` / `post.deleted` | Lot 2                                      | post                                  |
| `event_social.creation_failed`, `user_social.creation_failed` | **no emitter found** in post-processors-runner (git grep origin/main)                                         | ws-service gathers                                                       | none                               | Not testable                               | none                                  |
| `event_social.wished` / `unwished`                            | `domain-social/.../participation.service.ts:276`, `:322`                                                      | post-processor-ranking, post-processor-user (badge)                      | `GET /events/wished/me`; no WS     | Now (REST); More: post-processor-user      | social: wish, idempotent wish, unwish |
| `event_social.attendance_set` (added after 2026-11-04) | `domain-social/.../participation.service.ts:398` | ws-service (`EventAttendanceSetPostProcessor`); no consumer found in post-processors-runner (git grep origin/main) | WS to each checked or unchecked participant | Now (no scenario yet) | none |

## Storage, ranking and common events (9)

| Event                                                                          | Producer                                                                                                | Consumers                                                               | Testable                                                                       | Scenario                                                       |
| :----------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------ | :---------------------------------------------------------------------- | :----------------------------------------------------------------------------- | :------------------------------------------------------------- |
| `storage.file_scanned`, `storage.file_rejected`, `storage.attachment_rejected` | `domain-storage/.../file-outbox.builders.ts:62`, `:79`, `:127` (worker-storage scan, ms-storage attach) | post-processor-post, post-processor-event, ws-service (personal)        | More: worker-storage, outbox-storage, post-processor-post / -event             | `it.todo` (post, event)                                        |
| `user_storage.deleted` / `_deletion_failed`                                    | post-processor-storage (`user-deleted.post-processor.ts:70`, `:147`)                                    | ws-service USER_DELETION gather                                         | Full stack (success); failure not testable without fault injection             | user-deletion                                                  |
| `user_ranking.deleted` / `_deletion_failed`                                    | post-processor-ranking (`users/user-deleted.post-processor.ts:72`, `:121`)                              | ws-service USER_DELETION gather                                         | Lot 2 + full stack (gather completes with the 5 domains); failure not testable | user-deletion (ranking assertion gated by E2E_RANKING_ENABLED) |
| `job.outbox.success` / `job.outbox.failed`                                     | SQL `job_audit` of each domain (stream name built at runtime)                                           | `JobOutboxSuccessPostProcessor` (post-processors package) -> ws-service | Not testable without fallback injection                                        | none                                                           |

## Totals

73 event types: 12 user, 21 event, 14 post, 17 social, 5 storage, 2 ranking, 2 common. The status table below
counts the 72 types of 2026-11-04 and does not include `event_social.attendance_set`.

| Status                       | Count | Events                                                                                                                                                                                                                                                                                                                             |
| :--------------------------- | :---- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Testable now                 | 9     | user.created, user.deleted (social part), user_social.created / deleted / deletion_failed, post.liked, post.unliked, event_social.wished / unwished                                                                                                                                                                                |
| Testable after lot 2         | 17    | event.created (REST, graph), event.deleted, event.deletion_successfull (G1 fixed), event.finished (state), post.created, post.deleted, post.comment.created / deleted, event_social.created / deleted / deletion_failed, post_social.created / creation_failed / deleted / deletion_failed, user_ranking.deleted / deletion_failed |
| Testable with the full stack | 4     | user.deletion_successfull, user_event.deleted, user_post.deleted, user_storage.deleted (user-deletion-scenarios)                                                                                                                                                                                                                   |
| Needs more runners           | 23    | 7 user (saga completions via outbox-ws, avatar, badge_awarded, impact_score_credited), 9 event (geocoding x2, saga completions x3, cover, user_event x2, ranking.ready), 6 post (saga completions x4, user_post x2), 5 storage                                                                                                     |
| Not testable today           | 19    | 8 `fallback.*` and 2 `job.outbox.*` (fault injection), 3 `user.badge_*` (no emitter), 4 deletion feedbacks `post_event.*` / `social_event.*` (no emitter, no longer awaited) and 2 `*_social.creation_failed` (no emitter)                                                                                                         |

## Gaps found

- **G1, event deletion saga never completed (fixed).** The EVENT_DELETION gather expected
  `social_event.deleted_success` and `post_event.deleted_success`, which no runner emits. Fixed by
  ws-service#50 (gather waits for `EVENT_SOCIAL_DELETED`, emitted by post-processor-social) and
  post-processors-runner#59. Scenario: "the organizer receives 'event.deleted'" in
  `event-scenarios.e2e.spec.ts`. Still open: no post feedback in the gather (posts of a deleted
  event, decision pending in npm-packages).
- **G2, no geocoding failure feedback.** post-processor-event logs and skips when geocoding returns
  nothing (`event-created.post-processor.ts`, after line 100): no `event.geocoding_failed`, so the
  EVENT_CREATION gather waits for the reaper (60 s, disabled in the e2e stack).
- **G3, a user deleted right after its sign-up kept its social node (fixed).** Found by
  `user-scenarios` "ordering" (CI run 41809453352). `ms_user.event_queue`: `user.created` written
  at 09:47:45.069 but pushed at 45.158, `user.deleted` written at 45.090 and pushed at 45.150; on
  `social:user` the deletion got message id 1793785665145-0 and the creation 1793785665158-0.
  post-processor-social purged first, then created the node, which stays orphaned. Outbox rows of
  one batch are claimed with `UPDATE ... WHERE id IN (SELECT ... ORDER BY created_at) RETURNING *`
  (`npm-packages/packages/database/src/outbox/consumers/outbox.consumer.ts:31-49`): the order of
  `RETURNING` is not guaranteed (inference, not verified). Even in order, the two consumer groups
  of post-processor-social (`UserCreatedPostProcessors`, `UserDeletedPostProcessors`) can race.
  Fixed by post-processors-runner#61: `user.deleted` sets a Redis marker before purging and
  `user.created` checks it after creating the node, so any order ends without a node. Scenario:
  "ordering" in `user-scenarios.e2e.spec.ts`. The outbox batch order is fixed separately in
  `@volontariapp/database`.
- **G5, the files of a deleted account stayed downloadable (fixed).** post-processor-storage
  released them on `user.deleted` (`releaseForOwner`: status `ORPHANED`), but the purge that deletes
  their objects (`storage.cleanup_files`, `docs/stockage-fichiers/07-nettoyage-et-orphelins.md`,
  section 3) was not implemented: the avatar kept answering 200 at its public URL. Fixed by
  npm-packages#290 (domain-storage 0.13.0: `releaseForOwner` writes the job, `listPurgeCandidates`,
  `markDeleted`), post-processors-runner#65 and workers-runners#55 (`CleanupFilesHandler`). The
  periodic trigger of the purge (CronJob) is still to do. Scenario: "the files of the deleted user
  are purged" in `user-deletion-scenarios.e2e.spec.ts`.
- **G7, avatar (or cover, post media) answered 503 on the first call to ms-storage.** Not a slow
  gRPC connection: in compose, ms-user, ms-post and ms-event started before the `ms-storage`
  container existed (ms-storage waits for clamd and minio), so Docker DNS could not resolve
  `ms-storage` and `ConfirmFileAttachment` failed (`UNAVAILABLE: Name resolution failed for target
dns:ms-storage:5006`). Proved by the channel log of storage-client 0.3.10 (npm-packages#291,
  `Storage channel not READY after 30000ms (TRANSIENT_FAILURE)`); opening the channel at startup
  made it fail on every run, until ci-tools#74 made the three services wait for ms-storage
  (`service_healthy`). In Kubernetes the Service name always resolves. Scenario: the whole
  `user-deletion-scenarios.e2e.spec.ts` (avatar set in its `beforeAll`).
- **G9, the files of a deleted post or event, of a replaced avatar or cover, stayed downloadable.**
  post-processor-storage releases them (`releaseForEntity` on `post.deleted` / `event.deleted`,
  `releaseFile` on `*_replaced`: status `ORPHANED`), but only `releaseForOwner` wrote the
  `storage.cleanup_files` job (`npm-packages/packages/domain-storage/src/repositories/postgres-file.repository.ts`),
  so nothing purged them. Fixed by npm-packages#291 (domain-storage 0.14.0: `releaseForEntity`
  and `releaseFile` write the job in their transaction, `requestPurge` for the periodic trigger)
  and post-processors-runner#68; periodic trigger: ms-storage#47 (`request-file-purge` command)
  and its CronJob in the deploy repo. Scenario: `storage-release-scenarios.e2e.spec.ts`. Caveat: the purge
  takes every `ORPHANED` file (`listPurgeCandidates` is global), so a cleanup job written by a
  parallel suite (any deleted user who had files) can purge these files too; the deterministic
  proof of the bug is the domain-storage integration test, the scenario proves the fix end to end.
- **Observations (inference, not verified at runtime).** `SAGA_GATHER_COMPLETION_MAPPING` sends the
  completion of EVENT_DELETION, POST_DELETION and USER_CREATION to their trigger streams
  (`messaging/src/sagas/gather-registry.ts:32`, `:42`, `:47`), against the rule of the
  async-event-flow skill; consumers filter by type, so the effect is extra traffic only.
  post-processor-user reads its job outbox streams without `getEventStreamName`
  (`post-processor-user/src/post-processors/options/job-outbox-success-options.ts:9`).

## Decisions

- **post-processor-event runs with `GEOCODING_ENABLED=false` in the E2E stack.** With
  `NODE_ENV=test` the geocoder returns fixed Paris coordinates and would overwrite the locations the
  scenarios set with `PATCH /events/:id` (area searches would break). Consequence: `event.geocoded`
  is not emitted, so the EVENT_CREATION gather never completes in E2E, and the reaper is off in
  `NODE_ENV=test`, so it stays PENDING. `event.created` WS notifications remain untestable.
- **The account deletion scenario builds one rich world and deletes it once** (shared `beforeAll`,
  one `it` per domain). The failure path (`user.deletion_failed`, account stays PENDING_DELETION)
  is an `it.todo`: no public REST route makes a purge fail.

## Conventions

- Every scenario creates its own users (`ScenarioWorld`), coordinates (`createSuiteGeo`) and
  posts; assertions read lists scoped to that data. `ScenarioWorld.close()` deletes it.
- Never a fixed sleep: `eventually`, `waitForSocketEvent`, `recordSocketEvents`.
- Ordering scenarios use a **fence**: a later entity on the same streams proves both events of the
  first one were processed (a stream is read in order within a consumer group).
- A scenario that needs a runner missing from the stack is an `it.todo` under a `describe` named
  after the runners, never a silent skip. A system bug is an `it.failing` with its gap id.
- **Fault injection** (`e2e/faults/`, helper `e2e/helpers/network-fault.helper.ts`): a link between
  two services (`ms-post` or `ms-event` towards `ms-storage`) goes through a Toxiproxy relay of the
  ci-tools compose and is cut with `withCut(from, to, fn)`, which always restores it. A cut link is
  cut for every running test, so `yarn test:e2e` runs the parallel pass without `e2e/faults/`, then
  these suites alone in band (`scripts/run-e2e.sh`). `TOXIPROXY_URL` is required
  (set by the ci-tools compose): without it the suites fail loudly. After a restore, the caller
  reconnects after about 1 s: wait with `eventually`.
