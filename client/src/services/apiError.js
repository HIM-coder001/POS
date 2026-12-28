export function getApiErrorMessage(err, fallback = 'Something went wrong. Please try again.') {
  const serverMessage = err?.response?.data?.message;
  if (typeof serverMessage === 'string' && serverMessage.trim()) return serverMessage;

  if (err?.code === 'ECONNABORTED') return 'The request timed out. Please check your connection and try again.';
  if (!err?.response && err?.message) {
    return 'Unable to reach the server. Check your connection and try again.';
  }
  if (err?.response?.status >= 500) return fallback || 'Server error. Please try again shortly.';
  return fallback;
}

export function getApiErrorRequestId(err) {
  return err?.response?.data?.requestId || err?.response?.headers?.['x-request-id'] || '';
}

export function getApiFieldErrors(err) {
  const details = err?.response?.data?.details;
  if (!Array.isArray(details)) return [];
  return details
    .map((d) => (typeof d?.message === 'string' ? d.message : ''))
    .filter(Boolean);
}
