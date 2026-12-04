const assert = require('node:assert/strict');
const { once } = require('node:events');
const { createServer } = require('node:http');
const { test } = require('node:test');
const { createApp } = require('../src/app');
const invoice = require('../fixtures/demo-invoice-line.json');

async function startApi(t) {
  const server = createServer(createApp()).listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  }));
  await once(server, 'listening');
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  return {
    read: (packageId = invoice.packageId) =>
      fetch(`${baseUrl}/v1/packages/${packageId}/reconciliation`),
    post: (line) => fetch(`${baseUrl}/v1/invoice-lines`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(line),
    }),
    postRaw: (body, contentType, headers = {}) => fetch(`${baseUrl}/v1/invoice-lines`, {
      method: 'POST',
      headers: { 'content-type': contentType, ...headers },
      body,
    }),
  };
}

test('marks the estimate as awaiting an invoice and keeps unknown amounts null', async (t) => {
  const api = await startApi(t);
  const response = await api.read();
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    packageId: 'DEMO-PKG-001',
    currency: 'TRY',
    dataSource: 'synthetic_demo',
    status: 'awaiting_invoice',
    estimatedShippingKurus: 3000,
    invoicedShippingKurus: null,
    shippingDeltaKurus: null,
    profitImpactKurus: null,
    sources: { estimateId: 'DEMO-EST-001', invoiceLine: null },
  });
});

test('reconciles the 30 TRY estimate and 42 TRY invoice with their source IDs', async (t) => {
  const api = await startApi(t);
  const response = await api.post(invoice);
  assert.equal(response.status, 201);
  const { outcome, reconciliation } = await response.json();
  assert.equal(outcome, 'accepted');
  assert.deepEqual(reconciliation, {
    packageId: 'DEMO-PKG-001',
    currency: 'TRY',
    dataSource: 'synthetic_demo',
    status: 'reconciled',
    estimatedShippingKurus: 3000,
    invoicedShippingKurus: 4200,
    shippingDeltaKurus: 1200,
    profitImpactKurus: -1200,
    sources: {
      estimateId: 'DEMO-EST-001',
      invoiceLine: { invoiceId: 'DEMO-INV-042', lineId: 'DEMO-LINE-001' },
    },
  });
  assert.deepEqual(await (await api.read()).json(), reconciliation);
});

test('replaying the same invoice line does not change the stored result', async (t) => {
  const api = await startApi(t);
  const first = await (await api.post(invoice)).json();
  const repeated = await api.post(invoice);
  assert.equal(repeated.status, 200);
  assert.deepEqual(await repeated.json(), { outcome: 'duplicate', reconciliation: first.reconciliation });
  assert.deepEqual(await (await api.read()).json(), first.reconciliation);
});

test('accepts one copy when identical requests arrive concurrently', async (t) => {
  const api = await startApi(t);
  const responses = await Promise.all([api.post(invoice), api.post(invoice)]);
  assert.deepEqual(responses.map((response) => response.status).sort(), [200, 201]);
  const results = await Promise.all(responses.map((response) => response.json()));
  assert.deepEqual(results[0].reconciliation, results[1].reconciliation);
});

test('rejects a changed amount under the same invoice and line IDs', async (t) => {
  const api = await startApi(t);
  await (await api.post(invoice)).json();
  const conflict = await api.post({ ...invoice, amountKurus: 4300 });
  assert.equal(conflict.status, 409);
  assert.deepEqual(await conflict.json(), { error: 'invoice_line_conflict' });
  assert.equal((await (await api.read()).json()).invoicedShippingKurus, 4200);
});

test('rejects a second invoice line for the same package', async (t) => {
  const api = await startApi(t);
  await (await api.post(invoice)).json();
  const conflict = await api.post({ ...invoice, lineId: 'DEMO-LINE-002' });
  assert.equal(conflict.status, 409);
  assert.deepEqual(await conflict.json(), { error: 'package_already_invoiced' });
  const { sources } = await (await api.read()).json();
  assert.equal(sources.invoiceLine.lineId, invoice.lineId);
});

test('rejects a line for an unknown package without reserving its line ID', async (t) => {
  const api = await startApi(t);
  const missing = await api.post({ ...invoice, packageId: 'DEMO-UNKNOWN' });
  assert.equal(missing.status, 404);
  assert.deepEqual(await missing.json(), { error: 'unknown_package' });
  const corrected = await api.post(invoice);
  assert.equal(corrected.status, 201);
  await corrected.json();
});

test('rejects unexpected fields, invalid IDs, and invalid kuruş amounts', async (t) => {
  const api = await startApi(t);
  const invalidLines = [
    { ...invoice, overrideStatus: 'reconciled' },
    { ...invoice, lineId: 'line with spaces' },
    { ...invoice, amountKurus: '4200' },
    { ...invoice, amountKurus: 42.5 },
    { ...invoice, amountKurus: -1 },
    { ...invoice, amountKurus: Number.MAX_SAFE_INTEGER + 1 },
  ];
  for (const line of invalidLines) {
    const response = await api.post(line);
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { error: 'invalid_invoice_line' });
  }
  assert.equal((await (await api.read()).json()).status, 'awaiting_invoice');
});

test('rejects JSON bodies above 4096 bytes without storing an invoice', async (t) => {
  const api = await startApi(t);
  const oversizedJson = JSON.stringify(invoice) + ' '.repeat(4096);
  const response = await api.postRaw(oversizedJson, 'application/json');
  assert.equal(response.status, 413);
  assert.deepEqual(await response.json(), { error: 'body_too_large' });
  assert.equal((await (await api.read()).json()).status, 'awaiting_invoice');
});

test('rejects malformed JSON and unsupported media types or encodings', async (t) => {
  const api = await startApi(t);
  const broken = await api.postRaw('{"amountKurus":', 'application/json');
  assert.equal(broken.status, 400);
  assert.deepEqual(await broken.json(), { error: 'invalid_json' });

  const plainText = await api.postRaw(JSON.stringify(invoice), 'text/plain');
  assert.equal(plainText.status, 415);
  assert.deepEqual(await plainText.json(), { error: 'expected_application_json' });

  const gzip = await api.postRaw('demo payload', 'application/json', { 'content-encoding': 'gzip' });
  assert.equal(gzip.status, 415);
  assert.deepEqual(await gzip.json(), { error: 'unsupported_encoding' });
});
test('keeps the 3 TRY profit increase after invoice replay', async (t) => {
  const api = await startApi(t);
  const cheaperInvoice = { ...invoice, amountKurus: 2700 };

  const first = await api.post(cheaperInvoice);
  assert.equal(first.status, 201);
  const { reconciliation } = await first.json();
  assert.equal(reconciliation.shippingDeltaKurus, -300);
  assert.equal(reconciliation.profitImpactKurus, 300);

  const repeated = await api.post(cheaperInvoice);
  assert.equal(repeated.status, 200);
  assert.deepEqual(await repeated.json(), { outcome: 'duplicate', reconciliation });
});