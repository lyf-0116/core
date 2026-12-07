/**
 * @vitest-environment jsdom
 */

import {
  Teleport as TestTeleport,
  nodeOps,
  serializeInner,
  h as testH,
  render as testRender,
} from '@vue/runtime-test'
import {
  Teleport,
  createApp,
  createSSRApp,
  defineAsyncComponent,
  defineComponent,
  h,
  nextTick,
  reactive,
  ref,
} from 'vue'
import { type SSRContext, renderToString } from '@vue/server-renderer'

function orderIds(layer: ParentNode): string[] {
  return Array.from(layer.querySelectorAll(':scope > [data-testid]')).map(
    node => (node as HTMLElement).dataset.testid!,
  )
}

function testElementById(target: any, id: string): any {
  return target.children.find(
    (node: any) => node.type === 'element' && node.props['data-testid'] === id,
  )
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('teleport ordering within the same target', () => {
  describe('runtime renderer (serialized node order)', () => {
    test('reopens an earlier teleport in its authored slot and keeps survivor nodes', () => {
      const target = nodeOps.createElement('div')
      const root = nodeOps.createElement('div')
      const overlay = (id: string, label: string) =>
        testH(
          TestTeleport,
          { to: target },
          testH('div', { 'data-testid': id }, label),
        )

      testRender(
        testH('div', [overlay('a', 'A'), overlay('b', 'B'), overlay('c', 'C')]),
        root,
      )
      expect(serializeInner(target)).toBe(
        `<div data-testid="a">A</div><div data-testid="b">B</div><div data-testid="c">C</div>`,
      )

      const nodeA = testElementById(target, 'a')
      const nodeC = testElementById(target, 'c')

      // close the middle overlay
      testRender(
        testH('div', [overlay('a', 'A'), null, overlay('c', 'C')]),
        root,
      )
      expect(serializeInner(target)).toBe(
        `<div data-testid="a">A</div><div data-testid="c">C</div>`,
      )

      // reopen it: it must return to the middle authored slot, not append
      testRender(
        testH('div', [overlay('a', 'A'), overlay('b', 'B'), overlay('c', 'C')]),
        root,
      )
      expect(serializeInner(target)).toBe(
        `<div data-testid="a">A</div><div data-testid="b">B</div><div data-testid="c">C</div>`,
      )

      // closing/opening one overlay never recreates the surviving blocks
      expect(testElementById(target, 'a')).toBe(nodeA)
      expect(testElementById(target, 'c')).toBe(nodeC)

      // close and reopen the first overlay as well
      testRender(
        testH('div', [null, overlay('b', 'B'), overlay('c', 'C')]),
        root,
      )
      expect(serializeInner(target)).toBe(
        `<div data-testid="b">B</div><div data-testid="c">C</div>`,
      )
      testRender(
        testH('div', [overlay('a', 'A'), overlay('b', 'B'), overlay('c', 'C')]),
        root,
      )
      expect(serializeInner(target)).toBe(
        `<div data-testid="a">A</div><div data-testid="b">B</div><div data-testid="c">C</div>`,
      )
    })

    test('repeated close/open cycles never reshuffle the authored order', () => {
      const target = nodeOps.createElement('div')
      const root = nodeOps.createElement('div')
      const overlay = (id: string) =>
        testH(
          TestTeleport,
          { to: target },
          testH('div', { 'data-testid': id }, id),
        )
      const renderOrder = (ids: (string | null)[]) =>
        testRender(
          testH(
            'div',
            ids.map(id => (id ? overlay(id) : null)),
          ),
          root,
        )

      renderOrder(['a', 'b', 'c'])
      for (let cycle = 0; cycle < 5; cycle++) {
        renderOrder(['a', null, 'c'])
        renderOrder(['a', 'b', 'c'])
        expect(serializeInner(target)).toBe(
          `<div data-testid="a">a</div><div data-testid="b">b</div><div data-testid="c">c</div>`,
        )
      }
    })

    test('keyed reorder of teleports re-sorts target blocks and reuses nodes', () => {
      const target = nodeOps.createElement('div')
      const root = nodeOps.createElement('div')
      const ids = ['a', 'b', 'c']
      const renderOrder = (order: string[]) =>
        testRender(
          testH(
            'div',
            order.map(id =>
              testH(
                TestTeleport,
                { key: id, to: target },
                testH('div', { 'data-testid': id }, id),
              ),
            ),
          ),
          root,
        )

      renderOrder(ids)
      const before = {
        a: testElementById(target, 'a'),
        b: testElementById(target, 'b'),
        c: testElementById(target, 'c'),
      }

      renderOrder(['c', 'a', 'b'])
      expect(serializeInner(target)).toBe(
        `<div data-testid="c">c</div><div data-testid="a">a</div><div data-testid="b">b</div>`,
      )
      // the reorder moves the existing blocks instead of recreating them
      expect(testElementById(target, 'a')).toBe(before.a)
      expect(testElementById(target, 'b')).toBe(before.b)
      expect(testElementById(target, 'c')).toBe(before.c)
    })
  })

  describe('DOM app', () => {
    function setupLayerPage() {
      document.body.innerHTML = `<div id="app"></div><div id="layer"></div>`
      return document.getElementById('layer') as HTMLElement
    }

    test('notification and confirm from different parents keep authored order after a tab-style remount', async () => {
      const layer = setupLayerPage()
      const notificationOpen = ref(true)
      const confirmOpen = ref(true)
      const notificationClicks = ref(0)

      const Notification = defineComponent({
        setup() {
          return () =>
            notificationOpen.value
              ? h(
                  Teleport,
                  { to: '#layer' },
                  h(
                    'div',
                    {
                      class: 'overlay notification',
                      'data-testid': 'notification',
                    },
                    [
                      h(
                        'button',
                        {
                          'data-testid': 'notification-action',
                          onClick: () => notificationClicks.value++,
                        },
                        '通知',
                      ),
                    ],
                  ),
                )
              : null
        },
      })
      const Confirm = defineComponent({
        setup() {
          return () =>
            confirmOpen.value
              ? h(
                  Teleport,
                  { to: '#layer' },
                  h(
                    'div',
                    { class: 'overlay confirm', 'data-testid': 'confirm' },
                    '确认框',
                  ),
                )
              : null
        },
      })
      const App = defineComponent({
        render: () =>
          h('div', { id: 'sidebar' }, [h(Notification), h(Confirm)]),
      })

      createApp(App).mount('#app')
      await nextTick()

      expect(orderIds(layer)).toEqual(['notification', 'confirm'])
      const confirmNode = layer.querySelector('[data-testid="confirm"]')

      // switch tab away and back: the notification teleport unmounts and remounts
      notificationOpen.value = false
      await nextTick()
      expect(orderIds(layer)).toEqual(['confirm'])

      notificationOpen.value = true
      await nextTick()
      expect(orderIds(layer)).toEqual(['notification', 'confirm'])

      // the other overlay's node is never moved or replaced
      expect(layer.querySelector('[data-testid="confirm"]')).toBe(confirmNode)

      // the reopened notification's action stays wired and clickable
      const action = layer.querySelector(
        '[data-testid="notification-action"]',
      ) as HTMLButtonElement
      action.click()
      await nextTick()
      expect(notificationClicks.value).toBe(1)
    })

    test('order is authored order regardless of opening timing and stable while toggling', async () => {
      const layer = setupLayerPage()
      const open = reactive<Record<string, boolean>>({
        a: false,
        b: false,
        c: false,
      })
      const Overlay = defineComponent({
        props: { id: { type: String, required: true } },
        setup(props) {
          return () =>
            open[props.id]
              ? h(
                  Teleport,
                  { to: '#layer' },
                  h('div', { 'data-testid': props.id }, props.id),
                )
              : null
        },
      })
      const App = defineComponent({
        render: () =>
          h('div', [
            h(Overlay, { id: 'a' }),
            h(Overlay, { id: 'b' }),
            h(Overlay, { id: 'c' }),
          ]),
      })

      createApp(App).mount('#app')
      await nextTick()

      // open in the opposite order of the written template
      open.c = true
      await nextTick()
      open.a = true
      await nextTick()
      open.b = true
      await nextTick()
      expect(orderIds(layer)).toEqual(['a', 'b', 'c'])

      const cNode = layer.querySelector('[data-testid="c"]')

      open.b = false
      await nextTick()
      expect(orderIds(layer)).toEqual(['a', 'c'])

      open.b = true
      await nextTick()
      expect(orderIds(layer)).toEqual(['a', 'b', 'c'])
      expect(layer.querySelector('[data-testid="c"]')).toBe(cNode)

      for (let i = 0; i < 3; i++) {
        open.a = false
        await nextTick()
        open.a = true
        await nextTick()
        expect(orderIds(layer)).toEqual(['a', 'b', 'c'])
      }
    })

    test('a teleport in a lazily loaded branch takes its authored slot when it mounts late', async () => {
      const layer = setupLayerPage()
      let resolveLoader!: (component: any) => void
      const LazyOverlayContent = defineComponent({
        setup() {
          return () =>
            h(
              Teleport,
              { to: '#layer' },
              h('div', { 'data-testid': 'lazy' }, 'lazy overlay'),
            )
        },
      })
      const LazyOverlay = defineAsyncComponent(
        () =>
          new Promise(resolve => {
            resolveLoader = resolve
          }),
      )
      const ConfirmOverlay = defineComponent({
        setup() {
          return () =>
            h(
              Teleport,
              { to: '#layer' },
              h('div', { 'data-testid': 'confirm' }, 'confirm'),
            )
        },
      })
      const App = defineComponent({
        render: () => h('div', [h(LazyOverlay), h(ConfirmOverlay)]),
      })

      createApp(App).mount('#app')
      await nextTick()
      expect(orderIds(layer)).toEqual(['confirm'])

      resolveLoader(LazyOverlayContent)
      await new Promise(resolve => setTimeout(resolve, 0))
      await nextTick()
      await nextTick()

      expect(orderIds(layer)).toEqual(['lazy', 'confirm'])
    })

    test('keyed reorder moves existing overlay nodes while preserving focus and listeners', async () => {
      const layer = setupLayerPage()
      const order = ref(['a', 'b'])
      const clicks = ref(0)
      const Overlay = defineComponent({
        props: { id: { type: String, required: true } },
        setup(props) {
          return () =>
            h(
              Teleport,
              { to: '#layer' },
              h('div', { 'data-testid': props.id }, [
                props.id === 'a'
                  ? h('input', {
                      'data-testid': 'focus-input',
                      defaultValue: 'keep-me',
                      onInput: (event: Event) => {
                        ;(event.target as HTMLInputElement).value
                      },
                    })
                  : h(
                      'button',
                      {
                        'data-testid': `btn-${props.id}`,
                        onClick: () => clicks.value++,
                      },
                      `button-${props.id}`,
                    ),
              ]),
            )
        },
      })
      const App = defineComponent({
        render: () =>
          h(
            'div',
            order.value.map(id => h(Overlay, { key: id, id })),
          ),
      })

      createApp(App).mount('#app')
      await nextTick()
      expect(orderIds(layer)).toEqual(['a', 'b'])

      const input = layer.querySelector(
        '[data-testid="focus-input"]',
      ) as HTMLInputElement
      input.focus()
      input.setSelectionRange(2, 5)
      expect(document.activeElement).toBe(input)

      const buttonB = layer.querySelector(
        '[data-testid="btn-b"]',
      ) as HTMLButtonElement
      const overlayB = layer.querySelector('[data-testid="b"]')

      order.value = ['b', 'a']
      await nextTick()
      expect(orderIds(layer)).toEqual(['b', 'a'])

      // the same nodes are moved, not recreated
      expect(layer.querySelector('[data-testid="focus-input"]')).toBe(input)
      expect(layer.querySelector('[data-testid="b"]')).toBe(overlayB)
      expect(document.activeElement).toBe(input)
      expect(input.selectionStart).toBe(2)

      buttonB.click()
      await nextTick()
      expect(clicks.value).toBe(1)
    })
  })

  describe('SSR + hydration', () => {
    test('adopts the SSR layer order in place and keeps the original nodes alive', async () => {
      const message = ref('foo')
      const showMiddle = ref(false)
      const clicks = ref(0)

      const App = defineComponent({
        setup() {
          return () =>
            h('div', [
              h(
                Teleport,
                { to: '#layer' },
                h('div', { 'data-testid': 'first' }, [
                  h('span', message.value),
                  h('input', {
                    'data-testid': 'ssr-input',
                    defaultValue: message.value,
                  }),
                ]),
              ),
              showMiddle.value
                ? h(
                    Teleport,
                    { to: '#layer' },
                    h('div', { 'data-testid': 'middle' }, 'middle'),
                  )
                : null,
              h(
                Teleport,
                { to: '#layer' },
                h(
                  'div',
                  {
                    'data-testid': 'last',
                    onClick: () => clicks.value++,
                  },
                  'last',
                ),
              ),
            ])
        },
      })

      const ctx: SSRContext = {}
      const mainHtml = await renderToString(h(App), ctx)
      const layerHtml = ctx.teleports!['#layer']
      document.body.innerHTML = `<div id="app">${mainHtml}</div><div id="layer">${layerHtml}</div>`

      const layer = document.getElementById('layer')!
      const ssrFirst = layer.querySelector('[data-testid="first"]')
      const ssrInput = layer.querySelector('[data-testid="ssr-input"]')
      const ssrLast = layer.querySelector('[data-testid="last"]')

      createSSRApp(App).mount('#app')
      await nextTick()

      expect(orderIds(layer)).toEqual(['first', 'last'])
      // hydration adopts the exact server-rendered nodes instead of reinserting
      expect(layer.querySelector('[data-testid="first"]')).toBe(ssrFirst)
      expect(layer.querySelector('[data-testid="ssr-input"]')).toBe(ssrInput)
      expect(layer.querySelector('[data-testid="last"]')).toBe(ssrLast)

      // events are attached to the original nodes
      ;(ssrLast as HTMLElement).click()
      await nextTick()
      expect(clicks.value).toBe(1)

      // a later overlay authored between the two is inserted in its slot
      showMiddle.value = true
      await nextTick()
      expect(orderIds(layer)).toEqual(['first', 'middle', 'last'])
      expect(layer.querySelector('[data-testid="first"]')).toBe(ssrFirst)
      expect(layer.querySelector('[data-testid="last"]')).toBe(ssrLast)

      // a content update keeps the adopted nodes and the order
      message.value = 'bar'
      await nextTick()
      expect(orderIds(layer)).toEqual(['first', 'middle', 'last'])
      expect(layer.querySelector('[data-testid="first"]')).toBe(ssrFirst)
      expect(layer.textContent).toContain('bar')
    })
  })
})
