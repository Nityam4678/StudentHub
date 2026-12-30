# Five applications on two EC2 servers

## Purpose and scope

This is an infrastructure proposal, not an implementation. The Student and
Task APIs are the only applications currently present. Employee Management,
Inventory Management, and URL Shortener are proposed workloads only; this
document does not add their source code, Compose services, images, databases,
or routes.

The design keeps the requested placement: three APIs and public Nginx ingress
on Server 1, and two APIs on Server 2. Each API runs in its own Node.js
container. Each service should have its own health check, restart policy,
resource limit, environment configuration, versioned image, and release
history. Keep each API's MongoDB in a separately managed container and
persistent data volume unless a later database platform design explicitly
chooses otherwise.

<!-- mermaid-checked: no \n, no em-dash/en-dash, no {} in labels, subgraphs are id["label"], arrows are -->|"label"|, all subgraphs closed by end, ids unique -->
```mermaid
flowchart TD
    subgraph Public["Public access"]
        Clients["API clients"]
        PublicDNS["Public DNS api.company.example"]
    end
    subgraph Network["AWS VPC private networking"]
        subgraph HostOne["Server 1 - ingress and three APIs"]
            Nginx["Nginx HTTPS ingress"]
            Student["Student API container"]
            StudentDB[("Student MongoDB volume")]
            Employee["Employee API container proposed"]
            EmployeeDB[("Employee MongoDB volume proposed")]
            Inventory["Inventory API container proposed"]
            InventoryDB[("Inventory MongoDB volume proposed")]
            Prometheus["Prometheus private"]
            Grafana["Grafana loopback only"]
            ExporterOne["Node Exporter"]
        end
        subgraph HostTwo["Server 2 - two APIs"]
            Task["Task API container"]
            TaskDB[("Task MongoDB volume")]
            Shortener["URL Shortener container proposed"]
            ShortenerDB[("URL Shortener MongoDB volume proposed")]
            ExporterTwo["Node Exporter"]
        end
    end
    subgraph Managed["AWS managed support"]
        Parameters["Parameter Store SecureString"]
        Backups["Encrypted S3 backup bucket"]
    end

    PublicDNS -.->|"resolves to Server 1 public address"| Nginx
    Clients -->|"HTTPS 443"| Nginx
    Nginx -->|"path /students"| Student
    Nginx -->|"path /employees"| Employee
    Nginx -->|"path /inventory"| Inventory
    Nginx -->|"private VPC path /tasks"| Task
    Nginx -->|"private VPC path /r"| Shortener
    Student -->|"private Docker network"| StudentDB
    Employee -->|"private Docker network"| EmployeeDB
    Inventory -->|"private Docker network"| InventoryDB
    Task -->|"private Docker network"| TaskDB
    Shortener -->|"private Docker network"| ShortenerDB
    StudentDB -.->|"scheduled encrypted backup"| Backups
    EmployeeDB -.->|"scheduled encrypted backup"| Backups
    InventoryDB -.->|"scheduled encrypted backup"| Backups
    TaskDB -.->|"scheduled encrypted backup"| Backups
    ShortenerDB -.->|"scheduled encrypted backup"| Backups
    Prometheus -->|"scrape API metrics"| Student
    Prometheus -->|"scrape API metrics"| Employee
    Prometheus -->|"scrape API metrics"| Inventory
    Prometheus -->|"scrape API metrics"| Task
    Prometheus -->|"scrape API metrics"| Shortener
    Prometheus -->|"scrape host metrics"| ExporterOne
    Prometheus -->|"scrape host metrics"| ExporterTwo
    Parameters -.->|"least privilege runtime retrieval"| Student
    Parameters -.->|"least privilege runtime retrieval"| Employee
    Parameters -.->|"least privilege runtime retrieval"| Inventory
    Parameters -.->|"least privilege runtime retrieval"| Task
    Parameters -.->|"least privilege runtime retrieval"| Shortener
```

In the diagram, only the Server 1 Nginx listener is public. Server 2 APIs,
MongoDB, metrics endpoints, and monitoring interfaces remain private. AWS
security groups and host firewalls enforce the boundaries; a private VPC
address by itself is not an authorization control.

## Container and Compose service design

Plan one Docker service per API and one database service per application.
Nginx is a separate edge service on Server 1. This gives five independent
API containers, five separately managed MongoDB services/volumes, and one
public proxy. Each API image is versioned independently and built from only
its own application directory. Run Node as a non-root user, keep secrets out
of images and build arguments, and use health checks and `restart: unless-stopped`.

| Compose project | Services to manage | Where requests enter |
| --- | --- | --- |
| Server 1 | Nginx, Student API and database, Employee API and database, Inventory API and database, monitoring | Nginx on TCP 443 and optionally TCP 80 for redirect or ACME |
| Server 2 | Task API and database, URL Shortener and database, Node Exporter | Private VPC listeners for Task and URL Shortener only |

Use separate Compose project names and files for each EC2 host. Compose
provides service-level start, stop, restart, logs, health status, and image
updates on that host; it is not a multi-host scheduler. A typical operator
would start or update only a selected service, inspect its health and logs,
and keep database volumes out of routine application deployments. Do not
use `down --volumes` for normal releases. A full host `down` also removes
all services in that Compose project, so prefer a named service operation
when doing a targeted maintenance task.

For the current deployment, operators can inspect the Student project on
Server 1 and the Task project on Server 2 with the existing Compose files.
After a proposed API is implemented and added to its host's Compose file, the
same pattern can target only that API:

```sh
# Server 1: current service-management pattern
sudo docker compose --env-file infrastructure/docker-compose/server-1.env \
  -f infrastructure/docker-compose/server-1.yml ps --all
sudo docker compose --env-file infrastructure/docker-compose/server-1.env \
  -f infrastructure/docker-compose/server-1.yml logs --tail=100 student-api

# Future only: run after employee-api exists in server-1.yml
sudo docker compose --env-file infrastructure/docker-compose/server-1.env \
  -f infrastructure/docker-compose/server-1.yml up -d --no-deps employee-api
```

The final command is illustrative and will not work until the planned service
has actually been implemented and added to Compose. Use the same targeted
pattern for `inventory-api` on Server 1 and `url-shortener-api` on Server 2.

Inside Server 1, attach each application to its own internal data network
and to a narrowly scoped Nginx-facing network. Nginx needs a route to the
three local APIs. On Server 2, give each API a private data network and a
private ingress network. MongoDB belongs only to its own application data
network and has no published host port. Use distinct named volumes and
database users per application. The existing Student and Task services are
the proof of this pattern; extend it only after the new applications are
designed separately.

## DNS, Nginx routing, and certificates

Use one public DNS name, such as `api.company.example`, pointing to the
stable public address of Server 1. Nginx can route by path to preserve the
current Student and Task paths and provide distinct prefixes for new APIs:

| Public path | Upstream | Upstream reachability |
| --- | --- | --- |
| `/students` and `/students/*` | Student API | Server 1 Compose network |
| `/employees` and `/employees/*` | Employee API | Server 1 Compose network |
| `/inventory` and `/inventory/*` | Inventory API | Server 1 Compose network |
| `/tasks` and `/tasks/*` | Task API | Server 2 private VPC address |
| `/r/*` and `/shortener/*` | URL Shortener API | Server 2 private VPC address |

The prefixes must be reserved so routes do not overlap. Define exact paths
for health checks, redirects, and CRUD APIs. Nginx should forward the
appropriate original path or rewrite the prefix consistently with each
application's internal routes. A client-visible API prefix is an interface:
document it and avoid changing it casually.

For private cross-server routing, publish only the Server 2 API listener
ports on Server 2's private interface, for example TCP 3002 for Task API and
TCP 3005 for URL Shortener. These port numbers are proposals, not configured
services. Allow them inbound only from Server 1's security group. Do not
create public DNS records for Server 2 or open its API ports to general
internet traffic. A private DNS name in a Route 53 private hosted zone can
replace hard-coded private addresses if the team accepts the additional
configuration and service cost; otherwise maintain a controlled private-IP
inventory and update Nginx when Server 2 is replaced.

Terminate public TLS at Nginx. Permit public TCP 443 only for intended
clients, and TCP 80 only when needed for HTTP-to-HTTPS redirects or an ACME
HTTP challenge. Obtain a certificate for the public hostname and automate
renewal with an approved ACME client or certificate workflow. Persist
certificate state, monitor renewal, test configuration before reload, and
reload Nginx after a successful renewal. Keep private keys outside source
control and images, readable only by the proxy, and mounted read-only.
Redirect HTTP to HTTPS after certificate issuance and renewal are working.
Internal VPC traffic is not automatically encrypted; use TLS or mTLS between
hosts if policy or data sensitivity requires it.

If the organization already operates AWS Certificate Manager with an
Application Load Balancer, TLS termination there can be evaluated as a later
option. That changes the edge architecture and introduces additional AWS
service cost; it is not assumed in this two-EC2 design.

## Private networking and access controls

Place both instances in the same VPC. Server 1's security group accepts
public HTTPS (and only the chosen HTTP challenge/redirect traffic), plus
administrative access through the approved path. Server 2's security group
accepts application ports only from Server 1's security group. Permit SSH
only from a tightly scoped administrator CIDR if SSH is required; prefer
AWS Systems Manager Session Manager with a least-privilege instance role
when the environment supports it. Do not expose MongoDB TCP 27017, Docker
API TCP 2375/2376, Prometheus, Grafana, or Node Exporter to the public
internet.

| Security group | Inbound access |
| --- | --- |
| Server 1 | TCP 443 from intended clients; TCP 80 only for redirect or ACME; optional TCP 22 from approved admin CIDRs |
| Server 2 | Proposed API TCP 3002 and 3005 from Server 1's security group only; optional TCP 22 from approved admin CIDRs |

Use Session Manager instead of SSH ingress where supported. Add private
monitoring access only from the Prometheus host or approved admin tunnel.
MongoDB has no host-published port on either server.

Use separate EC2 instance profiles with only the permissions each host
needs: for example, reading that host's application parameters and
uploading backups to a restricted S3 prefix. Require IMDSv2, patch the host
OS and Docker engine, restrict Docker administration to trusted operators,
and use non-root application containers with read-only filesystems where
compatible. Do not share one broad administrative key across operators.

Private subnets and security-group references reduce exposure but do not
provide application-layer authentication or encryption. Add authenticated
service calls and transport encryption if the APIs communicate with each
other or policy requires it. Avoid unrestricted egress where practical, but
allow required image-registry, package, backup, DNS, and monitoring traffic.

## Resource and disk planning

The following are conservative starting estimates for a low-to-moderate
traffic proof of concept, not capacity guarantees or a bill estimate. Load
test each API, measure MongoDB working sets and disk growth, then size against
observed peaks while retaining at least 25 percent headroom. Select an
approved EC2 family and size based on the AWS account's region, quota, and
budget.

| Host | Starting compute | Starting memory budget | Starting encrypted storage |
| --- | --- | --- | --- |
| Server 1 | 4 vCPU | 16 GiB RAM | 30 GiB root plus 100 GiB data volume |
| Server 2 | 2 to 4 vCPU | 8 GiB RAM | 30 GiB root plus 100 GiB data volume |

Server 1 needs more RAM because it runs three application/database pairs,
Nginx, Prometheus, Grafana, and host monitoring. Server 2 runs two
application/database pairs and a host exporter. These totals include
operating-system and Docker overhead only approximately; inspect real
container usage before reducing them. Add per-service CPU and memory
reservations and hard limits after measurement, and alert before memory
pressure causes the kernel to kill a database.

An initial memory budget for these host sizes could be:

| Memory use | Server 1 target | Server 2 target |
| --- | ---: | ---: |
| Operating system and Docker | 2 GiB | 1.5 GiB |
| API containers | 1.5 GiB total | 1 GiB total |
| MongoDB containers | 4.5 GiB total | 2.5 GiB total |
| Nginx | 0.5 GiB | Not hosted |
| Prometheus, Grafana, exporters | 1.5 GiB | 0.25 GiB |
| Uncommitted headroom and filesystem cache | About 6 GiB | About 2.75 GiB |

These are planning budgets, not measured requirements or container limits.
The low-traffic assumptions are roughly 512 MiB per Node API and 1 to 1.5
GiB per MongoDB service; database working sets, indexes, and concurrent
requests may require more. Start with conservative per-container memory
limits and monitor `docker stats`, host memory, MongoDB cache pressure, and
OOM events. Server 1's 4 vCPU should retain spare capacity for monitoring and
bursty database activity. Choose 2 or 4 vCPU for Server 2 after a load test;
do not assign all cores through hard CPU limits before measuring.

Use encrypted gp3 EBS volumes. Prefer a separate persistent data volume per
host for MongoDB data, with explicit mount paths and startup checks; keep
image layers, logs, and the OS on the root volume. Size data volumes from
measured database growth, retention, indexes, backups, and free-space
headroom. Rotate Docker logs and monitor disk usage. EBS snapshots help
recover a volume but do not replace logical database backups. Store backups
outside the EC2 failure domain.

## Horizontal scaling and load balancing

An Nginx upstream can load balance requests across multiple replicas of one
stateless API service. Before scaling an API on its host, verify that the
container service-discovery behavior, Nginx upstream DNS refresh, health
checking, connection limits, and database connection pool all support the
replica count. Do not set a fixed host port on every replica. Current API
services should remain stateless between requests; keep persistent state in
the database.

`docker compose --scale service-name=2` can run same-host replicas when the
Compose service and proxy are designed for scaling, but it does not place
replicas across EC2 instances, reschedule after a host failure, or make a
single MongoDB instance highly available. Two hosts with fixed workload
placement still have host-level failure domains. For multi-host scheduling
and elastic capacity, consider moving stateless APIs to ECS or another
orchestrator and putting an AWS load balancer in front. Evaluate its cost,
health-check model, deployment process, service discovery, and database
availability as a separate design.

## Secret management

Store production values such as MongoDB credentials, signing keys, and
third-party API tokens in AWS Systems Manager Parameter Store as
`SecureString` or in AWS Secrets Manager, depending on rotation and audit
requirements. Give each EC2 instance role access only to its own parameters
and backup prefix. Retrieve values at deploy/start time and inject them
through protected runtime files or a supported secret mount. Restrict host
file permissions, avoid logging values, and rotate secrets without rebuilding
images. Never bake secrets into Dockerfiles, build arguments, image layers,
Compose files, or Git.

Keep GitHub Actions credentials separate from application runtime secrets.
Use repository or environment secrets only for deployment access (or an
approved short-lived identity flow); do not place database credentials in
CI. Local Compose `.env` files should be ignored by Git and limited to
development or explicitly protected host configuration. A Compose `env_file`
is not an encrypted secret store.

## Database backups and restoration

Back up each application's MongoDB independently using scheduled logical
`mongodump` archives, encrypted before transfer to a restricted S3 bucket.
Use a unique database user with only the required backup permissions, an
instance role scoped to the relevant S3 prefix, server-side encryption, and
versioning/lifecycle retention appropriate to the business. Keep database
names and backup paths separate so one application can be restored without
overwriting another. Define an explicit recovery point objective and
recovery time objective with the business; backup frequency determines
potential data loss.

Test restoration regularly into a new isolated volume or temporary database:
download and decrypt the selected archive, restore it, validate collections
and indexes, run application health and representative read checks, then
switch the application only after validation. Keep the existing volume and
backup intact until the restored service is accepted. Take a pre-change
backup before schema migrations. EBS snapshots provide an additional
volume-level recovery point, but standalone MongoDB snapshots should be
consistent and coordinated; do not treat a live filesystem copy as a valid
database backup. A standalone MongoDB container does not provide automatic
replication or point-in-time recovery.

## Host failure and recovery

This topology is not highly available: both EC2 hosts are single points of
failure for their assigned applications, and Server 1 is also the only
public ingress and monitoring host. There is no automatic failover in plain
Docker Compose.

| Failure | Immediate effect | Recovery approach |
| --- | --- | --- |
| Server 1 unavailable | Public Nginx ingress and Student, Employee, and Inventory APIs are unavailable. Server 2 APIs may still run but have no public entry path. | Recreate Server 1 from reviewed host/bootstrap configuration, attach or restore its encrypted data volume, deploy known-good versioned images, restore affected databases if needed, validate Nginx and health endpoints, then reassign the stable public address or update DNS. |
| Server 2 unavailable | Task and URL Shortener APIs are unavailable. Server 1 APIs continue; their Nginx routes to Server 2 return upstream errors. | Recreate Server 2, restore its data volume or logical backups, deploy known-good images, restore private connectivity and security-group rules, update Server 1's private target if it changed, then validate both Server 2 APIs through Nginx. |

Keep host provisioning, Compose files, and image references in version
control; keep data backups and credentials outside the instance. Use an
Elastic IP only if approved and budgeted, otherwise plan to update DNS after
instance replacement. Decide the business RPO/RTO before promising recovery
times. A warm standby, load balancer, cross-host database replica, and
automatic failover are not included in this design.

## Adding a third server

When capacity or separation requirements justify another host:

1. Place Server 3 in the same approved VPC and configure a dedicated security
   group, private networking, OS patching, Docker, monitoring, and least
   privilege instance role.
2. Assign one or more complete API/database ownership groups to it. Create a
   separate Compose project and versioned images there; migrate databases
   with a tested backup/restore or replication process, not by copying live
   database files.
3. Keep the new API and MongoDB private. Permit Server 1's ingress security
   group to reach only the Server 3 API ports, and do not expose database
   ports.
4. Add private service discovery or update the controlled private address
   configuration, then add Nginx upstream routes on Server 1. Public DNS can
   remain pointed at Server 1 because it remains the ingress.
5. Add Server 3 to Prometheus scrape targets, backup jobs, alerting, and
   recovery documentation. Validate health checks and restore tests before
   moving production traffic.

This adds capacity but does not remove Server 1 as a single point of failure.
For resilient ingress and automated multi-host scheduling, separately assess
an AWS load balancer plus ECS or another orchestrator, and a database
replication/managed database strategy.
