import { expect, test } from 'vitest';

import { greet } from '../src/greet';

test('greets by name', () => {
  expect(greet('World')).toBe('Hello, World!');
});
