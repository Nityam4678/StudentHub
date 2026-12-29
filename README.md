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
│   └── docker-compose/
│       ├── server-1.yml
│       └── server-2.yml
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

`server-1.yml` runs the Student API and its own MongoDB. `server-2.yml` runs
the Task API and a different MongoDB with a separate volume. They can run
independently or at the same time. These Compose stacks simulate two servers
on one Docker host; they are not actual remote machines.

## Run with Docker Compose

From the project root, start either stack:

```powershell
docker compose -f infrastructure\docker-compose\server-1.yml up --build
docker compose -f infrastructure\docker-compose\server-2.yml up --build
```

To start both, run each command in a separate terminal. Stop a stack with
`Ctrl+C`, then run the same command with `down` in another terminal if needed.

| API | Base URL | Health check | MongoDB on host |
| --- | --- | --- | --- |
| Student API | `http://localhost:3001` | `GET /health` | `localhost:27017` |
| Task API | `http://localhost:3002` | `GET /health` | `localhost:27018` |

Ports can be changed with `STUDENT_API_PORT`, `STUDENT_MONGODB_PORT`,
`TASK_API_PORT`, and `TASK_MONGODB_PORT` environment variables.

## Run locally with Node.js

Start each Compose stack's MongoDB service in a terminal:

```powershell
docker compose -f infrastructure\docker-compose\server-1.yml up -d student-mongodb
docker compose -f infrastructure\docker-compose\server-2.yml up -d task-mongodb
```

In another terminal, copy that app's `.env.example` to `.env`, install its
dependencies, and run it. For example:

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

No frontend, cloud infrastructure, reverse proxy, monitoring stack, or CI/CD
pipeline is included.
