function encodeCursor(doc) {
  if (!doc || !doc.createdAt || !doc._id) return null;
  const payload = JSON.stringify({ c: new Date(doc.createdAt).toISOString(), id: String(doc._id) });
  return Buffer.from(payload, 'utf8').toString('base64url');
}

function decodeCursor(cursor) {
  if (!cursor || typeof cursor !== 'string') return null;
  try {
    const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    const createdAt = new Date(parsed?.c);
    const id = String(parsed?.id || '');
    if (Number.isNaN(createdAt.getTime())) return null;
    if (!/^[0-9a-fA-F]{24}$/.test(id)) return null;
    return { createdAt, id };
  } catch {
    return null;
  }
}

function cursorCondition(cursor) {
  return {
    $or: [
      { createdAt: { $lt: cursor.createdAt } },
      { createdAt: cursor.createdAt, _id: { $lt: cursor.id } },
    ],
  };
}

function escapeRegex(value) {
  return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

module.exports = { encodeCursor, decodeCursor, cursorCondition, escapeRegex };
