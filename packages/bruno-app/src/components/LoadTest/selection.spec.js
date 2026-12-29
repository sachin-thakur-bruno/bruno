import { excludedOf, includedOf, toClassic } from './selection';

const all = [
  { uid: 'login', name: 'Login', folderPath: 'Auth' },
  { uid: 'add', name: 'Add to cart', folderPath: 'Cart' },
  { uid: 'pay', name: 'Pay', folderPath: 'Checkout' },
  { uid: 'health', name: 'Health', folderPath: '' }
];
const uids = (requests) => requests.map((request) => request.uid);

describe('request selection', () => {
  it('runs every request except the ones left out, in the saved order', () => {
    const selection = { excludedItemUids: ['add'], order: ['pay'] };
    expect(uids(includedOf(selection, all))).toEqual(['pay', 'login', 'health']);
  });

  it('reads setups that picked folders and single requests, and turns them into exclusions', () => {
    const picked = { folders: ['Checkout'], itemUids: ['login'], excludedItemUids: [], order: [] };
    expect(uids(includedOf(picked, all))).toEqual(['login', 'pay']);
    const classic = toClassic(picked, all);
    expect(classic.folders).toBeUndefined();
    expect([...excludedOf(classic, all)].sort()).toEqual(['add', 'health']);
    expect(uids(includedOf(classic, all))).toEqual(['login', 'pay']);
  });
});
