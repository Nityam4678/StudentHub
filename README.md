# StudentHub

StudentHub is a beginner-friendly JavaScript monorepo with two independently
deployable Express APIs. Each API has its own dependencies, Dockerfile, tests,
environment settings, MongoDB container, and persistent database volume.

## Project structure

```text
StudentHub/
├── apps/
│   ├── student-api/
│   │   ├── src/
│   │   │   ├── middleware/
│   │   │   ├── models/
│   │   │   ├── routes/
│   │   │   ├── app.js
│   │   │   ├── config.js
│   │   │   ├── metrics.js
│   │   │   └── server.js
│   │   ├── test/
│   │   ├── .env.example
│   │   ├── .dockerignore
│   │   ├── Dockerfile
│   │   ├── package.json
│   │   └── package-lock.json
│   └── task-api/
│       └── (same layout as student-api)
├── infrastructure/
│   ├── nginx/
│   │   └── nginx.conf
│   ├── monitoring/
│   │   ├── prometheus.yml
│   │   ├── grafana/
│   │       ├── dashboards/
│   │       └── provisioning/
│   │   └── systemd/
│   └── docker-compose/
│       ├── server-1.yml
│       ├── server-1.env.example
│       ├── server-2.yml
│       └── server-2.env.example
├── docs/
│   ├── aws-ec2-deployment.md
│   ├── five-applications-two-server-architecture.md
│   ├── github-actions-cicd.md
│   ├── monitoring.md
│   ├── troubleshooting-simulation.md
│   └── monitoring-report-template.md
├── scripts/
│   ├── deploy-ghcr-image.sh
│   ├── export-container-health.sh
│   └── k6/
│       ├── student-api.js
│       └── task-api.js
├── .github/
│   ├── modernize/
│   │   └── assessment/engines/facts/architecture-diagram.md
│   └── workflows/
│       └── deploy.yml
├── .gitignore
└── README.md
```

For each application, `src/models` defines its MongoDB schema, `src/routes`
implements CRUD endpoints, `src/middleware` handles asynchronous errors and
formats failures, `src/metrics.js` exports bounded Prometheus HTTP metrics,
`src/app.js` assembles the HTTP app, and `src/server.js` connects MongoDB
before listening. `src/config.js` reads the app's local environment.
`test/api.test.js` checks health, metrics, and CRUD behavior using a small
in-memory model; no MongoDB is needed to run tests. The Dockerfile and
`.dockerignore` define that app's container, while the package files hold its
own dependencies and reproducible lockfile.

`server-1.yml` runs the Student API, its MongoDB, and Nginx. Nginx publishes
the public entry point and forwards `/students` to Server 1's API and `/tasks`
to Server 2's private IP. `server-2.yml` binds the Task API only to Server 2's
private IP. Both MongoDB containers use named volumes on internal Docker
networks and have no published ports.

The manual AWS console setup, scoped security-group rules, SSH, Docker
installation, source transfer, per-instance deployment commands, health
checks, and optional DNS/HTTPS guidance are in
[docs/aws-ec2-deployment.md](./docs/aws-ec2-deployment.md). The guide does not
create AWS resources; review your approved sandbox and costs before launch.

The [GitHub Actions workflow](./.github/workflows/deploy.yml) tests both APIs,
publishes separate SHA-tagged GHCR images, and deploys only the changed app.
See [docs/github-actions-cicd.md](./docs/github-actions-cicd.md) for required
repository secrets, rollout behavior, and independent rollback commands.

The [monitoring guide](./docs/monitoring.md) configures private Prometheus and
Grafana access on Server 1, host/container metrics from both instances, and
bounded independent k6 tests. Use
[docs/monitoring-report-template.md](./docs/monitoring-report-template.md) to
record the results.

The [five-application architecture proposal](./docs/five-applications-two-server-architecture.md)
describes the planned distribution, routing, security, sizing, backup,
recovery, and future scaling. It is planning documentation only: the Employee,
Inventory, and URL Shortener APIs have not been implemented.
The [current two-API architecture diagrams](./.github/modernize/assessment/engines/facts/architecture-diagram.md)
document the implementation that exists today.

## Troubleshooting and rollback

The [two-server troubleshooting simulation](./docs/troubleshooting-simulation.md)
covers four practical drills: an incorrect Server 1 Student entry-port
mapping, Task API-to-MongoDB connectivity on Server 2, Nginx-to-Task API
private networking, and GitHub Actions SSH configuration. Each drill
documents symptoms, diagnostic commands, root cause, repair, verification,
and prevention.

Run fault reproduction only in an isolated staging copy with dummy data; do
not inject faults into production. The runbook's repair and verification
commands are scoped to one service and do not remove database volumes.

| Drill | First checks | Repair direction |
| --- | --- | --- |
| Student entry port (Server 1) | Compose `port nginx 80`, `ps`, Nginx logs, and local `/health` | Restore `STUDENT_API_PORT=80`; recreate only Nginx |
| Task API to MongoDB (Server 2) | Compose `ps`, API/database logs, Task API health | Restore `mongodb://task-mongodb:27017/studenthub_tasks`; recreate only Task API |
| Nginx to Task API (both) | Nginx logs, Server 1 private-IP route, Server 2 `:3002` health and security group | Correct Server 1's Task private IP and/or the private-only Server 2 ingress rule |
| GitHub Actions SSH | Failed workflow step, exact host/user, key and verified known-host entries | Correct test repository SSH secrets; retain strict host-key checking |

Rollback is independent by application. On **Server 1**, enter the token
without echoing it and run:

```sh
read -rsp 'GHCR read token: ' GHCR_PULL_TOKEN; printf '\n'
printf '%s\n' "$GHCR_PULL_TOKEN" | bash ~/studenthub/scripts/deploy-ghcr-image.sh student rollback '<GHCR_PULL_USERNAME>'
unset GHCR_PULL_TOKEN
curl -fsS http://127.0.0.1/health
```

On **Server 2**, use `task rollback` instead and verify
`http://<SERVER_2_PRIVATE_IP>:3002/health`. These commands restore the previous
immutable SHA-tagged GHCR image recorded for that application, verify health,
and leave the other API, host, and database volumes untouched. Keep the prior
image/tag available; do not prune it. The linked runbook has complete
diagnostics and post-rollback checks.

## Run locally with Node.js

For local development outside Compose, use Node.js `^22`, `^24`, or `>=26`,
point the app's `MONGODB_URI` at a local MongoDB instance (or add a temporary
development-only MongoDB port mapping). Then copy the app's `.env.example` to
`.env`, install dependencies, and run it:

```powershell
cd apps\student-api
Copy-Item .env.example .env
npm install
npm run dev
```

For the task service, use `cd apps\task-api` instead. Each app reads its
`MONGODB_URI` and `PORT` from its own `.env` file.

## API endpoints

Both APIs use the same CRUD routes and response envelope (`success`, `message`,
and `data`):

| Method | Student API | Task API |
| --- | --- | --- |
| GET | `/students` | `/tasks` |
| GET | `/students/:id` | `/tasks/:id` |
| POST | `/students` | `/tasks` |
| PUT | `/students/:id` | `/tasks/:id` |
| DELETE | `/students/:id` | `/tasks/:id` |

These are the public paths through Server 1's Nginx. The Express applications
keep their internal routes at `/api/students` and `/api/tasks`; Nginx rewrites
the public prefixes to those routes. `GET /health` checks Server 1's Student
API; `GET /tasks/health` checks the Task API on Server 2 through Nginx.

Students require `name`, `email`, and `course`; `age` is optional. Tasks require
`title`; `description` is optional, `status` defaults to `todo` (allowed values:
`todo`, `in_progress`, `done`), and `dueDate` is optional.

Error responses use `{ "success": false, "message": "..." }`. The health
endpoint returns HTTP 503 when the app cannot reach its MongoDB.
Each API also exposes a private `/metrics` endpoint for Prometheus; the
public Nginx routes do not forward that path.

## Tests

Each app includes API tests that run without a MongoDB server:

```powershell
cd apps\student-api
npm install
npm test
```

Run the same commands from `apps\task-api` to test the Task API.

No frontend or AWS resources are provisioned by this repository. CI/CD
deployment requires the manual EC2 setup and repository secrets documented
above.
