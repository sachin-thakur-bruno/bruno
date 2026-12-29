/**
 * Which requests a load test runs.
 *
 * A load test runs every request in the collection except `excludedItemUids`, in
 * `order` (uids not listed follow in collection order). Setups saved by an earlier
 * version may instead list linked `folders` and single `itemUids`; `toClassic`
 * turns those into the exclusion form on the first edit.
 *
 * Requests carry `folderPath` ('' for requests at the collection root).
 */

// The saved order first, then any requests it doesn't mention, in collection order.
export const applyOrder = (requests, order = []) => {
  const byUid = new Map(requests.map((item) => [item.uid, item]));
  const ordered = order.map((uid) => byUid.get(uid)).filter(Boolean);
  const listed = new Set(ordered.map((item) => item.uid));
  return [...ordered, ...requests.filter((item) => !listed.has(item.uid))];
};

const isPicked = (selection) => Array.isArray(selection.folders) || Array.isArray(selection.itemUids);

// Uids the selection leaves out (for older picked setups: everything not picked).
export const excludedOf = (selection, allRequests) => {
  const excluded = new Set(selection.excludedItemUids || []);
  if (isPicked(selection)) {
    const folders = new Set(selection.folders || []);
    const items = new Set(selection.itemUids || []);
    allRequests.forEach((request) => {
      if (!folders.has(request.folderPath) && !items.has(request.uid)) excluded.add(request.uid);
    });
  }
  return excluded;
};

// Every request in run order, and the ones the selection runs.
export const orderedOf = (selection, allRequests) => applyOrder(allRequests, selection.order);
export const includedOf = (selection, allRequests) => {
  const excluded = excludedOf(selection, allRequests);
  return orderedOf(selection, allRequests).filter((request) => !excluded.has(request.uid));
};

// The exclusion form of a selection, ready to edit.
export const toClassic = (selection, allRequests) => {
  const rest = { ...selection };
  delete rest.folders;
  delete rest.itemUids;
  return { ...rest, excludedItemUids: [...excludedOf(selection, allRequests)] };
};

// "uses Auth, Cart, Checkout": the folders its requests come from.
