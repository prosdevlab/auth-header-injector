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
    await extension.add(good);
    await expect.poll(() => extension.header(`http://${host}`)).toBe('Bearer good-token');
  });

  await test.step('the worker refuses to save a rule Chrome would refuse, and the good rule stays', async () => {
    expect(await extension.add(bad)).toMatchObject({
      success: false,
      error: expect.stringContaining('é'),
    });
    await extension.settle();
    expect(await extension.header(`http://${host}`)).toBe('Bearer good-token');
  });

  await test.step('with a refused rule in storage, no rule applies, and the error names it', async () => {
    // As if stored before the worker checked: the rebuild at startup is the backstop.
    const { rules_v2 } = await extension.read('local', ['rules_v2']);
    const stored = { ...bad, chromeId: 99, createdAt: 1, updatedAt: 1 };
    await extension.write('local', { rules_v2: [...(rules_v2 as unknown[]), stored] });
    await extension.restart();
    await expect.poll(() => extension.header(`http://${host}`)).toBeNull();
    expect(await extension.header(`http://127.0.0.1:${echoPort}`)).toBeNull();
    const { apply_error_v2 } = await extension.read('local', ['apply_error_v2']);
    expect(apply_error_v2).toMatchObject({ ruleId: 'bad', message: expect.any(String) });
  });

  await test.step('without it, the good rule applies again and the error clears', async () => {
    await extension.send({ type: 'DELETE_RULE', data: { id: 'bad' } });
    await expect.poll(() => extension.header(`http://${host}`)).toBe('Bearer good-token');
    expect(await extension.read('local', ['apply_error_v2'])).toEqual({ apply_error_v2: null });
  });
});

// Chrome caps a regex's size, and an exact site goes to Chrome as a regex: one with a long path is
// refused when it's saved, not when Chrome refuses the whole set.
test('an exact site whose path is too long for Chrome is refused at save', async ({
  extension,
  echoPort,
}) => {
  const host = `localhost:${echoPort}`;
  await extension.add(rule('good', host, 'good-token'));
  const long = {
    ...rule('long', `${host}/${'a'.repeat(300)}`, 'long-token'),
    exact: true as const,
  };

  expect(await extension.add(long)).toMatchObject({
    success: false,
    error: expect.stringContaining('too long'),
  });
  expect(await extension.add({ ...long, path: '/short' })).toMatchObject({ success: true });
  await expect.poll(() => extension.header(`http://${host}`, '/short')).toBe('Bearer long-token');
  const { apply_error_v2 } = await extension.read('local', ['apply_error_v2']);
  expect(apply_error_v2 ?? null).toBeNull(); // Chrome never refused the rules
});
