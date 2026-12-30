const mongoose = require('mongoose');
const createApp = require('./app');
const { mongodbUri, port } = require('./config');

async function start() {
  await mongoose.connect(mongodbUri);
  const app = createApp();

  app.listen(port, () => {
    console.log(`Student API listening on port ${port}`);
  });
}

start().catch((error) => {
  console.error('Failed to start Student API:', error);
  process.exitCode = 1;
});

