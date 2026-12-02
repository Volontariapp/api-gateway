# api-gateway

REST entry point of Volontariapp: authenticates clients, validates requests and forwards them to the domain microservices over gRPC.

## Overview

- **Backend for frontend.** Serves the React Native app ([`nativapp`](https://github.com/Volontariapp/nativapp)) under the global prefix `/api/v1`. It holds no business logic: it authenticates, validates, calls the target microservice and maps the answer (or the error) to HTTP.
- **Authentication and roles.** Global `AccessTokenGuard` (JWT access token) and `RolesGuard` from `@volontariapp/auth`, plus `AccessTokenMiddleware` and a `RefreshTokenMiddleware` on the refresh route (`src/main.ts`). Routes marked `@Public()` skip the guard.
- **Internal token.** For every authenticated request, the global `GrpcInternalInterceptor` (`@volontariapp/auth`, registered in `src/app.module.ts`) signs an internal token for the caller and exposes it as gRPC metadata (`x-internal-token`) on `req['internalMetadata']`. Controllers pass that metadata to each gRPC call; the microservices reject calls without it.
- **gRPC clients.** One client per domain service: ms-user, ms-post, ms-event, ms-social, ms-storage and ms-ranking (`src/grpc/grpc-client.options.ts`).
- **Deferred processing (HTTP 206).** When a microservice cannot complete a write synchronously (for example its database fails), it schedules a fallback job and raises `FALLBACK_ACTIVATED`, a `PartialContentError` from `@volontariapp/errors-nest`. The global `GlobalExceptionFilter` turns it into `206 Partial Content`. Event commands, user commands (user and admin) and `GET /ranking/events` document this status.
- **WebSocket proxy.** Socket.IO traffic (`/socket.io` and `/api/v1/socket.io`) is proxied to [`ws-service`](https://github.com/Volontariapp/ws-service). The access token is read from the `token` query parameter (or the request headers), verified, and replaced by an internal token sent as the `x-internal-token` header (`src/modules/ws-proxy/ws-proxy.middleware.ts`).
- **API documentation.** Swagger/OpenAPI documents per domain, with a Scalar reference, served under `/docs` (`src/common/swagger-setup.ts`).

## Architecture

```mermaid
flowchart LR
    App[nativapp] -- HTTPS /api/v1 --> GW[api-gateway]
    App -- WSS /socket.io --> GW
    GW -- gRPC + x-internal-token --> MS[ms-user, ms-post, ms-event, ms-social, ms-storage, ms-ranking]
    GW -- WebSocket proxy, live grants over HTTP --> WS[ws-service]
```

### Modules (`src/modules`)

| Module     | Role                                                                                                                     |
| :--------- | :----------------------------------------------------------------------------------------------------------------------- |
| `user`     | Sign-up, login, token refresh, profiles, badges, leaderboard, account deletion, admin user routes (ms-user).             |
| `event`    | Event lifecycle and requirements, admin event routes (ms-event).                                                         |
| `post`     | Posts and comments (ms-post).                                                                                            |
| `social`   | Follows, blocks, feeds, likes, participations, wishes and post-event links (ms-social).                                  |
| `storage`  | File upload flow (ms-storage) and `PublicFileUrlModule`, which builds public file URLs from `S3_PUBLIC_BASE_URL`.        |
| `ranking`  | Ranked event feed and ranking commands (ms-ranking, with event content from ms-event).                                   |
| `live`     | Live location sharing for an event: grants and revokes access on the internal HTTP endpoints of ws-service.             |
| `system`   | Admin-only data seeding (`POST /system/seed`, `GET /system/seed/status`).                                                |
| `health`   | `GET /health` probe.                                                                                                     |
| `helper`   | Development token helpers under `/helpers/tokens` (public routes). Loaded in every environment except `test`.           |
| `ws-proxy` | Socket.IO proxy to ws-service, described above.                                                                          |

## Getting started

### Prerequisites

- Node.js >= 24.14.0 (see `.nvmrc`)
- Yarn 4 (`corepack enable`)
- Docker, to run the microservices and their databases locally (the shared stack lives in [`ci-tools`](https://github.com/Volontariapp/ci-tools))
- The key files referenced in `config/*.config.json` under `certs/` (access, refresh and internal keys)

### Install and run

```bash
yarn install

# Hot reload, NODE_ENV=local (config/local.config.json)
yarn start:local

# Hot reload, NODE_ENV=development
yarn start:dev

# Production build
yarn build
yarn start:prod
```

The HTTP server listens on `PORT` (3000 by default). The API is served under `/api/v1` and the interactive documentation under `/docs` (`/docs/event`, `/docs/post`, `/docs/user`, `/docs/social`, `/docs/admin`, ...; the full list is logged at startup).

### Tests

```bash
# Unit tests
yarn test
yarn test:cov

# Architecture check of the DTOs (also run in CI)
yarn check-arch

# End-to-end suites, against a running stack
yarn test:e2e
```

`yarn test:e2e` runs `scripts/run-e2e.sh`: the suites in parallel (`test:e2e:parallel`), then the fault-injection suites of `e2e/faults/` alone in band (`test:e2e:faults`). The fault suites need `TOXIPROXY_URL`, which the ci-tools compose sets. In CI, the E2E suites run in the `api-gateway-e2e` image (`Dockerfile.e2e`) against the full stack. The catalogue of asynchronous scenarios is in [`e2e/scenarios/README.md`](e2e/scenarios/README.md).

### Other scripts

| Script                | Purpose                                                       |
| :-------------------- | :------------------------------------------------------------ |
| `yarn lint`           | ESLint with autofix.                                          |
| `yarn format`         | Prettier on `src` and `test`.                                 |
| `yarn seed:data`      | Seed demo data (`scripts/seed-data.ts`).                      |
| `yarn swagger:export` | Build, export the OpenAPI documents and generate Markdown.    |

## Configuration

Configuration is loaded by `@volontariapp/config` from `config/default.config.json`, overridden by `config/<NODE_ENV>.config.json`, then by the environment variables mapped in `config/custom-env-vars.json`. It is validated against `CustomConfig` (`src/config/base-config.ts`).

| Variable                            | Config key                              | Default (`default.config.json`) |
| :---------------------------------- | :-------------------------------------- | :------------------------------ |
| `PORT`                              | `port`                                  | `3000`                          |
| `LOGGER_LEVEL`                      | `logger.level`                          | `info`                          |
| `LOGGER_FORMAT`                     | `logger.format`                         | `text`                          |
| `AUTH_ACCESS_TOKEN_PUBLIC_KEY_PATH` | `auth.accessTokenPublicKeyPath`         | `certs/access.pub`              |
| `AUTH_REFRESH_TOKEN_PUBLIC_KEY_PATH`| `auth.refreshTokenPublicKeyPath`        | `certs/refresh.pub`             |
| `AUTH_INTERNAL_PRIVATE_KEY_PATH`    | `auth.internalPrivateKeyPath`           | `certs/internal.key`            |
| `AUTH_INTERNAL_EXPIRES_IN`          | `auth.internalExpiresIn`                | `1h`                            |
| `MS_USER_URL`                       | `microServices.msUserUrl`               | `localhost:5001`                |
| `MS_POST_URL`                       | `microServices.msPostUrl`               | `localhost:5002`                |
| `MS_EVENT_URL`                      | `microServices.msEventUrl`              | `localhost:5003`                |
| `MS_SOCIAL_URL`                     | `microServices.msSocialUrl`             | `localhost:5004`                |
| `MS_STORAGE_URL`                    | `microServices.msStorageUrl`            | `localhost:5006`                |
| `MS_RANKING_URL`                    | `microServices.msRankingUrl`            | `localhost:5007`                |
| `MS_WS_URL`                         | `microServices.msWsUrl` (WebSocket proxy and live grants) | `localhost:3005`  |
| `S3_PUBLIC_BASE_URL`                | `storage.publicBaseUrl` (optional)      | none                            |

`NODE_ENV` selects the override file (`local`, `development`, `test`, `production`). The access and refresh token private keys and lifetimes (`auth.accessTokenPrivateKeyPath`, `auth.refreshTokenPrivateKeyPath`, `auth.accessTokenExpiresIn`, `auth.refreshTokenExpiresIn`) are optional and have no environment variable mapping.

## Project structure

```text
src/
├── common/       # decorators (GatewayController), DTO helpers, filters, guards, interceptors, pagination, Swagger setup, HTTP tuning
├── config/       # CustomConfig and AppConfigService
├── grpc/         # gRPC client registration (one client per microservice)
├── modules/      # one module per domain, see the table above
├── app.module.ts
└── main.ts       # bootstrap: global prefix, guards, pipes, filter, Swagger
e2e/              # end-to-end suites by domain, scenarios/ and faults/
scripts/          # E2E runner, DTO architecture check, data seeding, Swagger export
config/           # configuration files per NODE_ENV and env var mapping
```

More detail (in French): [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/TESTS.md](docs/TESTS.md).

## CI/CD

GitHub Actions (`.github/workflows/ci.yml`) runs the DTO architecture check, then the shared workflows of `ci-tools`: service CI, Docker image build and push, the E2E orchestrator and the E2E matrix check. Once these pass, the deploy job updates the submodule in the [`deploy`](https://github.com/Volontariapp/deploy) repository, which ArgoCD syncs to the K3s cluster.

## Related repositories

- [`ws-service`](https://github.com/Volontariapp/ws-service): WebSocket server behind the proxy
- [`ms-user`](https://github.com/Volontariapp/ms-user), [`ms-event`](https://github.com/Volontariapp/ms-event), [`ms-post`](https://github.com/Volontariapp/ms-post), [`ms-social`](https://github.com/Volontariapp/ms-social), [`ms-storage`](https://github.com/Volontariapp/ms-storage), [`ms-ranking`](https://github.com/Volontariapp/ms-ranking): gRPC services called by the gateway
- [`npm-packages`](https://github.com/Volontariapp/npm-packages): shared packages (`@volontariapp/auth`, `contracts`, `errors-nest`, `config`, ...)
- [`ci-tools`](https://github.com/Volontariapp/ci-tools): shared CI workflows and local docker-compose stack
- [`deploy`](https://github.com/Volontariapp/deploy): Kubernetes manifests (GitOps)
- Organization: [github.com/Volontariapp](https://github.com/Volontariapp)
