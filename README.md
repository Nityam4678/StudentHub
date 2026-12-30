# DeployDesk - Two-Server DevOps Simulation

DeployDesk is a JavaScript monorepo demonstrating two independently
deployable REST APIs on two AWS EC2 instances. The repository is named
StudentHub; DeployDesk is the assignment and architecture name used in this
submission.

> **Submission status:** The two APIs, container and Compose definitions,
> Nginx configuration, GitHub Actions workflow, monitoring configuration,
> bounded k6 scripts, and operational runbooks are in the repository. AWS
> resources, repository secrets, DNS, certificates, and live deployment
> results are environment-specific and are not represented as provisioned or
> verified here. Employee, Inventory, and URL Shortener are proposals only.

## 1. Project overview and objectives

The current deployment places:

- **Server 1:** Student Management API, its MongoDB container, Nginx reverse
  proxy, Prometheus, Grafana, and Node Exporter.
- **Server 2:** Task Management API, its MongoDB container, and Node Exporter.

The project objectives are to keep the APIs and their data stores isolated,
exercise per-application container builds and deployments, route requests
through one controlled entry point, observe host and application health,
practice safe troubleshooting and rollback, and document a path to a larger
five-application layout.

### Implemented, environment-dependent, and proposed

| Status | Scope |
| --- | --- |
| Implemented in the repository | Student and Task CRUD APIs, tests, Dockerfiles, Compose stacks, Nginx path routing, versioned GHCR deployment workflow and per-app rollback script, Prometheus/Grafana configuration, Node Exporter, and bounded k6 scripts |
| Requires external setup or live evidence | EC2 instances, VPC/security groups, GitHub secrets, registry access, running containers, public DNS, HTTPS certificates, dashboard screenshots, and measured load-test results |
| Proposed only | Employee, Inventory, and URL Shortener applications; five-app deployment; automated off-host database backup; multi-host scheduling and high availability |

This repository does not provision AWS resources. The GitHub Actions workflow
requires already-configured hosts, secrets, and registry permissions. No live
AWS deployment, domain, certificate, or performance measurement is claimed
by this README.

## 2. Technology stack

| Area | Technology |
| --- | --- |
| Application language and runtime | JavaScript, Node.js 24 container image |
| APIs | Express 4, Mongoose 9, MongoDB 8 |
| Tests | Node.js built-in test runner and Supertest |
| Containers | Docker Engine, per-application Dockerfiles, Docker Compose CLI plugin |
| Edge routing | Nginx on Server 1 |
| CI/CD | GitHub Actions, GitHub Container Registry (GHCR), SSH |
| Host metrics | Prometheus, Grafana, Node Exporter |
| Load testing | k6; read-only collection requests with bounded virtual users and duration |
| Deployment target | Two separately managed Amazon Linux 2023 EC2 hosts, when provisioned |

The current API package manifests support Node.js `^22`, `^24`, or `>=26`.
The Dockerfiles and CI workflow use Node.js 24.

## 3. Two-EC2 architecture

The diagram shows the implemented service placement. DNS and HTTPS are
optional deployment steps, not configured endpoints. Server 1 is the only
public API entry point; Server 2 and its Task API are reached over private
VPC networking.

<!-- mermaid-checked: no \n, no em-dash/en-dash, no {} in labels, subgraphs are id["label"], arrows are -->|"label"|, all subgraphs closed by end, ids unique -->
```mermaid
flowchart TD
    subgraph Public["Public access"]
        Clients["API clients"]
        DNS["DNS if configured"]
    end
    subgraph Delivery["Build and delivery"]
        Actions["GitHub Actions"]
        GHCR["GHCR SHA tagged images"]
    end
    subgraph VPC["AWS VPC"]
        subgraph InstanceOne["EC2 Instance 1"]
            Nginx["Nginx reverse proxy"]
            Student["Student API container"]
            StudentDB[("Student MongoDB volume")]
            Prometheus["Prometheus private"]
            Grafana["Grafana loopback only"]
            ExporterOne["Node Exporter"]
        end
        subgraph InstanceTwo["EC2 Instance 2"]
            Task["Task API container"]
            TaskDB[("Task MongoDB volume")]
            ExporterTwo["Node Exporter"]
        end
    end

    DNS -.->|"points to Server 1 when configured"| Nginx
    Clients -->|"HTTP TCP 80 currently"| Nginx
    Nginx -->|"students path"| Student
    Nginx -->|"tasks path over private VPC"| Task
    Student -->|"private Docker network"| StudentDB
    Task -->|"private Docker network"| TaskDB
    Actions -->|"build and publish"| GHCR
    Actions -->|"SSH deploy Server 1"| Student
    Actions -->|"SSH deploy Server 2"| Task
    GHCR -->|"pull versioned image"| Student
    GHCR -->|"pull versioned image"| Task
    Prometheus -->|"scrape API metrics"| Student
    Prometheus -->|"scrape API metrics"| Task
    Prometheus -->|"scrape host metrics"| ExporterOne
    Prometheus -->|"scrape host metrics"| ExporterTwo
    Grafana -->|"query metrics"| Prometheus
```

Server 1 exposes Nginx on host TCP 80 in the current Compose configuration.
Grafana binds to host loopback TCP 3001, and Prometheus has no published host
port. Server 2 binds Task API host TCP 3002 to its private address. Neither
MongoDB port is published. DNS and HTTPS require a domain and certificate
process selected by the operator.

## 4. Repository structure

```text
StudentHub/
├── apps/
│   ├── student-api/                 # Student Express API, tests, Dockerfile
│   └── task-api/                    # Task Express API, tests, Dockerfile
├── infrastructure/
│   ├── docker-compose/              # Independent Server 1 and Server 2 stacks
│   ├── nginx/nginx.conf             # Public path routing
│   └── monitoring/                  # Prometheus and Grafana configuration
├── scripts/
│   ├── deploy-ghcr-image.sh         # Image deploy and per-app rollback
│   ├── export-container-health.sh   # Docker health to Prometheus textfile metrics
│   └── k6/                          # Separate bounded API checks
├── .github/workflows/deploy.yml     # CI, image publishing, and deployment
├── docs/
│   ├── aws-ec2-deployment.md
│   ├── github-actions-cicd.md
│   ├── monitoring.md
│   ├── monitoring-report-template.md
│   ├── troubleshooting-simulation.md
│   └── five-applications-two-server-architecture.md
└── README.md
```

Each application has its own `package.json`, lockfile, `.env.example`,
Dockerfile, `.dockerignore`, `src/`, and `test/`. The current two-API
architecture diagrams are also available at
[architecture-diagram.md](./.github/modernize/assessment/engines/facts/architecture-diagram.md).

## 5. API endpoints

Public paths below are served through Nginx on Server 1. Nginx rewrites them
to the APIs' internal Express routes.

| Method | Student API | Task API |
| --- | --- | --- |
| GET | `/students` | `/tasks` |
| GET | `/students/:id` | `/tasks/:id` |
| POST | `/students` | `/tasks` |
| PUT | `/students/:id` | `/tasks/:id` |
| DELETE | `/students/:id` | `/tasks/:id` |
| GET | `/health` | `/tasks/health` through Nginx |

Internal routes are `/api/students` and `/api/tasks`. Student records require
`name`, `email`, and `course`; `age` is optional. Task records require
`title`; `description`, `status`, and `dueDate` are optional (`status`
defaults to `todo`). Success responses use `success`, `message`, and `data`;
errors use `success: false` and `message`. Health checks return HTTP 503 when
the application cannot reach its MongoDB.

Both APIs expose `/metrics` for Prometheus on private networks. Nginx does
not publish that endpoint publicly.

## 6. Local development and tests

Install Node.js 24 (or another version supported by the package engine) and
provide a local MongoDB matching the app's `MONGODB_URI`. The example
environment files use Student MongoDB on `127.0.0.1:27017` and Task MongoDB
on `127.0.0.1:27018`; start local MongoDB instances or update the URI for
your local development setup. Do not copy production secrets into a local
`.env` file.

**Student API - PowerShell from the repository root:**

```powershell
Set-Location .\apps\student-api
Copy-Item .env.example .env
npm ci
npm test
npm run dev
```

**Task API - PowerShell from the repository root:**

```powershell
Set-Location .\apps\task-api
Copy-Item .env.example .env
npm ci
npm test
npm run dev
```

Tests use in-memory models and do not require MongoDB. Run `npm test` in
each application directory. The `.env` files are ignored by Git.

## 7. Docker and Compose

Each API Dockerfile builds a separate Node.js image and runs the API as the
non-root `node` user. Compose provides independent services, internal
application/database networks, named MongoDB volumes, health checks, and
restart policies. MongoDB is not published to the host. Compose projects
manage only the services on their own EC2 host; Compose is not a
multi-instance scheduler.

After following the [EC2 deployment runbook](./docs/aws-ec2-deployment.md),
validate and start the appropriate stack on each server.

**On Server 2:**

```sh
cd ~/studenthub
sudo docker compose --env-file infrastructure/docker-compose/server-2.env \
  -f infrastructure/docker-compose/server-2.yml config --quiet
sudo docker compose --env-file infrastructure/docker-compose/server-2.env \
  -f infrastructure/docker-compose/server-2.yml up -d --build task-api
sudo docker compose --env-file infrastructure/docker-compose/server-2.env \
  -f infrastructure/docker-compose/server-2.yml ps --all
```

**On Server 1:**

```sh
cd ~/studenthub
sudo docker compose --env-file infrastructure/docker-compose/server-1.env \
  -f infrastructure/docker-compose/server-1.yml config --quiet
sudo docker compose --env-file infrastructure/docker-compose/server-1.env \
  -f infrastructure/docker-compose/server-1.yml up -d --build student-api nginx
sudo docker compose --env-file infrastructure/docker-compose/server-1.env \
  -f infrastructure/docker-compose/server-1.yml ps --all
```

These are host-side examples, not proof that containers are running. The
instance private IPs, environment files, and Server 1 Grafana password must
be set first. For builds, logs, health checks, stop/start operations, and
private-IP details, see the deployment and monitoring runbooks. Avoid
`docker compose down --volumes`; it deletes persistent database data.

## 8. AWS two-server deployment

The repository does not create EC2 instances. The
[manual AWS runbook](./docs/aws-ec2-deployment.md) covers Amazon Linux 2023,
instance and disk sizing, VPC/subnet selection, security groups, SSH
key-handling, Docker/Compose installation, source transfer, service startup,
health checks, and cost cautions.

The expected deployment order is:

1. Provision two approved EC2 instances in the same VPC and configure
   restricted security groups.
2. Install Docker and Compose on both hosts and prepare each host's ignored
   `.env` files.
3. Start Task API and its MongoDB on Server 2; verify its private health
   endpoint.
4. Configure Server 1's private target for Server 2, then start Student API
   and Nginx on Server 1.
5. Verify the Student and Task routes through Nginx and check Docker health
   on both servers.

No instance IDs, public IPs, domain names, or deployment result are supplied
here. Replace placeholders in the runbook only with values from an
authorized sandbox.

## 9. Nginx routing

The implemented configuration is
[nginx.conf](./infrastructure/nginx/nginx.conf). It proxies Student API
traffic to the local Compose service and Task API traffic to Server 2's
private address.

| Public request | Destination |
| --- | --- |
| `/students` and `/students/*` | Server 1 `student-api:3000`, rewritten to `/api/students` |
| `/health` | Student API health endpoint |
| `/tasks` and `/tasks/*` | Server 2 private TCP 3002, rewritten to `/api/tasks` |
| `/tasks/health` | Task API health endpoint on Server 2 |

The Server 2 private address is injected as `task-api` in the Nginx
container. If the private address changes, update Server 1's ignored
environment file and recreate Nginx. Do not publish the Task API or MongoDB
to the public internet as a workaround.

## 10. GitHub Actions CI/CD

The workflow at [deploy.yml](./.github/workflows/deploy.yml) runs tests for
both APIs. For pushes to `main`, it filters application paths and
independently builds and publishes the changed app image to GHCR using an
immutable full-commit tag. The matching deploy job uses SSH to update only
the corresponding EC2 host, then checks Docker and HTTP health. Manual runs
can select `student`, `task`, or `both`. Pull requests do not deploy.

Required repository secrets and flow:

| Secret | Purpose |
| --- | --- |
| `EC2_SERVER_1_HOST`, `EC2_SERVER_2_HOST` | SSH addresses of the already-provisioned hosts |
| `EC2_SSH_USER` | Host login account |
| `EC2_SSH_PRIVATE_KEY` | Dedicated deployment SSH private key |
| `EC2_SSH_KNOWN_HOSTS` | Verified host-key lines for strict SSH host verification |
| `GHCR_PULL_USERNAME`, `GHCR_PULL_TOKEN` | Read-only access for EC2 to pull private images |

Image publishing uses the workflow's permission-scoped `GITHUB_TOKEN`. Do
not store AWS access keys, commit private keys, disable strict host-key
checking, or put application secrets in workflow logs. The full setup,
permissions, triggers, and rollback behavior are in
[docs/github-actions-cicd.md](./docs/github-actions-cicd.md). GitHub Actions
does not provision AWS resources.

## 11. Monitoring and bounded load tests

The monitoring configuration runs Prometheus and Grafana on Server 1, with
Node Exporter on both hosts. Prometheus scrapes host metrics, API metrics,
Grafana, and the local Prometheus target. Server 1 binds Grafana to
`127.0.0.1:3001`; Prometheus has no published host port. Use the
[monitoring guide](./docs/monitoring.md) for private-IP setup, dashboard
provisioning, systemd container-health export, and Grafana SSH tunneling.

Useful host commands:

```sh
# On Server 1
sudo docker compose --env-file infrastructure/docker-compose/server-1.env \
  -f infrastructure/docker-compose/server-1.yml ps --all
sudo docker compose --env-file infrastructure/docker-compose/server-1.env \
  -f infrastructure/docker-compose/server-1.yml logs --tail=100 prometheus grafana student-api nginx

# On Server 2
sudo docker compose --env-file infrastructure/docker-compose/server-2.env \
  -f infrastructure/docker-compose/server-2.yml ps --all
sudo docker compose --env-file infrastructure/docker-compose/server-2.env \
  -f infrastructure/docker-compose/server-2.yml logs --tail=100 task-api task-mongodb
```

Prometheus, Grafana, MongoDB, and Node Exporter must remain private. SSH
tunnel to Grafana rather than publishing its port publicly.

The k6 scripts perform read-only `GET` collection checks, with two virtual
users, 30 seconds, and a one-second pacing delay. Run one API at a time
against an approved sandbox only:

```powershell
$BaseUrl = "http://<APPROVED_SERVER_1_ENDPOINT>"
New-Item -ItemType Directory -Force .\k6-results | Out-Null
k6 run --env "BASE_URL=$BaseUrl" .\scripts\k6\student-api.js
k6 run --env "BASE_URL=$BaseUrl" .\scripts\k6\task-api.js
```

Use the approved HTTPS hostname instead if HTTPS has actually been
configured. The scripts enforce conservative check, failure-rate, and
latency thresholds and write JSON summaries under `k6-results/`. No
throughput or latency values are claimed here. The
[monitoring report template](./docs/monitoring-report-template.md) is for
recording real measurements.

## 12. Troubleshooting scenarios

The [troubleshooting simulation](./docs/troubleshooting-simulation.md)
contains diagnostic commands, a root cause, a targeted fix, verification,
and prevention steps for each drill. Reproduce faults only on isolated
staging hosts with dummy data.

| Scenario | Typical symptom | First checks |
| --- | --- | --- |
| Incorrect Student entry-port mapping on Server 1 | Student route unavailable through the expected entry port | `docker compose ... ps --all`, `port nginx 80`, Nginx logs, `/health` |
| Task API cannot connect to MongoDB on Server 2 | Task API exits/restarts or health endpoint is unavailable | Task API and MongoDB logs, Compose network, MongoDB service URI |
| Nginx cannot reach Task API | `/tasks` returns an upstream error while `/students` works | Nginx logs, Server 2 private TCP 3002, security-group source |
| GitHub Actions SSH configuration is wrong | Deploy job fails at SSH/SCP after tests or image build | Failed workflow step, host/user, key and verified known-host entries |

Never inject these faults into production or broaden security groups to
"test" connectivity.

## 13. Independent application rollback

Images use SHA-versioned tags, not only `latest`. The deployment script
records current and previous image references separately on each host. It
rolls back only the selected app, verifies health, does not prune images, and
does not delete MongoDB volumes. Student API rollback runs on Server 1 and
restarts Nginx; Task API rollback runs on Server 2 without changing Server 1.

**Student API - run on Server 1:**

```sh
read -rsp 'GHCR read token: ' GHCR_PULL_TOKEN
printf '\n'
printf '%s\n' "$GHCR_PULL_TOKEN" | bash ~/studenthub/scripts/deploy-ghcr-image.sh \
  student rollback '<GHCR_PULL_USERNAME>'
unset GHCR_PULL_TOKEN

sudo docker compose --env-file ~/studenthub/infrastructure/docker-compose/server-1.env \
  -f ~/studenthub/infrastructure/docker-compose/server-1.yml ps student-api nginx
curl -fsS http://127.0.0.1/health
```

**Task API - run on Server 2:**

```sh
read -rsp 'GHCR read token: ' GHCR_PULL_TOKEN
printf '\n'
printf '%s\n' "$GHCR_PULL_TOKEN" | bash ~/studenthub/scripts/deploy-ghcr-image.sh \
  task rollback '<GHCR_PULL_USERNAME>'
unset GHCR_PULL_TOKEN

sudo docker compose --env-file ~/studenthub/infrastructure/docker-compose/server-2.env \
  -f ~/studenthub/infrastructure/docker-compose/server-2.yml ps task-api
curl -fsS http://<SERVER_2_PRIVATE_IP>:3002/health
```

Replace placeholders with the actual GHCR account and Server 2 private
address. The rollback script exchanges current and previous references after
a successful rollback, allowing the same command to roll forward. Keep both
the previous image and its registry tag until recovery is no longer needed.

## 14. Five-application infrastructure proposal

The proposed distribution is Student, Employee, Inventory, and Nginx on
Server 1; Task and URL Shortener on Server 2. The proposal describes
independent API/database containers, path routing, resource estimates,
private networking, secrets, backups, host recovery, and a third-server
growth path. Employee, Inventory, and URL Shortener have not been built or
deployed.

Read [the five-application proposal](./docs/five-applications-two-server-architecture.md)
for the Mermaid target diagram and design details. Do not treat its
proposed resources, routes, sizing, or backup design as deployed
configuration.

## 15. DNS and SSL

No approved domain or certificate is recorded in this submission. The
current example entry point is HTTP on Server 1 TCP 80. For a real approved
domain, point its public DNS record to Server 1's stable public address,
allow TCP 443 only as intended, terminate TLS at Nginx or an approved edge
service, automate certificate renewal, and test renewal/reload. Keep
certificate private keys outside Git and images. Server 2 should have no
public DNS record; Nginx reaches it by private VPC addressing.

The [AWS runbook](./docs/aws-ec2-deployment.md) discusses optional DNS and
HTTPS steps. These instructions are not evidence that DNS or SSL has been
configured.

## 16. Security and access controls

- Restrict public inbound traffic to the intended Nginx ports. Use TCP 443
  for HTTPS when configured and TCP 80 only for HTTP, redirect, or ACME
  needs.
- Limit SSH to an administrator CIDR where possible; use Session Manager if
  approved and available. Never open SSH to `0.0.0.0/0`.
- Allow Server 1 security group to reach Server 2 Task API TCP 3002 and
  Node Exporter TCP 9100 only. MongoDB, Prometheus, and Node Exporter are
  not public services.
- Keep each API on its own Docker network with its corresponding database.
  Run Node API containers as non-root. Restrict access to the Docker socket
  and host.
- Keep `.env`, SSH keys, registry tokens, and private keys out of Git.
  Rotate credentials and never print secrets in logs.
- Use least-privilege GitHub and EC2 access. The workflow SSHes to
  provisioned hosts and does not need AWS access keys.
- The Compose configuration isolates MongoDB at the network level, but
  production MongoDB authentication and unique least-privilege database
  users should be configured before handling sensitive data.

## 17. Database backups and disaster recovery

MongoDB data currently uses named Docker volumes on each EC2 host. A
persistent volume protects against ordinary container replacement; it is
not an off-host backup. This repository does not include an automated S3
database backup and restore implementation.

The recommended proposal is to take scheduled logical `mongodump` backups
for each database, encrypt them, and store them in a restricted S3 bucket
with retention and restore tests. Define business-approved recovery point
and recovery time objectives. Restore into an isolated volume/database,
validate the data and application health, and switch only after validation.
See the backup and failure-recovery sections in
[the five-app proposal](./docs/five-applications-two-server-architecture.md).

With the current topology, Server 1 failure removes the public Nginx ingress
and Student API; Server 2 APIs may continue running but have no public entry
path. Server 2 failure removes the Task API while Student API remains
available. Docker Compose does not provide automatic host failover. Restore
hosts from reviewed configuration and versioned images, restore data from
backups if necessary, then verify private routing and application health.

## 18. Limitations and future improvements

- Two EC2 instances and one Nginx entry point are single points of failure;
  no automatic failover or multi-host orchestration is configured.
- The current deployment guide uses private VPC HTTP between Server 1 and
  Server 2. Use TLS/mTLS if policy or data sensitivity requires it.
- The current MongoDB containers use local persistent volumes; automated
  off-host backups, tested restoration, database replication, and point-in-time
  recovery are not implemented.
- DNS and HTTPS require an approved domain and certificate process.
- Live cloud deployment, dashboard screenshots, and k6 result files must be
  supplied from the authorized environment; no results are fabricated here.
- The three additional applications are not implemented.

Future work could add automated encrypted backups and restore drills,
certificate renewal monitoring, stronger MongoDB authentication and
replication, a load balancer for resilient ingress, and ECS or another
orchestrator for multi-host scheduling. The five-application split is
documented separately and is not yet a deployment plan with measured
capacity.

## 19. Submission evidence

Fill these fields only with evidence from the actual authorized environment.
If a deployment or test has not been run, write **Not run** or **Not
deployed** rather than estimating a result.

| Evidence | Value to fill from a real run |
| --- | --- |
| Git commit submitted | `[Full commit SHA]` |
| Student API test run | `[CI run URL, date, and actual status]` |
| Task API test run | `[CI run URL, date, and actual status]` |
| Student API EC2 health check | `[Actual approved endpoint or Not deployed]` |
| Task API private health check | `[Actual result from Server 1 or Not deployed]` |
| GitHub Actions deployment run | `[Workflow run URL and deployed SHA tags or Not run]` |
| Grafana evidence | `[Dashboard screenshot path or Not captured]` |
| Student k6 summary | `[Actual JSON result path and test date or Not run]` |
| Task k6 summary | `[Actual JSON result path and test date or Not run]` |
| Database restore drill | `[Actual date and outcome or Not run]` |

Do not include credentials, private keys, `.env` values, or sensitive data in
screenshots or submitted logs.

## Detailed runbooks

- [Manual EC2 setup and deployment](./docs/aws-ec2-deployment.md)
- [GitHub Actions secrets and deployment flow](./docs/github-actions-cicd.md)
- [Prometheus, Grafana, Node Exporter, and k6](./docs/monitoring.md)
- [Monitoring report template](./docs/monitoring-report-template.md)
- [Four troubleshooting simulations](./docs/troubleshooting-simulation.md)
- [Five-application architecture proposal](./docs/five-applications-two-server-architecture.md)
