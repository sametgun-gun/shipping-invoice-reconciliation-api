function createReconciliationStore(estimates) {
  const estimatesByPackage = new Map(estimates.map((estimate) => [estimate.packageId, estimate]));
  const invoicesByLine = new Map();
  const invoicesByPackage = new Map();

  function getReconciliation(packageId) {
    const estimate = estimatesByPackage.get(packageId);
    if (!estimate) return null;

    const invoice = invoicesByPackage.get(packageId);
    const { estimatedShippingKurus, estimateId } = estimate;
    return {
      packageId,
      currency: 'TRY',
      dataSource: 'synthetic_demo',
      status: invoice ? 'reconciled' : 'awaiting_invoice',
      estimatedShippingKurus,
      invoicedShippingKurus: invoice?.amountKurus ?? null,
      shippingDeltaKurus: invoice ? invoice.amountKurus - estimatedShippingKurus : null,
      profitImpactKurus: invoice ? estimatedShippingKurus - invoice.amountKurus : null,
      sources: {
        estimateId,
        invoiceLine: invoice ? { invoiceId: invoice.invoiceId, lineId: invoice.lineId } : null,
      },
    };
  }

  function addInvoiceLine(line) {
    const { invoiceId, lineId, packageId, amountKurus } = line;
    const invoiceLineKey = JSON.stringify([invoiceId, lineId]);
    const existingLine = invoicesByLine.get(invoiceLineKey);

    if (existingLine) {
      return existingLine.packageId === packageId && existingLine.amountKurus === amountKurus
        ? 'duplicate'
        : 'invoice_line_conflict';
    }
    if (!estimatesByPackage.has(packageId)) return 'unknown_package';
    if (invoicesByPackage.has(packageId)) return 'package_already_invoiced';

    invoicesByLine.set(invoiceLineKey, line);
    invoicesByPackage.set(packageId, line);
    return 'accepted';
  }

  return { addInvoiceLine, getReconciliation };
}

module.exports = { createReconciliationStore };
