# Two-server monitoring

Prometheus and Grafana run in the Server 1 Compose project. Node Exporter runs
as a private host-network container on each EC2 instance. Prometheus scrapes
the two Node Exporters by private IPv4 address, the Student API over its
Compose-only network, the Task API over Server 2's private address, and
Grafana's private metrics endpoint.

The Compose stack pins Prometheus `v3.17.0`, Grafana `13.4.1-ubuntu`, and Node
Exporter `v1.13.1`. Prometheus retains seven days of samples. Both API `/metrics`
routes are intended for private Prometheus scraping only; Server 1's public
Nginx routes do not forward them.

## 1. Restrict the monitoring network

In the EC2 console, add these inbound rules to the existing security groups.
Both instances must remain in the same VPC:

| Security group | Protocol/port | Source |
| --- | --- | --- |
| `studenthub-server-1-sg` | TCP 9100 | `studenthub-server-1-sg` |
| `studenthub-server-2-sg` | TCP 9100 | `studenthub-server-1-sg` |

The first rule lets Prometheus scrape Server 1's host exporter; the second
allows Server 1 to scrape Server 2. Keep the existing TCP 3002 rule restricted
to Server 1's security group. Do **not** add public rules for 9100, 9090,
3000, or 3001. Server 1 Compose publishes Grafana on `127.0.0.1:3001` only;
Prometheus has no host-published port.

## 2. Copy the monitoring files from Windows

Run from the repository root in Windows PowerShell. Use the same key and
public addresses as the [EC2 runbook](./aws-ec2-deployment.md):

```powershell
$Key = "$HOME\.ssh\studenthub-lab-key.pem"
$Server1 = "<SERVER_1_PUBLIC_IP>"
$Server2 = "<SERVER_2_PUBLIC_IP>"

ssh -i $Key "ec2-user@$Server1" "mkdir -p studenthub/infrastructure/docker-compose studenthub/infrastructure/monitoring studenthub/scripts"
scp -i $Key .\infrastructure\docker-compose\server-1.yml "ec2-user@${Server1}:studenthub/infrastructure/docker-compose/"
scp -i $Key .\infrastructure\monitoring\prometheus.yml "ec2-user@${Server1}:studenthub/infrastructure/monitoring/"
scp -r -i $Key .\infrastructure\monitoring\grafana "ec2-user@${Server1}:studenthub/infrastructure/monitoring/"
scp -i $Key .\scripts\export-container-health.sh "ec2-user@${Server1}:studenthub/scripts/"
scp -i $Key .\infrastructure\monitoring\systemd\studenthub-container-health.service .\infrastructure\monitoring\systemd\studenthub-container-health.timer "ec2-user@${Server1}:studenthub/infrastructure/monitoring/"

ssh -i $Key "ec2-user@$Server2" "mkdir -p studenthub/infrastructure/docker-compose studenthub/scripts studenthub/infrastructure/monitoring"
scp -i $Key .\infrastructure\docker-compose\server-2.yml "ec2-user@${Server2}:studenthub/infrastructure/docker-compose/"
scp -i $Key .\scripts\export-container-health.sh "ec2-user@${Server2}:studenthub/scripts/"
scp -i $Key .\infrastructure\monitoring\systemd\studenthub-container-health.service .\infrastructure\monitoring\systemd\studenthub-container-health.timer "ec2-user@${Server2}:studenthub/infrastructure/monitoring/"
```

These commands replace the Compose YAML files but do not overwrite either
host's `.env` file or persistent data.

## 3. Set private IPs and the Grafana password

On **Server 1**, set `SERVER_1_PRIVATE_IP` to its actual private IPv4 and
confirm `TASK_API_PRIVATE_IP` is Server 2's private IPv4 in
`infrastructure/docker-compose/server-1.env`. Generate a unique local admin
password and replace the sample value in the ignored environment file:

```sh
cd ~/studenthub
GRAFANA_ADMIN_PASSWORD="$(openssl rand -hex 24)"
if grep -q '^GRAFANA_ADMIN_PASSWORD=' infrastructure/docker-compose/server-1.env; then
  sed -i "s/^GRAFANA_ADMIN_PASSWORD=.*/GRAFANA_ADMIN_PASSWORD=$GRAFANA_ADMIN_PASSWORD/" infrastructure/docker-compose/server-1.env
else
  printf 'GRAFANA_ADMIN_PASSWORD=%s\n' "$GRAFANA_ADMIN_PASSWORD" >> infrastructure/docker-compose/server-1.env
fi
printf 'Save this Grafana password in a password manager: %s\n' "$GRAFANA_ADMIN_PASSWORD"
unset GRAFANA_ADMIN_PASSWORD
vi infrastructure/docker-compose/server-1.env
```

Save the generated password securely before closing the terminal. Do not put
it in Git, a dashboard, or the load-test report. Grafana stores its initial
admin credentials in its persistent volume; changing this environment value
later does not reset an existing Grafana account.

Set `TASK_API_BIND_ADDRESS` to Server 2's private IPv4 in
`infrastructure/docker-compose/server-2.env`. The Task API's existing
`TASK_API_PORT=3002` remains bound only to that private interface.

On **Server 1**, replace the three literal target placeholders in
`infrastructure/monitoring/prometheus.yml` with the actual private addresses:

```sh
cd ~/studenthub
SERVER_1_PRIVATE_IP="<SERVER_1_PRIVATE_IP>"
SERVER_2_PRIVATE_IP="<SERVER_2_PRIVATE_IP>"
sed -i \
  -e "s/SERVER_1_PRIVATE_IP/${SERVER_1_PRIVATE_IP}/g" \
  -e "s/SERVER_2_PRIVATE_IP/${SERVER_2_PRIVATE_IP}/g" \
  infrastructure/monitoring/prometheus.yml
```

The Node Exporter jobs use both private IPs on TCP 9100. The Task API scrape
uses Server 2's private IP on TCP 3002. The Student API scrape uses the
`student-api:3000` service name on the private Compose network, so it has no
host port.

## 4. Install the container-health textfile collector on both hosts

The script reads Compose labels and Docker health status locally, then writes
atomic Prometheus textfile metrics. A root-owned systemd timer runs it every
15 seconds. It does not expose the Docker socket or Docker API over the
network.

On **Server 1**, run:

```sh
cd ~/studenthub
sudo install -d -o root -g root -m 0755 /var/lib/node_exporter/textfile_collector
sudo install -m 0755 scripts/export-container-health.sh /usr/local/sbin/studenthub-container-health
printf '%s\n' 'COMPOSE_PROJECT_NAME=studenthub-server-1' | sudo tee /etc/default/studenthub-container-health
sudo install -m 0644 infrastructure/monitoring/studenthub-container-health.service /etc/systemd/system/
sudo install -m 0644 infrastructure/monitoring/studenthub-container-health.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now studenthub-container-health.timer
sudo systemctl start studenthub-container-health.service
```

On **Server 2**, run the same commands, replacing the project setting with:

```sh
printf '%s\n' 'COMPOSE_PROJECT_NAME=studenthub-server-2' | sudo tee /etc/default/studenthub-container-health
```

Install the same service and timer files from
`infrastructure/monitoring/` on Server 2 as in the Server 1 commands. The
`studenthub_container_running` metric reports every Compose container;
`studenthub_container_health` is emitted for containers that define a Docker
health check. The APIs, MongoDB containers, and Server 1 Nginx already have
health checks.

## 5. Start Node Exporter and central services

The Compose Node Exporter service runs with host PID/network visibility, a
read-only host filesystem view, no added capabilities, and a listener bound
only to the instance's private IPv4 on TCP 9100.

On **Server 2**, after configuring its Compose environment:

```sh
cd ~/studenthub
sudo docker compose --env-file infrastructure/docker-compose/server-2.env -f infrastructure/docker-compose/server-2.yml config --quiet
sudo docker compose --env-file infrastructure/docker-compose/server-2.env -f infrastructure/docker-compose/server-2.yml pull node-exporter
sudo docker compose --env-file infrastructure/docker-compose/server-2.env -f infrastructure/docker-compose/server-2.yml up -d node-exporter
```

On **Server 1**, after the Prometheus IP replacements and `GRAFANA_ADMIN_PASSWORD`
are set:

```sh
cd ~/studenthub
sudo docker compose --env-file infrastructure/docker-compose/server-1.env -f infrastructure/docker-compose/server-1.yml config --quiet
sudo docker compose --env-file infrastructure/docker-compose/server-1.env -f infrastructure/docker-compose/server-1.yml pull node-exporter prometheus grafana
sudo docker compose --env-file infrastructure/docker-compose/server-1.env -f infrastructure/docker-compose/server-1.yml up -d node-exporter prometheus grafana
```

Verify on each host that Node Exporter responds only at its private address:

```sh
curl -fsS http://<THIS_SERVER_PRIVATE_IP>:9100/metrics | grep -E '^node_cpu_seconds_total|^node_memory_MemAvailable_bytes|^studenthub_container_health'
```

After up to two scrape intervals, open Grafana's provisioned **StudentHub API
overview** and **StudentHub server and container health** dashboards. In the
server dashboard, `up = 1` means Prometheus can scrape the target; a
`studenthub_container_health` value of `1` means that container's Docker
health check is passing.

## 6. Open Grafana without publishing it

From Windows PowerShell, create an SSH tunnel to Server 1 and keep that
terminal open:

```powershell
ssh -i "$HOME\.ssh\studenthub-lab-key.pem" -N -L 3001:127.0.0.1:3001 "ec2-user@<SERVER_1_PUBLIC_IP>"
```

Open `http://127.0.0.1:3001` locally and sign in as `admin` with the generated
password. Prometheus itself is reachable by Grafana over the Compose-only
network. Neither Grafana nor Prometheus is directly reachable from the public
internet.

## 7. Check health and inspect Docker logs

Run on the relevant EC2 host:

```sh
# List container state and health.
sudo docker compose --env-file infrastructure/docker-compose/server-1.env -f infrastructure/docker-compose/server-1.yml ps --all

# Follow the central monitoring services and the Student stack on Server 1.
sudo docker compose --env-file infrastructure/docker-compose/server-1.env -f infrastructure/docker-compose/server-1.yml logs --follow --tail=100 prometheus grafana node-exporter student-api student-mongodb nginx

# Follow the Task stack and exporter on Server 2.
sudo docker compose --env-file infrastructure/docker-compose/server-2.env -f infrastructure/docker-compose/server-2.yml logs --follow --tail=100 task-api task-mongodb node-exporter
```

To use the lower-level Docker log command for one container:

```sh
CONTAINER_ID="$(sudo docker compose --env-file infrastructure/docker-compose/server-2.env -f infrastructure/docker-compose/server-2.yml ps --quiet task-api)"
sudo docker logs --since 10m --tail 100 "$CONTAINER_ID"
```

`docker logs` reads container stdout/stderr. Do not paste environment values
or credentials from container inspection into a report.

Useful PromQL expressions in Grafana Explore:

```promql
100 * (1 - avg by (server) (rate(node_cpu_seconds_total{mode="idle"}[5m])))
100 * (1 - node_memory_MemAvailable_bytes / node_memory_MemTotal_bytes)
100 * (1 - node_filesystem_avail_bytes{mountpoint="/"} / node_filesystem_size_bytes{mountpoint="/"})
sum by (server) (rate(node_network_receive_bytes_total{device!~"lo|docker.*|veth.*|br-.*"}[5m]))
sum by (server) (rate(http_requests_total{job=~"student-api|task-api"}[5m]))
histogram_quantile(0.95, sum by (le, server) (rate(http_request_duration_seconds_bucket{job=~"student-api|task-api"}[5m])))
```

The API error-rate panel uses HTTP 5xx responses as errors. HTTP 4xx responses
remain visible through the `status_code` label and should be interpreted
separately.

## 8. Run bounded k6 checks separately

Use an approved workstation or load-generator host, not both APIs at once.
Install k6 `2.4.0` or newer and run from the repository root. The scripts use
only collection `GET` requests, two virtual users, a 30-second duration, and
one second of pacing after each request. They never create or modify records.
Use only a sandbox endpoint where this small test is authorized.

From Windows PowerShell, set the Server 1 public base URL. Nginx routes each
request to its respective private application:

```powershell
$BaseUrl = "http://<SERVER_1_PUBLIC_IP>"
New-Item -ItemType Directory -Force .\k6-results | Out-Null
k6 run --env "BASE_URL=$BaseUrl" .\scripts\k6\student-api.js
k6 run --env "BASE_URL=$BaseUrl" .\scripts\k6\task-api.js
```

For an approved HTTPS domain, use its `https://` URL instead. Run the tests
sequentially and allow the servers to return to idle between runs. Each k6
summary includes total requests (`http_reqs`), request rate, median and p95
latency (`http_req_duration`), failed-request rate (`http_req_failed`), and
check pass rate. The scripts fail their threshold if checks fall below 99%,
failures reach 1%, or p95 exceeds one second.

Record the two summaries and server resource snapshots in
[the monitoring report template](./monitoring-report-template.md). Compare
throughput and latency only when both runs used the same request duration,
virtual users, client network, and similar server load.

## Health and access summary

| Component | Check | Network exposure |
| --- | --- | --- |
| Student API | Docker `/health`; Prometheus `/metrics` scrape | API container network only; public health via Nginx |
| Task API | Docker `/health`; Prometheus `/metrics` scrape | Server 2 private TCP 3002 from Server 1 only |
| MongoDB containers | Docker `mongosh` ping health check | Internal Docker network only |
| Nginx | Docker `/health` proxy check | Public port 80 only, per the existing runbook |
| Node Exporter | Prometheus `up` and `/metrics` | Private TCP 9100 from Server 1 security group only |
| Prometheus | Self-scrape and container logs | Compose network only; no published port |
| Grafana | Prometheus scrape and container logs | Host loopback TCP 3001; access using SSH tunnel |
