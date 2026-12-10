import { BUILD } from '@app-data';

import type * as d from '../declarations';

interface LazyLoadState {
  cmpMetaMap: Map<string, d.ComponentRuntimeMeta>;
  loadedConstructors: Map<string, d.ComponentConstructor>;
  moduleLoadPromises: Map<string, Promise<d.ComponentConstructor | undefined>>;
  failedLoadAttempts: Map<string, number>;
}

/**
 * In the test runtime the client code can be present more than once (for
 * example, a bundled testing platform alongside source modules). Keep the
 * maps on a well-known global there so every copy observes the same
 * bookkeeping. Production builds use local maps so separate component
 * libraries never share bundle IDs or tag metadata accidentally.
 */
const isTestRuntime =
  BUILD.isTesting ||
  (typeof process !== 'undefined' && (process.env?.NODE_ENV === 'test' || process.env?.JEST_WORKER_ID != null));
const lazyLoadState: LazyLoadState = isTestRuntime
  ? (globalThis as any)[Symbol.for('stencil.lazyLoadState')] ??
    ((globalThis as any)[Symbol.for('stencil.lazyLoadState')] = {
      cmpMetaMap: /*@__PURE__*/ new Map(),
      loadedConstructors: /*@__PURE__*/ new Map(),
      moduleLoadPromises: /*@__PURE__*/ new Map(),
      failedLoadAttempts: /*@__PURE__*/ new Map(),
    })
  : {
      cmpMetaMap: /*@__PURE__*/ new Map(),
      loadedConstructors: /*@__PURE__*/ new Map(),
      moduleLoadPromises: /*@__PURE__*/ new Map(),
      failedLoadAttempts: /*@__PURE__*/ new Map(),
    };

/**
 * Runtime metadata for lazy-loaded components, keyed by the tag name exposed
 * to the browser (i.e. after any tag transformation).
 */
export const cmpMetaMap = lazyLoadState.cmpMetaMap;

/**
 * Constructors that have already been fetched, keyed by their lazy bundle ID.
 * Keeping this around lets a later element connection take the synchronous
 * code path without issuing another dynamic import.
 */
export const loadedConstructors = lazyLoadState.loadedConstructors;

/**
 * In-flight constructor requests, keyed by lazy bundle ID. Prefetch and an
 * element connection that happen at roughly the same time share this promise,
 * so only one request is made for a bundle.
 */
export const moduleLoadPromises = lazyLoadState.moduleLoadPromises;

/**
 * Failed load attempts keyed by lazy bundle ID. This is the single source of
 * truth for both the retry limit and the cache-busting query parameter.
 */
export const failedLoadAttempts = lazyLoadState.failedLoadAttempts;

export const getLoadRetryCount = (bundleKey: string) => failedLoadAttempts.get(bundleKey) ?? 0;

export const incrementLoadRetryCount = (bundleKey: string) => {
  const retryCount = getLoadRetryCount(bundleKey) + 1;
  failedLoadAttempts.set(bundleKey, retryCount);
  return retryCount;
};

export const resetLoadRetryCount = (bundleKey: string) => {
  failedLoadAttempts.delete(bundleKey);
};

export const getLoadedConstructor = (bundleKey: string) => loadedConstructors.get(bundleKey);

export const setLoadedConstructor = (bundleKey: string, Cstr: d.ComponentConstructor) => {
  loadedConstructors.set(bundleKey, Cstr);
};

export const getModuleLoadPromise = (bundleKey: string) => moduleLoadPromises.get(bundleKey);

export const setModuleLoadPromise = (bundleKey: string, loadPromise: Promise<d.ComponentConstructor | undefined>) => {
  moduleLoadPromises.set(bundleKey, loadPromise);
};

export const deleteModuleLoadPromise = (bundleKey: string) => {
  moduleLoadPromises.delete(bundleKey);
};

/**
 * Clears all lazy-load bookkeeping. Used by the testing platform between
 * tests so cached modules from one spec do not leak into the next.
 */
export const resetLazyLoadState = () => {
  cmpMetaMap.clear();
  loadedConstructors.clear();
  moduleLoadPromises.clear();
  failedLoadAttempts.clear();
};
