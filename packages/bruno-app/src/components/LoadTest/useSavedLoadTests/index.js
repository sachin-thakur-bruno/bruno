import { useEffect } from 'react';
import { useDispatch } from 'react-redux';
import { listSavedLoadTests } from 'providers/ReduxStore/slices/load-tests-actions';

/**
 * Reads the collection's saved load tests (load-tests/*.load.yml) when the
 * Load Test tab opens, and again if the collection moves.
 */
const useSavedLoadTests = (collection) => {
  const dispatch = useDispatch();
  useEffect(() => {
    if (!collection?.pathname || !window.ipcRenderer?.invoke) return;
    dispatch(listSavedLoadTests({ collectionUid: collection.uid })).catch(() => {});
  }, [dispatch, collection?.uid, collection?.pathname]);
};

export default useSavedLoadTests;
