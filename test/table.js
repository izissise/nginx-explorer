// The tests are in table_tests(), called once main.js is loaded: in a browser
// by the bootstrap at the end of this file (qunit.html), without a browser by
// test/qunit.bats (node)

var g_this_script = 'inside_test';

function table_tests() {
    QUnit.module('table', function() {
        QUnit.test('create', function(assert) {
            var t = table(["A", "B"], [
                el('tr', {}, [el('td', { innerText: "1" }), el('td', { innerText: "2" })]),
                el('tr', {}, [el('td', { innerText: "3" }), el('td', { innerText: "4" })]),
            ]);
            assert.equal(2, t.childElementCount); // thead and tbody
            var thead = t.childNodes[0];
            assert.equal(thead.childNodes[0].innerText, "A");
            assert.equal(thead.childNodes[1].innerText, "B");
            var tbody = t.childNodes[1];
            assert.equal(tbody.childNodes[0].childNodes[0].innerText, "1");
            assert.equal(tbody.childNodes[0].childNodes[1].innerText, "2");
            assert.equal(tbody.childNodes[1].childNodes[0].innerText, "3");
            assert.equal(tbody.childNodes[1].childNodes[1].innerText, "4");
        });

        QUnit.test('format_name: any name can be opened', function(assert) {
            const href = (link) => format_name(link, link).childNodes[0].href;
            assert.ok(href('Mission: 100% #1, what?/').endsWith('Mission%3A%20100%25%20%231%2C%20what%3F/'));
        });

        QUnit.test('insert_accesses', function(assert) {
            var a = insert_accesses(["/"], "/");
            assert.equal(a, true);
            var a = insert_accesses(["/aaaa"], "/aaaa");
            assert.equal(a, true);
            var a = insert_accesses(["/aaa", "/kl"], "/aaa");
            assert.equal(a, true);
            var a = insert_accesses(["/___ngxp/upload"], "/");
            assert.equal(false, a);
            var a = insert_accesses([""], "/");
            assert.equal(false, a);
            var a = insert_accesses(["/___ngxp/asd", "/___ngxp/upload"], "/");
            assert.equal(false, a);
            var a = insert_accesses([], "/");
            assert.equal(false, a);
            var a = insert_accesses(["/a", "/b/c"], "/");
            assert.equal('/a\n/b/c\n', a.innerText);
        });
    });

    QUnit.module('live_reload', function() {
        // the dev server gives these versions of a file, then stops; `next` is what the page would do a second later
        const check = async (answers) => {
            const { fetch, setTimeout, reload_page } = globalThis;
            let reloads = 0, next;
            globalThis.reload_page = () => { reloads++; };
            globalThis.setTimeout = (callback, ms, ...args) => { next = () => callback(...args); };
            globalThis.fetch = async () => { const tag = answers.shift(); if (!tag) { throw new Error('restarting'); } return { ok: true, headers: { get: () => tag } }; };
            try {
                for (next = () => live_reload(['main.js']); answers.length;) { await next(); }
            } finally { Object.assign(globalThis, { fetch, setTimeout, reload_page }); }
            return reloads;
        };
        QUnit.test('only when a file changes', async function(assert) {
            assert.equal(await check(['a', 'a', 'a']), 0);
            assert.equal(await check(['a', 'a', 'b', 'b']), 1);
            assert.equal(await check(['a', undefined, 'a']), 0, 'the server restarted');
            assert.equal(await check(['a', undefined, 'b']), 1, 'and with another file');
        });
    });

    // in a browser: in a window of its own, with main.css
    QUnit.module('main.css', function() {
        const test = QUnit[document.body ? 'test' : 'skip'];
        const box = (element) => element.getBoundingClientRect();
        const opened = async (width) => {
            const frame = el('iframe', { srcdoc: '<!DOCTYPE html><link rel="stylesheet" href="main.css">' }, [], { style: 'width: {0}px; height: 600px'.format(width) });
            const is_loaded = new Promise((resolve) => { frame.onload = resolve; });
            dom('#qunit-fixture')[0].append(frame);
            await is_loaded;
            return { page: frame.contentDocument };
        };
        test('the bar of the player has two lines, whatever its buttons', async function(assert) {
            const { page } = await opened(1100), { element, title, buttons, time, progress } = film_bar('a.mkv');
            page.body.append(el('div', { className: 'screen' }, [element]));
            for (buttons.innerText = ''; buttons.children.length < 6; buttons.append(el('input', { type: 'button', value: '🎞️' }))) {
                assert.ok(box(time).top >= box(title).bottom && box(progress).width > 400 && box(buttons).top < box(title).bottom, buttons.children.length + ' buttons');
            }
        });
    });
}

if (typeof window !== 'undefined') {
    window.dyn_scripts[document.currentScript.src] = dynamic_script_load([base + 'main.js']).then(table_tests);
}
