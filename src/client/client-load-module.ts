import { BUILD } from '@app-data';

import type * as d from '../declarations';
import { getLoadRetryCount, incrementLoadRetryCount, resetLoadRetryCount } from '../runtime/lazy-load-state';
import { consoleDevError, consoleError } from './client-log';

export const cmpModules = /*@__PURE__*/ new Map<string, { [exportName: string]: d.ComponentConstructor }>();

/**
 * In-flight imports, keyed by bundle ID. Concurrent requests for the same
 * bundle share one dynamic import instead of fetching the same package twice.
 */
const moduleLoadPromises = /*@__PURE__*/ new Map<string, Promise<d.ComponentConstructor | undefined>>();

/**
 * We need to separate out this prefix so that Esbuild doesn't try to resolve
 * the below, but instead retains a dynamic `import()` statement in the
 * emitted code.
 *
 * See here for details https://esbuild.github.io/api/#non-analyzable-imports
 *
 * We need to do this in order to prevent Esbuild from analyzing / transforming
 * the input. However some _other_ bundlers will _not_ work with such an import
 * if it _lacks_ a leading `"./"`, so we thus we have to do a little dance
 * where here in the source code it must be like this, so that an undesirable
 * transformation that Esbuild would otherwise carry out doesn't occur, but we
 * actually need to then manually edit the bundled Esbuild code later on to fix
 * that. We do this with plugins in the Esbuild and Rollup bundles which
 * include this file.
 */
const MODULE_IMPORT_PREFIX = './';

export const loadModule = (
  cmpMeta: d.ComponentRuntimeMeta,
  hostRef: d.HostRef,
  hmrVersionId?: string,
  retryCount?: number,
): Promise<d.ComponentConstructor | undefined> | d.ComponentConstructor | undefined => {
  // loadModuleImport
  const exportName = cmpMeta.$tagName$.replace(/-/g, '_');
  const bundleId = cmpMeta.$lazyBundleId$;
  if (BUILD.isDev && typeof bundleId !== 'string') {
    consoleDevError(
      `Trying to lazily load component <${cmpMeta.$tagName$}> with style mode "${hostRef.$modeName$}", but it does not exist.`,
    );
    return undefined;
  } else if (!bundleId) {
    return undefined;
  }
  const module = !BUILD.hotModuleReplacement ? cmpModules.get(bundleId) : false;
  if (module) {
    return module[exportName];
  }
  const existingLoad = !BUILD.hotModuleReplacement ? moduleLoadPromises.get(bundleId) : undefined;
  if (existingLoad) {
    return existingLoad;
  }
  // When called by the runtime, the retry count is provided from the runtime's
  // shared bookkeeping. Direct callers fall back to the same shared map.
  const loadRetryCount = retryCount ?? getLoadRetryCount(bundleId);
  const cacheBustParams = [
    loadRetryCount > 0 ? `s-retry=${loadRetryCount}` : '',
    BUILD.hotModuleReplacement && hmrVersionId ? `s-hmr=${hmrVersionId}` : '',
  ]
    .filter(Boolean)
    .join('&');
  /*!__STENCIL_STATIC_IMPORT_SWITCH__*/
  const loadPromise = import(
    /* @vite-ignore */
    /* turbopackIgnore: true */
    /* webpackInclude: /\.entry\.js$/ */
    /* webpackExclude: /\.system\.entry\.js$/ */
    /* webpackMode: "lazy" */
    `${MODULE_IMPORT_PREFIX}${bundleId}.entry.js${cacheBustParams ? '?' + cacheBustParams : ''}`
  ).then(
    (importedModule) => {
      if (!BUILD.hotModuleReplacement) {
        resetLoadRetryCount(bundleId);
        cmpModules.set(bundleId, importedModule);
        moduleLoadPromises.delete(bundleId);
      }
      return importedModule[exportName];
    },
    (e: Error): undefined => {
      moduleLoadPromises.delete(bundleId);
      if (retryCount === undefined) {
        incrementLoadRetryCount(bundleId);
      }
      consoleError(e, hostRef.$hostElement$);
      return undefined;
    },
  );
  if (!BUILD.hotModuleReplacement) {
    moduleLoadPromises.set(bundleId, loadPromise);
  }
  return loadPromise;
};
