jest.mock('expo-web-browser', () => ({}));
jest.mock('../../google/auth', () => ({}));
jest.mock('../../config', () => ({ googleConfig: {} }));
import { parsePickedUrl } from '../../google/picker';

it('reads picked ids from the redirect and ignores anything else', () => {
  expect(parsePickedUrl('spendscope://picked#ids=1AbcDEFghij_klmnop%2C2ZyxWVUtsrq-ponml')).toEqual(['1AbcDEFghij_klmnop', '2ZyxWVUtsrq-ponml']);
  expect(parsePickedUrl('spendscope://picked#cancelled=1')).toEqual([]);
  expect(parsePickedUrl('spendscope://picked#ids=../../etc,short')).toEqual([]);
});
