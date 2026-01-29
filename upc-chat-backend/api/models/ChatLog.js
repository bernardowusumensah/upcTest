module.exports = {
  attributes: {
    userMessage: { type: 'string', required: true },
    botResponse: { type: 'string', required: true },
    createdAt: { type: 'ref', columnType: 'datetime', autoCreatedAt: true }
  }
};
