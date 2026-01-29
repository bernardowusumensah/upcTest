module.exports = {
  attributes: {
    upc: { type: 'string', required: true },
    confidence: { type: 'string' },
    createdAt: { type: 'ref', columnType: 'datetime', autoCreatedAt: true }
  }
};
