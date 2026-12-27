import api from '../services/api';

let cache = { token: '', expiresAt: 0, userId: '' };

export function clearManagerOverrideCache() {
  cache = { token: '', expiresAt: 0, userId: '' };
}

export async function requestManagerOverride(userId = '') {
  if (cache.token && cache.userId === userId && Date.now() < cache.expiresAt) {
    return cache.token;
  }
  const email = window.prompt('Manager email for approval:');
  if (!email) return null;
  const password = window.prompt('Manager password:');
  if (!password) return null;

  const { data } = await api.post('/auth/verify-manager', {
    email: email.trim(),
    password,
  });
  if (!data?.overrideToken) return null;

  cache = {
    token: data.overrideToken,
    userId,
    expiresAt: Date.now() + 4 * 60 * 1000,
  };
  return data.overrideToken;
}
