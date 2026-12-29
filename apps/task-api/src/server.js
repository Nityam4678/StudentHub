const mongoose = require('mongoose');
const createApp = require('./app');
const { mongodbUri, port } = require('./config');

async function start() {
  await mongoose.connect(mongodbUri);
  const app = createApp();

  app.listen(port, () => {
    console.log(`Task API listening on port ${port}`);
  });
}

start().catch((error) => {
  console.error('Failed to start Task API:', error);
  process.exitCode = 1;
});
