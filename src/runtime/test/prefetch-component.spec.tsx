import {
  flushAll,
  flushLoadModule,
  getHostRef,
  prefetchComponent,
  registerInstance,
  registerModule,
  win,
} from '@platform';

import { CMP_FLAGS, HOST_FLAGS } from '../../utils';
import { bootstrapLazy } from '../bootstrap-lazy';

describe('prefetchComponent', () => {
  it('still loads on connection after a failed prefetch', async () => {
    const bundleId = 'prefetch-failure-bundle';
    const tagName = 'prefetch-failure-cmp';
    bootstrapLazy([[bundleId, [[0, tagName, {}]]]]);

    const prefetch = prefetchComponent(tagName);
    await flushLoadModule(bundleId);
    await flushAll().catch(() => {});
    await prefetch;

    class PrefetchFailureCmp {
      constructor(hostRef: any) {
        registerInstance(this, hostRef);
      }
      render() {
        return null;
      }
    }
    registerModule(bundleId, PrefetchFailureCmp as any);

    const elm = win.document.createElement(tagName);
    win.document.body.appendChild(elm);
    await flushLoadModule(bundleId);
    await flushAll().catch(() => {});

    expect(getHostRef(elm)?.$lazyInstance$).toBeInstanceOf(PrefetchFailureCmp);
  });

  it('shares the retry budget across elements with the same tag', async () => {
    const bundleId = 'prefetch-shared-retry-bundle';
    const tagName = 'prefetch-shared-retry-cmp';
    const timeoutSpy = jest.spyOn(global, 'setTimeout').mockImplementation(((cb: () => void) => {
      cb();
      return 0 as any;
    }) as any);

    try {
      bootstrapLazy([[bundleId, [[0, tagName, {}]]]]);

      const first = win.document.createElement(tagName);
      win.document.body.appendChild(first);
      await flushLoadModule(bundleId);
      await flushAll().catch(() => {});
      first.remove();

      const second = win.document.createElement(tagName);
      win.document.body.appendChild(second);
      await flushLoadModule(bundleId);
      await flushAll().catch(() => {});

      expect((getHostRef(second)?.$flags$ ?? 0) & HOST_FLAGS.hasFailedLoad).toBe(HOST_FLAGS.hasFailedLoad);

      second.remove();
      win.document.body.appendChild(second);
      await flushLoadModule(bundleId);
      await flushAll().catch(() => {});

      expect((getHostRef(second)?.$flags$ ?? 0) & HOST_FLAGS.hasFailedLoad).toBe(0);
    } finally {
      timeoutSpy.mockRestore();
    }
  });

  it('defers connectedCallback until the first render when prefetch and connection race', async () => {
    const bundleId = 'prefetch-slot-bundle';
    const tagName = 'prefetch-slot-cmp';
    const calls: string[] = [];

    class PrefetchSlotCmp {
      constructor(hostRef: any) {
        registerInstance(this, hostRef);
      }
      connectedCallback() {
        calls.push('connected');
      }
      componentWillLoad() {
        calls.push('componentWillLoad');
      }
      render() {
        calls.push('render');
        return null;
      }
    }

    registerModule(bundleId, PrefetchSlotCmp as any);
    bootstrapLazy([[bundleId, [[CMP_FLAGS.hasSlotRelocation, tagName, {}]]]]);

    const prefetch = prefetchComponent(tagName);
    const elm = win.document.createElement(tagName);
    win.document.body.appendChild(elm);

    await flushLoadModule(bundleId);
    await flushAll();
    await prefetch;

    expect(calls).toEqual(['connected', 'componentWillLoad', 'render']);
  });

  it('reuses a prefetched constructor without fetching again on connection', async () => {
    const bundleId = 'prefetch-hit-bundle';
    const tagName = 'prefetch-hit-cmp';

    class PrefetchHitCmp {
      constructor(hostRef: any) {
        registerInstance(this, hostRef);
      }
      render() {
        return null;
      }
    }

    registerModule(bundleId, PrefetchHitCmp as any);
    bootstrapLazy([[bundleId, [[0, tagName, {}]]]]);

    const prefetch = prefetchComponent(tagName);
    await flushLoadModule(bundleId);
    await flushAll();
    await prefetch;

    const elm = win.document.createElement(tagName);
    win.document.body.appendChild(elm);
    await flushAll();

    expect(getHostRef(elm)?.$lazyInstance$).toBeInstanceOf(PrefetchHitCmp);
  });
});
