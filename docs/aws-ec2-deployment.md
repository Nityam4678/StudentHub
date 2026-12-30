# Manual two-EC2 deployment

This runbook deploys the two Compose stacks to separate EC2 instances. It does
not create AWS resources or configure an AWS account. Complete the console
steps in your approved sandbox and check its allowed regions, instance limits,
and budget before launching anything.

## 1. Plan the network and costs

Use one AWS Region and one VPC for both instances. Use public subnets with an
Internet Gateway route so both hosts can receive SSH and install/pull Docker
packages without a NAT Gateway. Place them in the same Availability Zone for
this low-traffic lab to avoid cross-AZ traffic charges. The Task API is not
open to the public; Server 1 reaches it using Server 2's private IPv4 address.

If the approved VPC does not exist, create a VPC and a public subnet in the
VPC console, attach an Internet Gateway, and add a route for `0.0.0.0/0` to
that gateway. Do not create a NAT Gateway or load balancer for this exercise.
Use the same VPC and subnet for both instances. When creating the instances,
enable auto-assigned public IPv4 so you can SSH and install packages; security
groups below limit what can be reached from the internet.

AWS charges depend on the account, Region, instance runtime, EBS size, and
public IPv4 addresses. A public IPv4 address is billable; do not allocate an
Elastic IP for this temporary lab unless the sandbox explicitly permits it.
Check the current Free Tier/credits and estimate both instances and disks
before launch; “Free tier eligible” does not guarantee a zero bill for your
account.

## 2. Create two security groups

In **EC2 → Network & Security → Security Groups**, create both groups in the
same VPC before launching the instances. Replace `<YOUR_PUBLIC_IP>` with the
public IPv4 address of your current computer and `/32` (or use the console's
**My IP** option).

| Group | Inbound rule | Source |
| --- | --- | --- |
| `studenthub-server-1-sg` | TCP 22 (SSH) | `<YOUR_PUBLIC_IP>/32` |
| `studenthub-server-1-sg` | TCP 80 (HTTP) | `0.0.0.0/0` for a public demo, or a narrower approved client CIDR |
| `studenthub-server-1-sg` | TCP 9100 (Node Exporter) | `studenthub-server-1-sg` security-group ID |
| `studenthub-server-2-sg` | TCP 22 (SSH) | `<YOUR_PUBLIC_IP>/32` |
| `studenthub-server-2-sg` | TCP 3002 (Task API) | `studenthub-server-1-sg` security-group ID |
| `studenthub-server-2-sg` | TCP 9100 (Node Exporter) | `studenthub-server-1-sg` security-group ID |

Keep the default outbound rule while installing packages and pulling images.
If you later restrict egress, allow Server 1 to reach Server 2 on TCP 3002.
Do **not** add inbound rules for TCP 27017, 3000, or public TCP 3002. The
Server 2 rule uses the Server 1 security group as its source; both groups must
be in the same VPC. TCP 9100 is for Prometheus on Server 1 only and must not
be opened to the public internet. No MongoDB port is published by Compose.

Only add TCP 443 to Server 1 when an approved hostname and HTTPS setup are
ready. Never use `0.0.0.0/0` as the SSH source.

## 3. Create an SSH key pair and launch the instances

1. In the EC2 console, select the approved Region and open **Key Pairs →
   Create key pair**. Create a dedicated Linux key pair such as
   `studenthub-lab-key` and download the `.pem` once. Keep it outside the
   project (for example, `%USERPROFILE%\.ssh\studenthub-lab-key.pem`). Do not
   upload it to either EC2 instance, commit it, or send it in chat.
2. Choose **Launch instance** twice. For each, use **Quick Start → Amazon
   Linux 2023**, **64-bit x86**, and the key pair above.
3. Use a sandbox-approved instance type. A small burstable x86 instance with
   about 2 GiB RAM (for example, `t3.small` where approved) is a practical
   starting point for Node.js plus MongoDB. A 1 GiB micro instance may run
   short demos but has little memory headroom. The account's allowed/free
   instance types take precedence.
4. Choose an encrypted `gp3` root EBS volume; 20 GiB per instance is a
   practical lab starting point for OS packages, Docker images, and MongoDB
   data if the sandbox allows it. Compose named volumes are stored on this
   disk. They survive container replacement, but not deletion of the EBS
   volume. Retaining a volume after instance termination can incur storage
   charges.
5. In **Network settings**, select the same VPC and public subnet for both
   instances, enable auto-assign public IPv4, and attach the matching security
   group (`studenthub-server-1-sg` to Instance 1 and
   `studenthub-server-2-sg` to Instance 2). Do not assign a public service
   port to MongoDB.
6. Name the instances `studenthub-server-1` and `studenthub-server-2`, launch
   them, and wait for both status checks to pass.
7. Record both **Public IPv4** addresses for SSH and the **Private IPv4**
   address of Server 2 for the Compose settings below. The private addresses
   are in **Instance → Networking**. If an instance is replaced, update the
   files with its new private IP.

Use the key from Windows PowerShell:

```powershell
ssh -i "$HOME\.ssh\studenthub-lab-key.pem" ec2-user@<SERVER_1_PUBLIC_IP>
ssh -i "$HOME\.ssh\studenthub-lab-key.pem" ec2-user@<SERVER_2_PUBLIC_IP>
```

The login name for Amazon Linux is `ec2-user`. Keep the private key readable
only by your account. If your public IP changes, update the SSH rules to the
new `/32`; do not open SSH to the world.

## 4. Install Docker and Compose on both EC2 instances

Run this block on **Server 1**, then run the same block on **Server 2**. It
uses the Amazon Linux Docker package and installs the official Docker Compose
CLI plugin system-wide. Commands use `sudo docker` so there is no need to add
the SSH user to the root-equivalent `docker` group.

```sh
sudo dnf update -y
sudo dnf install -y docker curl
sudo systemctl enable --now docker
sudo systemctl --no-pager --full status docker

sudo install -d -m 0755 /usr/local/lib/docker/cli-plugins
sudo curl -fL \
  https://github.com/docker/compose/releases/download/v5.6.0/docker-compose-linux-x86_64 \
  -o /usr/local/lib/docker/cli-plugins/docker-compose
sudo chmod 0755 /usr/local/lib/docker/cli-plugins/docker-compose

sudo docker version
sudo docker compose version
```

If you choose a non-x86 instance, use the matching Compose release binary for
that CPU architecture instead of `x86_64`. Verify the Compose version and
binary source against the official Docker release documentation.

## 5. Copy only the needed project files from Windows

Run these commands in **Windows PowerShell at the StudentHub repository
root**, not inside an EC2 shell. They copy source and deployment files only;
they do not copy `node_modules`, `.env`, or SSH keys.

```powershell
$Key = "$HOME\.ssh\studenthub-lab-key.pem"
$Server1 = "<SERVER_1_PUBLIC_IP>"
$Server2 = "<SERVER_2_PUBLIC_IP>"

ssh -i $Key "ec2-user@$Server1" "mkdir -p studenthub/apps/student-api studenthub/infrastructure/nginx studenthub/infrastructure/docker-compose"
scp -i $Key .\apps\student-api\package.json .\apps\student-api\package-lock.json .\apps\student-api\Dockerfile .\apps\student-api\.dockerignore .\apps\student-api\.env.example "ec2-user@${Server1}:studenthub/apps/student-api/"
scp -i $Key -r .\apps\student-api\src "ec2-user@${Server1}:studenthub/apps/student-api/"
scp -i $Key .\infrastructure\nginx\nginx.conf "ec2-user@${Server1}:studenthub/infrastructure/nginx/"
scp -i $Key .\infrastructure\docker-compose\server-1.yml .\infrastructure\docker-compose\server-1.env.example "ec2-user@${Server1}:studenthub/infrastructure/docker-compose/"

ssh -i $Key "ec2-user@$Server2" "mkdir -p studenthub/apps/task-api studenthub/infrastructure/docker-compose"
scp -i $Key .\apps\task-api\package.json .\apps\task-api\package-lock.json .\apps\task-api\Dockerfile .\apps\task-api\.dockerignore .\apps\task-api\.env.example "ec2-user@${Server2}:studenthub/apps/task-api/"
scp -i $Key -r .\apps\task-api\src "ec2-user@${Server2}:studenthub/apps/task-api/"
scp -i $Key .\infrastructure\docker-compose\server-2.yml .\infrastructure\docker-compose\server-2.env.example "ec2-user@${Server2}:studenthub/infrastructure/docker-compose/"
```

## 6. Deploy Server 2 first

Run on **EC2 Instance 2**. Replace the sample IP with Server 2's actual
private IPv4 address from the EC2 console.

```sh
cd ~/studenthub
cp apps/task-api/.env.example apps/task-api/.env
cp infrastructure/docker-compose/server-2.env.example infrastructure/docker-compose/server-2.env
vi infrastructure/docker-compose/server-2.env
```

Set `TASK_API_BIND_ADDRESS` in `server-2.env` to Server 2's **private IPv4**
(not its public IPv4). Keep `TASK_API_PORT=3002`. Then validate, build, and
start the stack:

```sh
sudo docker compose --env-file infrastructure/docker-compose/server-2.env -f infrastructure/docker-compose/server-2.yml config
sudo docker compose --env-file infrastructure/docker-compose/server-2.env -f infrastructure/docker-compose/server-2.yml up -d --build task-api
sudo docker compose --env-file infrastructure/docker-compose/server-2.env -f infrastructure/docker-compose/server-2.yml ps
curl -f http://<SERVER_2_PRIVATE_IP>:3002/health
```

Only Server 1's security group can connect to TCP 3002. MongoDB remains on the
internal Docker network and has no EC2 listener or public port mapping.

## 7. Deploy Server 1 and route both APIs

Run on **EC2 Instance 1**. Set `TASK_API_PRIVATE_IP` to the same actual
private address of Server 2:

```sh
cd ~/studenthub
cp apps/student-api/.env.example apps/student-api/.env
cp infrastructure/docker-compose/server-1.env.example infrastructure/docker-compose/server-1.env
vi infrastructure/docker-compose/server-1.env
```

Set `SERVER_1_PRIVATE_IP` to Server 1's private IPv4 and `TASK_API_PRIVATE_IP`
to Server 2's private IPv4. Keep `STUDENT_API_BIND_ADDRESS=0.0.0.0` and
`STUDENT_API_PORT=80`. Replace the sample `GRAFANA_ADMIN_PASSWORD` value with
a generated secret before running Compose; see
[the monitoring guide](./monitoring.md). Compose adds a private-IP host entry
named `task-api` inside Nginx; Nginx forwards `/tasks` over the VPC to
`http://<SERVER_2_PRIVATE_IP>:3002` and rewrites it to the Task API's
`/api/tasks` route. `/students` is rewritten to the local Student API's
`/api/students` route.

```sh
sudo docker compose --env-file infrastructure/docker-compose/server-1.env -f infrastructure/docker-compose/server-1.yml config
sudo docker compose --env-file infrastructure/docker-compose/server-1.env -f infrastructure/docker-compose/server-1.yml up -d --build student-api nginx
sudo docker compose --env-file infrastructure/docker-compose/server-1.env -f infrastructure/docker-compose/server-1.yml ps
curl -f http://localhost/health
curl -f http://<SERVER_2_PRIVATE_IP>:3002/health
```

### Demonstrate the APIs independently

Run these checks on **Server 1**. The first request goes through Nginx to
Student API; the second goes through Nginx, the VPC, and Server 2 to Task API.
These are dummy records only.

```sh
curl -fsS -X POST http://localhost/students \
  -H 'Content-Type: application/json' \
  -d '{"name":"Demo Student","email":"demo@example.test","course":"Demo","age":20}'
curl -fsS http://localhost/students

curl -fsS -X POST http://localhost/tasks \
  -H 'Content-Type: application/json' \
  -d '{"title":"Demo task","description":"Sample only"}'
curl -fsS http://localhost/tasks
```

Stopping one Compose project does not stop the other. For example, stop the
Student stack on **Server 1** and verify `/tasks` still works; start it again
with `up -d`. Similarly, stopping the Task stack on **Server 2** leaves the
Student API running, while `/tasks` returns an upstream error until Server 2
is started again.

## 8. Operate and inspect each host

Run the relevant commands on the named instance.

**Server 1:**

```sh
sudo docker compose --env-file infrastructure/docker-compose/server-1.env -f infrastructure/docker-compose/server-1.yml ps --all
sudo docker compose --env-file infrastructure/docker-compose/server-1.env -f infrastructure/docker-compose/server-1.yml logs -f --tail=100
sudo docker inspect --format '{{.Name}} {{.State.Health.Status}}' $(sudo docker compose --env-file infrastructure/docker-compose/server-1.env -f infrastructure/docker-compose/server-1.yml ps -q)
sudo docker stats $(sudo docker compose --env-file infrastructure/docker-compose/server-1.env -f infrastructure/docker-compose/server-1.yml ps -q)
sudo docker compose --env-file infrastructure/docker-compose/server-1.env -f infrastructure/docker-compose/server-1.yml stop
```

**Server 2:** use the same commands with `server-2.env`, `server-2.yml`, and
the `studenthub-server-2` Compose project. For a database-only health view,
`docker compose ps` reports `healthy`/`unhealthy` for each service. `stop`
keeps containers; `down` removes containers and networks but preserves named
MongoDB volumes. Do not use `down --volumes` unless you intend to delete the
database data.

The named volumes persist on the EC2 root EBS disk through container rebuilds
and restarts. Preserve the EBS disk if you need its data after terminating an
instance; otherwise terminating the instance with “Delete on termination”
enabled deletes the data too.

## 9. DNS and HTTPS, only with an approved domain

No domain was supplied, so this runbook leaves Nginx on HTTP port 80. If an
approved domain is available:

1. Create an `A` record (for example, `api.example.org`) pointing to Server
   1's public IPv4 address. A changing public IPv4 requires updating DNS after
   stop/start; a reserved Elastic IP can cost money, so use one only if the
   sandbox approves it.
2. Add inbound TCP 443 to `studenthub-server-1-sg` from the intended client
   CIDR (or public clients if this API is meant to be public). Keep SSH and
   Server 2's TCP 3002 rule restricted as above.
3. Obtain and renew a certificate using an approved certificate workflow
   (Let's Encrypt is a no-cost option when its terms and your domain are
   suitable). Add an HTTPS Nginx server block, mount the certificate and
   private key read-only, set `server_name` to the approved hostname, and
   verify the configuration before reload. Keep the private key outside Git
   and never put it in an image. If redirecting HTTP to HTTPS, keep port 80
   available for the selected ACME challenge and redirect.

Do not use the HTTP demo with real or sensitive data. This deployment keeps
Server 1-to-Server 2 traffic on private VPC addressing and restricts TCP 3002
to Server 1's security group; it is not application-layer TLS. Add TLS/mTLS
between the hosts if the data or security policy requires encrypted
service-to-service traffic.

## 10. Clean up

On each host, stop/remove its Compose containers when finished:

```sh
sudo docker compose --env-file infrastructure/docker-compose/server-1.env -f infrastructure/docker-compose/server-1.yml down
```

Use the Server 2 file names on Server 2. This retains the named volumes. Then
stop or terminate the EC2 instances and delete unused EBS volumes and security
groups in the console according to the sandbox rules. Deleting a root volume
also deletes the Compose MongoDB data stored on it.

## References

- [Launch an EC2 instance](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ec2-launch-instance-wizard.html)
- [AWS guidance for installing Docker on Amazon Linux 2023](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/install-docker.html)
- [Install the Docker Compose plugin](https://docs.docker.com/compose/install/linux/)
- [EC2 security group rules](https://docs.aws.amazon.com/vpc/latest/userguide/security-group-rules.html)
- [Create EC2 key pairs](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/create-key-pairs.html)
- [EC2 Free Tier usage](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ec2-free-tier-usage.html)
- [Public IPv4 address charges](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/elastic-ip-addresses-eip.html)
