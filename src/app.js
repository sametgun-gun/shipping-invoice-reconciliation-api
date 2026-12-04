const express = require('express');
const demoEstimates = require('../fixtures/demo-estimates.json');
const { createReconciliationStore } = require('./reconciliation');

const invoiceFields = ['invoiceId', 'lineId', 'packageId', 'amountKurus'];
const invoiceErrors = new Map([
  ['unknown_package', 404],
  ['invoice_line_conflict', 409],
  ['package_already_invoiced', 409],
]);
const bodyErrors = new Map([
  ['entity.too.large', [413, 'body_too_large']],
  ['entity.parse.failed', [400, 'invalid_json']],
  ['encoding.unsupported', [415, 'unsupported_encoding']],
  ['charset.unsupported', [415, 'unsupported_charset']],
]);

function isValidId(value) {
  return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(value);
}

function isValidInvoiceLine(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return false;
  if (Object.keys(body).length !== invoiceFields.length) return false;
  if (!invoiceFields.every((field) => Object.hasOwn(body, field))) return false;

  return isValidId(body.invoiceId) && isValidId(body.lineId) && isValidId(body.packageId)
    && Number.isSafeInteger(body.amountKurus) && body.amountKurus >= 0;
}

function createApp() {
  const app = express();
  const store = createReconciliationStore(demoEstimates);
  const parseJson = express.json({ limit: 4096, inflate: false });
  app.disable('x-powered-by');

  app.get('/v1/packages/:packageId/reconciliation', (req, res) => {
    const { packageId } = req.params;
    if (!isValidId(packageId)) return res.status(400).json({ error: 'invalid_package_id' });

    const reconciliation = store.getReconciliation(packageId);
    if (!reconciliation) return res.status(404).json({ error: 'unknown_package' });
    return res.json(reconciliation);
  });

  app.post('/v1/invoice-lines', parseJson, (req, res) => {
    if (!req.is('application/json')) {
      return res.status(415).json({ error: 'expected_application_json' });
    }
    if (!isValidInvoiceLine(req.body)) {
      return res.status(400).json({ error: 'invalid_invoice_line' });
    }

    const outcome = store.addInvoiceLine(req.body);
    if (invoiceErrors.has(outcome)) {
      return res.status(invoiceErrors.get(outcome)).json({ error: outcome });
    }
    return res.status(outcome === 'accepted' ? 201 : 200).json({
      outcome,
      reconciliation: store.getReconciliation(req.body.packageId),
    });
  });

  app.use((_req, res) => res.status(404).json({ error: 'route_not_found' }));
  app.use((error, _req, res, next) => {
    if (res.headersSent) return next(error);

    const [status, code] = bodyErrors.get(error.type)
      ?? (error.status === 400 ? [400, 'invalid_request'] : [500, 'internal_error']);
    return res.status(status).json({ error: code });
  });

  return app;
}

module.exports = { createApp };
