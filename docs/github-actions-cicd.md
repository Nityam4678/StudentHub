# GitHub Actions CI/CD

The workflow in `.github/workflows/deploy.yml` tests both JavaScript APIs,
builds and publishes separate versioned images to GHCR, and deploys a changed
application to its own EC2 host. It does not use AWS access keys or call the
AWS API; it connects to the already-provisioned hosts over SSH.

## Prerequisites

1. Follow [the EC2 deployment runbook](./aws-ec2-deployment.md) first. Both
   hosts must have Docker/Compose installed, the corresponding Compose files
   and `.env` files in `~/studenthub`, and a reachable SSH endpoint. The SSH
   user must be able to run `sudo docker` non-interactively; Amazon Linux's
   default `ec2-user` supports this.
2. The Compose files must be the current versions from this repository. They
   accept `STUDENT_API_IMAGE` or `TASK_API_IMAGE` as an override while keeping
   a `:local` default for manual builds. Server 1's environment file must also
   include `SERVER_1_PRIVATE_IP` and a generated `GRAFANA_ADMIN_PASSWORD`;
   follow the [monitoring setup](./monitoring.md) to configure these.
3. Configure the repository secrets below. The private GHCR packages must be
   readable by the pull token. The workflow sends the rollout script to the
   host on each deployment.
4. The workflow deploys pushes to `main` and manual runs selected from `main`.
   Change that branch name in the workflow if this repository uses a different
   protected deployment branch.

Until the secrets and hosts are configured, pull requests only run tests and
pushes cannot complete deployment. Protect the deployment branch and require
review before merging.

## Repository secrets

Add these under **Repository → Settings → Secrets and variables → Actions →
New repository secret**:

| Secret | Value |
| --- | --- |
| `EC2_SERVER_1_HOST` | Server 1's public IPv4 address or public DNS name (SSH only) |
| `EC2_SERVER_2_HOST` | Server 2's public IPv4 address or public DNS name (SSH only) |
| `EC2_SSH_USER` | `ec2-user` for Amazon Linux 2023 |
| `EC2_SSH_PRIVATE_KEY` | Contents of the dedicated EC2 `.pem` private key |
| `EC2_SSH_KNOWN_HOSTS` | Verified SSH host-key lines for both server hostnames/IPs |
| `GHCR_PULL_USERNAME` | GitHub account or bot username that owns the pull token |
| `GHCR_PULL_TOKEN` | A classic PAT with only `read:packages`, authorized to read these packages |

Do not add AWS access keys, commit the SSH key, or put `.env` contents into
Actions logs. Obtain and verify each EC2 SSH host key through a trusted channel
before saving it as `EC2_SSH_KNOWN_HOSTS`; do not rely on an unverified
`ssh-keyscan` result during deployment. The workflow creates a temporary
private-key file on its ephemeral runner and requires strict host-key checking.

Image publishing uses the built-in `GITHUB_TOKEN`, scoped to `contents: read`
and `packages: write` for each publish job. No `GITHUB_TOKEN` repository
secret is required. The EC2 pull token is separate because a workflow token is
short-lived and should not be installed on a server. If GHCR packages are
private, grant the token owner read access to them.

## Flow

1. Pull requests run `npm ci` and `npm test` for both applications. They do
   not publish images or connect to EC2.
2. A push to `main` runs both test suites. `dorny/paths-filter` selects
   Student API deployment only when `apps/student-api/**` changed, or Task API
   deployment only when `apps/task-api/**` changed. A manual workflow run can
   select `student`, `task`, or `both`.
3. Each selected application gets its own Docker build and GHCR package:
   `ghcr.io/<owner>/<repository>-student-api:sha-<full-commit-sha>` or
   `ghcr.io/<owner>/<repository>-task-api:sha-<full-commit-sha>`. The workflow
   does not use `latest` as the deployment reference.
4. The matching job SSHes to only that application's EC2 host, sends the
   read-only GHCR token through SSH standard input, and runs
   `scripts/deploy-ghcr-image.sh`.
5. The script pulls the candidate image before changing the service, deploys
   only that Compose service, and waits for its Docker health check. For
   Student API updates it restarts Nginx so its static Docker DNS lookup is
   refreshed. It then calls the HTTP health endpoint: Nginx's `/health` on
   Server 1, or the Task API at the private bind address on Server 2.
6. Only after a successful health check does the script record the current
   and previous image references in `.deploy-state/` and update that host's
   image variable in its ignored `.env` file.

If pulling or health verification fails, the script restores the previous
image reference and leaves its image available locally. It never runs image
pruning, removes MongoDB volumes, or changes the other application's
Compose project. If this is the first deployment and there is no previous
container, the candidate is left for inspection and the workflow fails.

## Roll back one application

Each host keeps its own last-good image reference. SSH to the host you want to
roll back, then run only that application's command. The script prompts for a
GHCR pull token through standard input; the token is not saved in the project
or shell history.

**On Server 1 (Student API):**

```sh
read -rsp 'GHCR read token: ' GHCR_PULL_TOKEN
printf '\n'
printf '%s\n' "$GHCR_PULL_TOKEN" | bash ~/studenthub/scripts/deploy-ghcr-image.sh student rollback '<GHCR_PULL_USERNAME>'
unset GHCR_PULL_TOKEN
```

**On Server 2 (Task API):**

```sh
read -rsp 'GHCR read token: ' GHCR_PULL_TOKEN
printf '\n'
printf '%s\n' "$GHCR_PULL_TOKEN" | bash ~/studenthub/scripts/deploy-ghcr-image.sh task rollback '<GHCR_PULL_USERNAME>'
unset GHCR_PULL_TOKEN
```

The script swaps the current and previous references after a successful
rollback, so the same command can roll forward again. If the automatic
rollback itself fails, inspect the service logs and the locally retained
previous image before retrying.

## Workflow trigger behavior

- `pull_request`: both tests only.
- Push to `main`: both tests; build/push/deploy only for the changed app path.
- `workflow_dispatch` from `main`: both tests; manually choose one or both
  applications to publish and deploy.

Changes to shared EC2/Compose configuration are intentionally not deployed
automatically by this app-image workflow. Apply and verify infrastructure
changes separately on the appropriate host before relying on them.
