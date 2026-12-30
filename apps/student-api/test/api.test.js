const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const createApp = require('../src/app');

function makeStudentModel() {
  const students = [];
  let nextId = 1;

  return {
    find: () => ({ sort: async () => students }),
    findById: async (id) => students.find((student) => student._id === id) || null,
    create: async (data) => {
      const student = { _id: String(nextId++), ...data };
      students.push(student);
      return student;
    },
    findByIdAndUpdate: async (id, data) => {
      const student = students.find((item) => item._id === id);
      if (student) Object.assign(student, data);
      return student || null;
    },
    findByIdAndDelete: async (id) => {
      const index = students.findIndex((student) => student._id === id);
      return index < 0 ? null : students.splice(index, 1)[0];
    }
  };
}

test('health endpoint reports database readiness', async () => {
  const app = createApp({ Student: makeStudentModel(), isDatabaseConnected: () => true });
  const response = await request(app).get('/health');

  assert.equal(response.status, 200);
  assert.deepEqual(response.body.data, { database: 'connected' });
});

test('health endpoint returns 503 when the database is unavailable', async () => {
  const app = createApp({ Student: makeStudentModel(), isDatabaseConnected: () => false });
  const response = await request(app).get('/health');

  assert.equal(response.status, 503);
  assert.equal(response.body.success, false);
});

test('metrics endpoint exports bounded HTTP counts and latency', async () => {
  let connected = true;
  const app = createApp({
    Student: makeStudentModel(),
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

test('students can be created, retrieved, updated, and deleted', async () => {
  const app = createApp({ Student: makeStudentModel() });
  const created = await request(app).post('/api/students').send({
    name: 'Ada Lovelace',
    email: 'ada@example.com',
    course: 'Mathematics'
  });

  assert.equal(created.status, 201);
  assert.equal(created.body.success, true);

  const id = created.body.data._id;
  assert.equal((await request(app).get('/api/students')).body.data.length, 1);
  assert.equal((await request(app).get(`/api/students/${id}`)).body.data.name, 'Ada Lovelace');
  assert.equal(
    (await request(app).put(`/api/students/${id}`).send({ course: 'Computing' })).body.data.course,
    'Computing'
  );
  assert.equal((await request(app).delete(`/api/students/${id}`)).body.message, 'Student deleted');
});

test('missing students return a consistent not-found response', async () => {
  const app = createApp({ Student: makeStudentModel() });
  const response = await request(app).get('/api/students/missing');

  assert.equal(response.status, 404);
  assert.deepEqual(response.body, { success: false, message: 'Student not found' });
});
