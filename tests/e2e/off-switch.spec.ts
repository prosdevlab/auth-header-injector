import { expect, rule, test } from './fixtures';

// Before 0.1.2 the extension's startup code, and any rule save, turned the rules back on while the
// extension was off.
test('turning the extension off keeps it off, across a restart and a rule save', async ({
  extension,
  echoPort,
}) => {
  const origin = `http://localhost:${echoPort}`;
  const pattern = `localhost:${echoPort}`;

  await test.step('on: the request carries the header', async () => {
    await extension.send({ type: 'SET_RULES', data: [rule('e2e', pattern, 'test123')] });
    await expect.poll(() => extension.header(origin)).toBe('Bearer test123');
  });

  await test.step('off: the header is gone', async () => {
    await extension.send({ type: 'SET_ENABLED', data: false });
    await expect.poll(() => extension.header(origin)).toBeNull();
  });

  await test.step('after a restart: the switch still reads off, and no header', async () => {
    await extension.restart();
    expect(await extension.send({ type: 'GET_ENABLED' })).toMatchObject({ data: false });
    await extension.settle();
    expect(await extension.header(origin)).toBeNull();
  });

  await test.step('after a rule is saved while off: still no header', async () => {
    await extension.send({ type: 'SET_RULES', data: [rule('e2e', pattern, 'edited456')] });
    await extension.settle();
    expect(await extension.header(origin)).toBeNull();
  });

  await test.step('on again: the header is back, with the edited token', async () => {
    await extension.send({ type: 'SET_ENABLED', data: true });
    await expect.poll(() => extension.header(origin)).toBe('Bearer edited456');
  });
});
