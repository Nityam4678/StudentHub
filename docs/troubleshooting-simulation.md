# Two-server troubleshooting simulation

This runbook uses the existing DeployDesk Compose stacks and rollout script.
It is a tabletop/staging exercise: **do not introduce any of these faults on
production or on an EC2 instance carrying real users or data.** To reproduce
a fault, use a disposable clone, isolated lab instances, or a staging
deployment with dummy data. Do not run `docker compose down --volumes`,
remove database volumes, or prune images during these exercises.

The examples assume the repository is deployed at `~/studenthub`, with
`server-1.env` and `server-2.env` created from their examples. Replace the
sample private IPs and image tags with values from your approved lab. Run
commands only on the server named in each heading.

## Before each drill

On the relevant server, record the current image and health state. This is
read-only and gives you a baseline for confirming the repair:

**Server 1**

```sh
cd ~/studenthub
sudo docker compose --env-file infrastructure/docker-compose/server-1.env \
  -f infrastructure/docker-compose/server-1.yml ps --all
sudo docker compose --env-file infrastructure/docker-compose/server-1.env \
  -f infrastructure/docker-compose/server-1.yml images student-api
curl -fsS http://127.0.0.1/health
curl -fsS http://127.0.0.1/students
```

**Server 2**

```sh
cd ~/studenthub
sudo docker compose --env-file infrastructure/docker-compose/server-2.env \
  -f infrastructure/docker-compose/server-2.yml ps --all
sudo docker compose --env-file infrastructure/docker-compose/server-2.env \
  -f infrastructure/docker-compose/server-2.yml images task-api
curl -fsS http://<SERVER_2_PRIVATE_IP>:3002/health
curl -fsS http://<SERVER_2_PRIVATE_IP>:3002/tasks
```

## Scenario 1: Student API entry port is mapped incorrectly

### Symptoms

The Student API container can be healthy, but requests through the intended
Server 1 entry point fail or refuse connections. Nginx may still be healthy
inside its container. The Task API route can remain available.

### Reproduce in an isolated staging copy only

On staging Server 1, set `STUDENT_API_PORT=8080` in
`infrastructure/docker-compose/server-1.env`, then apply only the Nginx
service:

```sh
sudo docker compose --env-file infrastructure/docker-compose/server-1.env \
  -f infrastructure/docker-compose/server-1.yml up -d --no-deps nginx
```

The published endpoint moves to host port 8080 while clients and the security
group still expect port 80. Confirm the failure on staging with
`curl -v --max-time 5 http://127.0.0.1/health`, then continue with the
diagnostics below. Restore port 80 in the repair section.

### Diagnose on Server 1

```sh
cd ~/studenthub
sudo docker compose --env-file infrastructure/docker-compose/server-1.env \
  -f infrastructure/docker-compose/server-1.yml ps --all
sudo docker compose --env-file infrastructure/docker-compose/server-1.env \
  -f infrastructure/docker-compose/server-1.yml port nginx 80
sudo docker compose --env-file infrastructure/docker-compose/server-1.env \
  -f infrastructure/docker-compose/server-1.yml logs --tail=100 nginx student-api
grep -E '^(STUDENT_API_BIND_ADDRESS|STUDENT_API_PORT)=' \
  infrastructure/docker-compose/server-1.env
curl -v --max-time 5 http://127.0.0.1/health
```

Compare the published port with the security-group rule and the URL clients
use. In this deployment, the Student API is intentionally **not** published
on the EC2 host: it listens on container port 3000 and is reachable by Nginx
on the private Compose network. Nginx is the public entry point and normally
publishes host port 80 to container port 80.

### Root cause and repair

A common training fault is a wrong `STUDENT_API_PORT`, such as `8080`, while
the security group and clients still expect port 80. Correct the setting on
Server 1:

```sh
cd ~/studenthub
vi infrastructure/docker-compose/server-1.env
```

Set `STUDENT_API_PORT=80` and `STUDENT_API_BIND_ADDRESS=0.0.0.0` (or the
intended public interface). Apply only the Nginx port change:

```sh
sudo docker compose --env-file infrastructure/docker-compose/server-1.env \
  -f infrastructure/docker-compose/server-1.yml config --quiet
sudo docker compose --env-file infrastructure/docker-compose/server-1.env \
  -f infrastructure/docker-compose/server-1.yml up -d --no-deps nginx
```

### Verify

```sh
sudo docker compose --env-file infrastructure/docker-compose/server-1.env \
  -f infrastructure/docker-compose/server-1.yml port nginx 80
sudo docker compose --env-file infrastructure/docker-compose/server-1.env \
  -f infrastructure/docker-compose/server-1.yml ps nginx student-api
curl -fsS http://127.0.0.1/health
curl -fsS http://127.0.0.1/students
curl -fsS http://127.0.0.1/tasks/health
```

The Student health response should be successful and both application routes
should respond. The Task health request confirms the fix did not disturb the
other service.

### Prevent recurrence

Keep the API container's internal port at 3000, and change the Nginx host
port only when the security group, DNS/client URL, and deployment notes are
updated together. Run `docker compose config --quiet` before applying
configuration changes. Do not publish the Student API container directly to
the internet as a workaround.

## Scenario 2: Task API cannot connect to MongoDB

### Symptoms

On Server 2, the `task-api` container exits or restarts and the health
endpoint is unavailable. Task API logs report MongoDB connection errors such
as server selection timeout or connection refused. MongoDB may be healthy.
The API connects to MongoDB before it starts listening, so a bad startup URI
usually means the health check cannot get an HTTP response.

### Reproduce in an isolated staging copy only

In the staging copy of `infrastructure/docker-compose/server-2.yml`, change
the Task API `MONGODB_URI` to
`mongodb://missing-mongodb:27017/studenthub_tasks`, then recreate only
`task-api`:

```sh
sudo docker compose --env-file infrastructure/docker-compose/server-2.env \
  -f infrastructure/docker-compose/server-2.yml up -d --no-deps --force-recreate task-api
```

Observe the task container exit/restart and the connection error in its
logs. Do not change or remove the MongoDB container or its volume. Restore
the correct URI in the repair section.

### Diagnose on Server 2

```sh
cd ~/studenthub
sudo docker compose --env-file infrastructure/docker-compose/server-2.env \
  -f infrastructure/docker-compose/server-2.yml ps --all
sudo docker compose --env-file infrastructure/docker-compose/server-2.env \
  -f infrastructure/docker-compose/server-2.yml logs --tail=150 task-api task-mongodb
sudo docker inspect --format \
  '{{.Name}} image={{.Config.Image}} state={{.State.Status}} health={{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' \
  $(sudo docker compose --env-file infrastructure/docker-compose/server-2.env \
    -f infrastructure/docker-compose/server-2.yml ps -aq task-api task-mongodb)
sudo docker network inspect studenthub-server-2_task-data
```

Check the `MONGODB_URI` in `server-2.yml`. The API and database must share
the Compose `task-data` network, and the URI must use the Compose service DNS
name and MongoDB's container port:
`mongodb://task-mongodb:27017/studenthub_tasks`.
`localhost` would point back to the Task API container, not MongoDB.

### Root cause and repair

For the drill, the simulated fault is an incorrect MongoDB hostname or port
in the Task API's Compose `MONGODB_URI`. Correct the URI in
`infrastructure/docker-compose/server-2.yml` to the value above. Do not
change the MongoDB volume or database contents. Then recreate only the Task
API container so it receives the corrected setting:

```sh
sudo docker compose --env-file infrastructure/docker-compose/server-2.env \
  -f infrastructure/docker-compose/server-2.yml config --quiet
sudo docker compose --env-file infrastructure/docker-compose/server-2.env \
  -f infrastructure/docker-compose/server-2.yml up -d --no-deps --force-recreate task-api
```

### Verify

```sh
sudo docker compose --env-file infrastructure/docker-compose/server-2.env \
  -f infrastructure/docker-compose/server-2.yml ps task-mongodb task-api
curl -fsS http://<SERVER_2_PRIVATE_IP>:3002/health
curl -fsS http://<SERVER_2_PRIVATE_IP>:3002/tasks
```

Confirm MongoDB and Task API both report healthy and the health endpoint
reports database readiness.

### Prevent recurrence

Keep the database service name, network membership, database URI, and
container port consistent in the Compose file. Validate the rendered Compose
configuration before recreating the API. MongoDB must remain unpublished to
the EC2 host and public network.

## Scenario 3: Nginx on Server 1 cannot reach Task API on Server 2

### Symptoms

Student routes on Server 1 work, but `/tasks` or `/tasks/health` returns an
Nginx 502/504. The Task API may still respond locally on Server 2.

### Reproduce in an isolated staging copy only

On staging Server 1, set `TASK_API_PRIVATE_IP=192.0.2.10` in
`infrastructure/docker-compose/server-1.env` and recreate only Nginx:

```sh
sudo docker compose --env-file infrastructure/docker-compose/server-1.env \
  -f infrastructure/docker-compose/server-1.yml up -d --no-deps --force-recreate nginx
```

This documentation-only test address should not resolve to the actual Task
host. Request `http://127.0.0.1/tasks/health` on staging to observe the
upstream failure, then restore Server 2's actual private IP in the repair
section. Never use a fabricated destination in production.

### Diagnose

On **Server 1**, check Nginx logs, its configured target, and private-network
reachability:

```sh
cd ~/studenthub
sudo docker compose --env-file infrastructure/docker-compose/server-1.env \
  -f infrastructure/docker-compose/server-1.yml logs --tail=150 nginx
grep -E '^TASK_API_PRIVATE_IP=' infrastructure/docker-compose/server-1.env
sudo docker compose --env-file infrastructure/docker-compose/server-1.env \
  -f infrastructure/docker-compose/server-1.yml exec nginx \
  sh -c 'grep task-api /etc/hosts; wget -S -O- -T 5 http://task-api:3002/health'
curl -v --max-time 5 http://<SERVER_2_PRIVATE_IP>:3002/health
```

On **Server 2**, confirm the private bind address, service health, and
listener:

```sh
cd ~/studenthub
grep -E '^(TASK_API_BIND_ADDRESS|TASK_API_PORT)=' \
  infrastructure/docker-compose/server-2.env
sudo docker compose --env-file infrastructure/docker-compose/server-2.env \
  -f infrastructure/docker-compose/server-2.yml ps task-api
curl -v --max-time 5 http://<SERVER_2_PRIVATE_IP>:3002/health
```

In the EC2 console, verify Server 2's inbound TCP 3002 rule uses Server 1's
security group as its source. Do not add a public CIDR rule.

### Root cause and repair

A common fault is a stale or mistyped `TASK_API_PRIVATE_IP` in Server 1's
environment file (which Nginx uses through Compose `extra_hosts`). Correct
it to Server 2's current private IPv4:

```sh
cd ~/studenthub
vi infrastructure/docker-compose/server-1.env
```

Then recreate only Nginx so Compose refreshes its host entry:

```sh
sudo docker compose --env-file infrastructure/docker-compose/server-1.env \
  -f infrastructure/docker-compose/server-1.yml config --quiet
sudo docker compose --env-file infrastructure/docker-compose/server-1.env \
  -f infrastructure/docker-compose/server-1.yml up -d --no-deps --force-recreate nginx
```

If direct private-IP access fails but Server 2's local health check passes,
correct the Server 2 security-group inbound TCP 3002 source to Server 1's
security group. Do not expose MongoDB, TCP 3002, or monitoring ports publicly.

### Verify

On **Server 1**:

```sh
sudo docker compose --env-file infrastructure/docker-compose/server-1.env \
  -f infrastructure/docker-compose/server-1.yml exec nginx \
  sh -c 'wget -q -O- -T 5 http://task-api:3002/health'
curl -fsS http://127.0.0.1/tasks/health
curl -fsS http://127.0.0.1/tasks
curl -fsS http://127.0.0.1/health
```

Confirm Task and Student routes both work through Nginx.

### Prevent recurrence

Record private addresses separately from public SSH addresses. If Server 2 is
replaced and its private IP changes, update Server 1's ignored environment
file and recreate Nginx. Keep the security-group rule scoped to Server 1's
security group and retain private-only Task API binding.

## Scenario 4: GitHub Actions cannot SSH to an EC2 host

### Symptoms

The image build/test jobs pass, but a deploy job fails during SSH or SCP with
messages such as `Permission denied (publickey)`,
`Host key verification failed`, `Connection timed out`, or
`Could not resolve hostname`.

### Diagnose

First identify the failing workflow step and exact error in the Actions job
log. Do not enable shell tracing around secrets and never print a private key,
token, or environment file. On a trusted workstation with the same intended
host, username, and dedicated key, run:

```sh
ssh -vvv -i "$HOME/.ssh/studenthub-lab-key.pem" \
  -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=yes \
  ec2-user@<SERVER_PUBLIC_IP> 'sudo docker version'
ssh-keygen -F <SERVER_PUBLIC_IP> -f "$HOME/.ssh/known_hosts"
```

Check the Actions secrets' names and values without echoing their contents:

- `EC2_SERVER_1_HOST` and `EC2_SERVER_2_HOST` must resolve to the respective
  reachable SSH endpoints.
- `EC2_SSH_USER` must match the AMI login user (normally `ec2-user` on Amazon
  Linux 2023).
- `EC2_SSH_PRIVATE_KEY` must contain the matching private key, with intact
  line breaks.
- `EC2_SSH_KNOWN_HOSTS` must contain verified host-key lines for the exact
  host strings used by both host secrets.

The workflow writes these secrets to files with restrictive permissions,
then uses `BatchMode=yes` and `StrictHostKeyChecking=yes`. It does not read a
developer's local SSH config, and host-key checking must not be disabled.

### Root cause and repair

For the simulation, use a separate test repository and a staging host. For
example, omit the staging host's verified entry from that test repository's
`EC2_SSH_KNOWN_HOSTS` secret, then observe strict host-key checking fail the
deploy step. Do not overwrite the active repository's deployment secrets.
Restore the correct setting in the test repository's
**Settings → Secrets and variables → Actions**.
Verify host fingerprints against a trusted source (for example, console
access to the instance or an approved administrator channel) before updating
`EC2_SSH_KNOWN_HOSTS`. Do not trust an unverified `ssh-keyscan` result as
identity verification.

Also confirm the instance security group permits SSH from the GitHub-hosted
runner's approved network path. If the deployment design requires a
restricted source IP, use an approved self-hosted runner or other approved
network path; do not broaden SSH access to `0.0.0.0/0` just to make the job
pass.

### Verify

Retry the staging SSH test with strict checking and batch mode, then rerun the
test repository's deployment workflow for only the affected application.
Verify the deployment job passes its application health check. For a manual
test, avoid printing credentials and use the exact host and user values
configured in the workflow.

### Prevent recurrence

Keep the SSH key dedicated to this assignment, verify and rotate it through
the approved process, keep the host-key secret current, and review the SSH
source CIDR. Keep the workflow's strict host-key checking enabled. Never
commit keys, tokens, or `.env` files.

## Independent application rollback

The workflow publishes immutable, versioned GHCR images tagged
`sha-<full-commit-sha>`. `scripts/deploy-ghcr-image.sh` stores each app's
current and previous image references separately under
`~/studenthub/.deploy-state/` on its own EC2 host. It pulls a candidate before
replacing a container, verifies the Docker health check and HTTP health
endpoint, and does not prune images or touch database volumes. Rollback
updates only the selected app's Compose service; rolling back Student API
restarts Nginx to refresh its upstream, while rolling back Task API does not
modify Server 1.

Use the following commands on a trusted SSH session to the relevant host.
They prompt for the read-only GHCR token without saving it in shell history.

**Roll back Student API only — run on Server 1:**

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

**Roll back Task API only — run on Server 2:**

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

The rollback command swaps the current and previous references after health
verification, so the same command can restore the version that was current
before rollback. If no previous image is recorded, stop and investigate
rather than guessing a tag. Do not delete the previous GHCR package/tag or
run image-pruning commands while it may be needed. After rollback, verify the
other API remains healthy from its own server or through Server 1's Nginx.

## Exercise completion checklist

- Record the symptom, diagnostic evidence, root cause, and exact repair.
- Confirm the repaired service's Docker health and HTTP health endpoint.
- Confirm the other API still responds.
- Confirm both MongoDB volumes and data were left untouched.
- Revert any staging-only fault and remove temporary test instances only
  through the approved lab cleanup process.
