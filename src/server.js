const { createApp } = require('./app');

const host = '127.0.0.1';
const port = Number(process.env.PORT ?? 3000);
const server = createApp().listen(port, host, () => {
  console.log(`Synthetic shipping reconciliation demo at http://${host}:${server.address().port}`);
});
