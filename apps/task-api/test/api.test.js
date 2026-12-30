const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const createApp = require('../src/app');

function makeTaskModel() {
  const tasks = [];
  let nextId = 1;

  return {
    find: () => ({ sort: async () => tasks }),
    findById: async (id) => tasks.find((task) => task._id === id) || null,
    create: async (data) => {
      const task = { _id: String(nextId++), ...data };
      tasks.push(task);
      return task;
    },
    findByIdAndUpdate: async (id, data) => {
      const task = tasks.find((item) => item._id === id);
      if (task) Object.assign(task, data);
      return task || null;
    },
    findByIdAndDelete: async (id) => {
      const index = tasks.findIndex((task) => task._id === id);
      return index < 0 ? null : tasks.splice(index, 1)[0];
    }
  };
}

test('health endpoint reports database readiness', async () => {
  const app = createApp({ Task: makeTaskModel(), isDatabaseConnected: () => true });
  const response = await request(app).get('/health');

  assert.equal(response.status, 200);
  assert.deepEqual(response.body.data, { database: 'connected' });
});

test('health endpoint returns 503 when the database is unavailable', async () => {
  const app = createApp({ Task: makeTaskModel(), isDatabaseConnected: () => false });
  const response = await request(app).get('/health');

  assert.equal(response.status, 503);
  assert.equal(response.body.success, false);
});

test('metrics endpoint exports bounded HTTP counts and latency', async () => {
  let connected = true;
  const app = createApp({
    Task: makeTaskModel(),
    isDatabaseConnected: () => connected
  });
  await request(app).get('/health');
  connected = false;
  await request(app).get('/health');
  const response = await request(app).get('/metrics');

  assert.equal(response.status, 200);
  assert.match(response.text, /# TYPE http_requests_total counter/);
  assert.match(response.text, /http_requests_total\{[^}]*route="\/health"[^}]*status_code="200"[^}]*\} [1-9]/);
  assert.match(response.text, /http_requests_total\{[^}]*route="\/health"[^}]*status_code="503"[^}]*\} [1-9]/);
  assert.match(response.text, /http_request_duration_seconds_count\{[^}]*route="\/health"/);
  assert.doesNotMatch(response.text, /route="\/metrics"/);
});

test('tasks can be created, retrieved, updated, and deleted', async () => {
  const app = createApp({ Task: makeTaskModel() });
  const created = await request(app).post('/api/tasks').send({
    title: 'Prepare release',
    description: 'Check the deployment checklist'
  });

  assert.equal(created.status, 201);
  assert.equal(created.body.success, true);

  const id = created.body.data._id;
  assert.equal((await request(app).get('/api/tasks')).body.data.length, 1);
  assert.equal((await request(app).get(`/api/tasks/${id}`)).body.data.title, 'Prepare release');
  assert.equal(
    (await request(app).put(`/api/tasks/${id}`).send({ status: 'done' })).body.data.status,
    'done'
  );
  assert.equal((await request(app).delete(`/api/tasks/${id}`)).body.message, 'Task deleted');
});

test('missing tasks return a consistent not-found response', async () => {
  const app = createApp({ Task: makeTaskModel() });
  const response = await request(app).get('/api/tasks/missing');

  assert.equal(response.status, 404);
  assert.deepEqual(response.body, { success: false, message: 'Task not found' });
});
