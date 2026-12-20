import { expect, it } from 'vitest';
import { requireLists } from './responseShape';

it('rejects a changed API response instead of showing an empty financial view', () => {
  expect(() => requireLists({ invoices: null }, 'source records', ['invoices'])).toThrow('unexpected source records response');
  expect(requireLists({ invoices: [] }, 'source records', ['invoices'])).toEqual({ invoices: [] });
});
