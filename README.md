# Shipping Invoice Reconciliation API

A local Express API that reconciles estimated shipping costs with invoice lines and traces their impact on order profit. The demo uses synthetic data. All identifiers and amounts in the fixtures are fictional.

## Run locally

The project uses Node.js 24, Express 5, and the built-in Node.js test runner. A fresh install needs npm registry access. The API and tests run locally and need no accounts or credentials.

```sh
npm ci
npm test
npm start
```

In another terminal, from the repository root, run the following commands. In PowerShell, use `curl.exe` in place of `curl` and enter each command on one line without the Bash line continuations.

```sh
curl -i http://127.0.0.1:3000/v1/packages/DEMO-PKG-001/reconciliation

curl -i http://127.0.0.1:3000/v1/invoice-lines \
  -H 'Content-Type: application/json' \
  --data-binary '@fixtures/demo-invoice-line.json'

curl -i http://127.0.0.1:3000/v1/invoice-lines \
  -H 'Content-Type: application/json' \
  --data-binary '@fixtures/demo-invoice-line.json'
```

The first request returns `200` with `awaiting_invoice` and `null` actual cost and profit impact. The first POST returns `201` with `accepted`. Replaying it returns `200` with `duplicate` and the same reconciliation result.

### Synthetic request and response

`POST /v1/invoice-lines` accepts the following synthetic invoice line.

```json
{
  "invoiceId": "DEMO-INV-042",
  "lineId": "DEMO-LINE-001",
  "packageId": "DEMO-PKG-001",
  "amountKurus": 4200
}
```

First POST response (`201 Created`). `GET /v1/packages/DEMO-PKG-001/reconciliation` returns the nested `reconciliation` object directly.

```json
{
  "outcome": "accepted",
  "reconciliation": {
    "packageId": "DEMO-PKG-001",
    "currency": "TRY",
    "dataSource": "synthetic_demo",
    "status": "reconciled",
    "estimatedShippingKurus": 3000,
    "invoicedShippingKurus": 4200,
    "shippingDeltaKurus": 1200,
    "profitImpactKurus": -1200,
    "sources": {
      "estimateId": "DEMO-EST-001",
      "invoiceLine": { "invoiceId": "DEMO-INV-042", "lineId": "DEMO-LINE-001" }
    }
  }
}
```

The shipping variance is invoiced cost minus estimated cost. With other order costs unchanged, shipping cost rising from 30 TRY to 42 TRY reduces profit by 12 TRY. Amounts are stored as integer kuruş to keep subtraction exact. The `sources` object records the estimate and invoice line behind the result.

| HTTP status | Meaning |
| --- | --- |
| `200` | Reconciliation read or identical invoice line replayed |
| `201` | First invoice line accepted for a known package |
| `400` | Invalid JSON, fields, identifiers, or amount |
| `404` | Package or route missing |
| `409` | Known invoice line identity with changed data, or a second line for the same package |
| `413` | JSON body exceeds 4096 bytes |
| `415` | Unsupported media type, content encoding, or charset |

## Code and tests

| Path | Responsibility |
| --- | --- |
| `src/server.js` | Binds the API to `127.0.0.1` |
| `src/app.js` | Express routes, input validation, and HTTP responses |
| `src/reconciliation.js` | Package lookup, replay handling, source references, and money arithmetic |
| `fixtures/` | Synthetic package estimate and invoice line |
| `test/api.test.js` | HTTP tests against a fresh in-memory server per scenario |

The API accepts four defined fields, validates identifiers and non-negative safe integers, rejects compressed JSON bodies, and limits JSON to 4096 bytes. The tests send unexpected fields and oversized JSON and then verify that the package still awaits its invoice. Other tests cover delayed arrival, the known 30/42 TRY result, replay, concurrent replay, conflicting lines, and unknown packages.

## Demo scope

The demo supports a single synthetic dataset, with one outbound invoice line per package. An identical `(invoiceId, lineId)` is idempotent while the process runs. In-memory records reset on restart. The server is intended for local use, with no authentication, live marketplace calls, AI model, or cloud deployment. It handles the shipping contribution to profit.

For an eventual Trendyol adapter, the official reference describes a cargo-invoice details endpoint queried by invoice serial number and shows `parcelUniqueId`, `orderNumber`, `shipmentPackageType`, and `amount` in its example. This demo uses its own normalized identifiers. Package matching and stable line identity would need to be validated with authorized data before implementing the adapter. [Trendyol Cargo Invoice Details](https://developers.trendyol.com/v2.0/docs/cargo-invoice-details)

## License

MIT. See [LICENSE](LICENSE).
