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
│   └── docker-compose/
│       ├── server-1.yml
│       ├── server-1.env.example
│       ├── server-2.yml
│       └── server-2.env.example
├── .gitignore
└── README.md
```

For each application, `src/models` defines its MongoDB schema, `src/routes`
implements CRUD endpoints, `src/middleware` handles asynchronous errors and
formats failures, `src/app.js` assembles the HTTP app, and `src/server.js`
connects MongoDB before listening. `src/config.js` reads the app's local
environment. `test/api.test.js` checks health and CRUD behavior using a small
in-memory model; no MongoDB is needed to run tests. The Dockerfile and
`.dockerignore` define that app's container, while the package files hold its
own dependencies and reproducible lockfile.

`server-1.yml` runs the Student API, its MongoDB, and Nginx. Nginx is the only
published entry point for that stack. `server-2.yml` runs the Task API and its
own MongoDB; only the Task API port is published. Each database uses a named
volume and a private Docker network, with no published MongoDB port. Either
Compose stack can run independently on a different Linux host.

## Deploy either stack

Copy the project (or the required app and infrastructure directories) to each
Linux host with Docker Engine and the Docker Compose plugin installed. From the
project root on **Server 1**, prepare its app and host-port environment files:

```sh
cp apps/student-api/.env.example apps/student-api/.env
cp infrastructure/docker-compose/server-1.env.example infrastructure/docker-compose/server-1.env
```

Server 1 commands:

```sh
docker compose --env-file infrastructure/docker-compose/server-1.env -f infrastructure/docker-compose/server-1.yml build
docker compose --env-file infrastructure/docker-compose/server-1.env -f infrastructure/docker-compose/server-1.yml up -d
docker compose --env-file infrastructure/docker-compose/server-1.env -f infrastructure/docker-compose/server-1.yml ps
docker compose --env-file infrastructure/docker-compose/server-1.env -f infrastructure/docker-compose/server-1.yml logs -f --tail=100
curl -f http://localhost:80/health
docker compose --env-file infrastructure/docker-compose/server-1.env -f infrastructure/docker-compose/server-1.yml stop
```

From the project root on **Server 2**, prepare its own files:

```sh
cp apps/task-api/.env.example apps/task-api/.env
cp infrastructure/docker-compose/server-2.env.example infrastructure/docker-compose/server-2.env
```

Server 2 commands:

```sh
docker compose --env-file infrastructure/docker-compose/server-2.env -f infrastructure/docker-compose/server-2.yml build
docker compose --env-file infrastructure/docker-compose/server-2.env -f infrastructure/docker-compose/server-2.yml up -d
docker compose --env-file infrastructure/docker-compose/server-2.env -f infrastructure/docker-compose/server-2.yml ps
docker compose --env-file infrastructure/docker-compose/server-2.env -f infrastructure/docker-compose/server-2.yml logs -f --tail=100
curl -f http://localhost:3002/health
docker compose --env-file infrastructure/docker-compose/server-2.env -f infrastructure/docker-compose/server-2.yml stop
```

The default public URLs are `http://<server-1-address>:80` for Student API
(through Nginx) and `http://<server-2-address>:3002` for Task API. Change the
published ports or bind addresses in the corresponding `.env` file. The
application `.env` files provide local defaults; Compose overrides `PORT` and
`MONGODB_URI` so each container connects to its own MongoDB over Docker DNS.
MongoDB has no host port mapping in either stack.

### Operations

Use the matching Compose command above on the host you want to manage. For
example, inspect a stack's containers and detailed API health:

```sh
docker compose --env-file infrastructure/docker-compose/server-1.env -f infrastructure/docker-compose/server-1.yml ps --all
docker inspect "$(docker compose --env-file infrastructure/docker-compose/server-1.env -f infrastructure/docker-compose/server-1.yml ps -q student-api)"
docker inspect --format '{{.Name}}: {{.State.Health.Status}}' "$(docker compose --env-file infrastructure/docker-compose/server-1.env -f infrastructure/docker-compose/server-1.yml ps -q student-mongodb)"
docker stats $(docker compose --env-file infrastructure/docker-compose/server-1.env -f infrastructure/docker-compose/server-1.yml ps -q)
```

Use the Server 2 file names and `task-api` / `task-mongodb` service names to
run the same inspection commands there. `docker compose stop` stops containers
without removing them. `docker compose down` removes the containers and
networks but keeps MongoDB data volumes; do not add `--volumes` unless you
intend to delete that data.

These files prepare Docker deployment only. They do not create EC2 instances,
configure AWS security groups, or set up CI/CD. Restrict inbound ports in the
cloud firewall when you configure AWS.

## Run locally with Node.js

For local development outside Compose, point the app's `MONGODB_URI` at a
local MongoDB instance (or add a temporary development-only MongoDB port
mapping). Then copy the app's `.env.example` to `.env`, install dependencies,
and run it:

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
| GET | `/api/students` | `/api/tasks` |
| GET | `/api/students/:id` | `/api/tasks/:id` |
| POST | `/api/students` | `/api/tasks` |
| PUT | `/api/students/:id` | `/api/tasks/:id` |
| DELETE | `/api/students/:id` | `/api/tasks/:id` |

Students require `name`, `email`, and `course`; `age` is optional. Tasks require
`title`; `description` is optional, `status` defaults to `todo` (allowed values:
`todo`, `in_progress`, `done`), and `dueDate` is optional.

Error responses use `{ "success": false, "message": "..." }`. The health
endpoint returns HTTP 503 when the app cannot reach its MongoDB.

## Tests

Each app includes API tests that run without a MongoDB server:

```powershell
cd apps\student-api
npm install
npm test
```

Run the same commands from `apps\task-api` to test the Task API.

No frontend, AWS resources, or CI/CD pipeline is included.
