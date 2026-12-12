import { expect, rule, test } from './fixtures';

// Chrome applies a set of rules all or nothing. When it refuses one, the extension removes every rule
// rather than keep an older set, which might include a rule since deleted or switched off.
test('a rule Chrome refuses leaves no header on any request, until it is fixed', async ({
  extension,
  echoPort,
}) => {
  const host = `localhost:${echoPort}`;
  const good = rule('good', host, 'good-token');
  // Chrome accepts only ASCII in a URL filter.
  const bad = rule('bad', `127.0.0.1:${echoPort}/café`, 'bad-token');

  await test.step('a good rule applies', async () => {
    await extension.send({ type: 'SET_RULES', data: [good] });
    await expect.poll(() => extension.header(`http://${host}`)).toBe('Bearer good-token');
  });

  await test.step('with a rule Chrome refuses, no rule applies, and the error names it', async () => {
    await extension.send({ type: 'SET_RULES', data: [good, bad] });
    await expect.poll(() => extension.header(`http://${host}`)).toBeNull();
    expect(await extension.header(`http://127.0.0.1:${echoPort}`)).toBeNull();
    const { apply_error_v2 } = await extension.read('local', ['apply_error_v2']);
    expect(apply_error_v2).toMatchObject({ ruleId: 'bad', message: expect.any(String) });
  });

  await test.step('without it, the good rule applies again and the error clears', async () => {
    await extension.send({ type: 'SET_RULES', data: [good] });
    await expect.poll(() => extension.header(`http://${host}`)).toBe('Bearer good-token');
    expect(await extension.read('local', ['apply_error_v2'])).toEqual({ apply_error_v2: null });
  });
});
