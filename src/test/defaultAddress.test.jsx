import { describe, it, expect, beforeEach, vi } from 'vitest';

const NEW_ADDRESS = { label: 'Gym', line1: '12 Hill Road', city: 'Mumbai', state: 'Maharashtra', postal_code: '400050' };
const HOME = 1;
const OFFICE = 2;

let apiRequest;

const send = (method, path, body) => apiRequest(path, { method, body: JSON.stringify(body) });
const login = (email, password) => send('POST', '/auth/login', { email, password });
const defaults = async () => (await apiRequest('/addresses')).data.filter((a) => a.is_default).map((a) => a.label);

async function restartApp() {
  vi.resetModules();
  ({ apiRequest } = await import('../lib/apiClient'));
}

// logs in as Rahul, whose default address is Home and who also has an Office
beforeEach(async () => {
  localStorage.clear();
  await restartApp();
  await login('rahul.sharma@example.com', 'demopassword');
});

describe('the store keeps exactly one default address', () => {
  it('when the default is deleted', async () => {
    await send('DELETE', `/addresses/${HOME}`);
    expect(await defaults()).toEqual(['Office']);
    await send('DELETE', `/addresses/${OFFICE}`);
    expect(await defaults()).toEqual([]);
  });

  it('when another address is deleted', async () => {
    await send('DELETE', `/addresses/${OFFICE}`);
    expect(await defaults()).toEqual(['Home']);
  });

  it('when addresses are added or changed', async () => {
    await send('POST', '/addresses', NEW_ADDRESS);
    expect(await defaults()).toEqual(['Home']);
    await send('PATCH', `/addresses/${OFFICE}`, { is_default: true });
    expect(await defaults()).toEqual(['Office']);
    await send('POST', '/addresses', { ...NEW_ADDRESS, is_default: true });
    expect(await defaults()).toEqual(['Gym']);
  });

  it('when the default is switched off', async () => {
    await send('PATCH', `/addresses/${HOME}`, { is_default: false });
    expect(await defaults()).toHaveLength(1);
  });

  it.each([
    ['no default', false, ['Home']],
    ['two defaults', true, ['Home']],
  ])('when older saved addresses have %s', async (_name, is_default, expected) => {
    await send('PATCH', `/addresses/${HOME}`, { label: 'Home' }); // saves the list
    const saved = JSON.parse(localStorage.getItem('serveease_mock_addresses'));
    localStorage.setItem('serveease_mock_addresses', JSON.stringify(saved.map((a) => ({ ...a, is_default }))));
    await restartApp();
    expect(await defaults()).toEqual(expected);
  });

  it("without touching another customer's default", async () => {
    await login('alex.rivera@example.com', 'demo1234');
    await send('POST', '/addresses', NEW_ADDRESS);
    expect(await defaults()).toEqual(['Gym']);
    await login('rahul.sharma@example.com', 'demopassword');
    await send('DELETE', `/addresses/${HOME}`);
    expect(await defaults()).toEqual(['Office']);
    await login('alex.rivera@example.com', 'demo1234');
    expect(await defaults()).toEqual(['Gym']);
  });
});
