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

    // in a browser: the list in a window of its own, with main.css
    QUnit.module('main.css', function() {
        const test = QUnit[document.body ? 'test' : 'skip'], LONG = ' a name much too long for its column'.repeat(8);
        const FILMS = ['A 1080p NF WEB-DL.mkv', 'B' + LONG + '.mp4', 'C' + LONG.replace(/ /g, '') + '.avi'], LINKS = [...FILMS, 'song' + LONG + '.mp3', 'text' + LONG + '.txt', 'short.txt', 'folder' + LONG + '/'];
        const FACTS = { pixels: '1080p', video: 'H.265', sound: ['E-AC-3 5.1', 'AAC 2.0'], languages: ['fr', 'en'], subtitles: ['fr', 'en', 'de', 'es', 'it', 'ja'], source: 'NF WEB-DL' };
        const box = (element) => element.getBoundingClientRect();
        const opened = async (width, style = '', is_tv = false) => {
            const frame = el('iframe', { srcdoc: '<!DOCTYPE html><link rel="stylesheet" href="main.css">' }, [], { style: 'width: {0}px; height: 600px'.format(width) }), real = is_tv_page;
            const rows = LINKS.map((link) => el('tr', {}, [format_name(link, link), format_size(5e9), format_date('2020-01-01 00:00', Date.now(), false)]));
            const list = table(['Filename', 'Size', 'Date'], rows);
            const is_loaded = new Promise((resolve) => { frame.onload = resolve; });
            dom('#qunit-fixture')[0].append(list, frame);
            is_tv_page = () => is_tv;
            name_files(rows);
            tag_jobs(rows).forEach(({ show }, i) => show(JSON.stringify(i ? FACTS : {})));
            add_play_buttons(is_tv);
            is_tv_page = real;
            await is_loaded;
            const page = frame.contentDocument;
            page.documentElement.style = style;
            page.documentElement.className = is_tv ? 'tv' : 'mouse';
            page.body.append(list);
            page.querySelector('#ftbody').classList.toggle('posters', is_tv);
            return { page, rows, films: rows.slice(0, FILMS.length) };
        };
        const SIZES = [[850], [1100], [1900], [1100, 'font-size: 20px']];
        test('a file is one line, whatever its name and its tags', async function(assert) {
            for (const size of SIZES) {
                const { page, rows } = await opened(...size);
                assert.equal(new Set(rows.map((row) => Math.round(box(row).height))).size, 1, size + ': ' + rows.map((row) => box(row).height));
                assert.ok(page.documentElement.scrollWidth <= size[0], 'not wider than the window');
            }
        });
        test('the tags are aligned, next to the name, in their column', async function(assert) {
            for (const size of [[390], [700], ...SIZES]) {
                const { page, films } = await opened(...size), [width] = size;
                for (const kind of ['format', 'pixels', 'sound', 'source']) {
                    assert.equal(new Set([...page.querySelectorAll('.tags > .' + kind)].map((place) => box(place).left)).size, 1, size + ': ' + kind);
                }
                for (const row of films) {
                    const [name, tags, button] = ['a', '.tags', 'input'].map((part) => box(row.querySelector(part))), cell = box(row.cells[0]);
                    assert.ok(tags.left >= cell.left && tags.right <= cell.right && tags.bottom <= cell.bottom, size + ': in the column');
                    assert.ok(width < 800 ? tags.top >= name.bottom - 1 : tags.left >= name.right && tags.right <= button.left, size + ': not over the name');
                }
                assert.ok(page.documentElement.scrollWidth <= width, 'not wider than the window');
            }
        });
        test('on a tile, the tags are over the preview and not the name', async function(assert) {
            const { films } = await opened(1300, '', true);
            for (const row of films) { assert.ok(box(row.querySelector('.tags')).bottom <= box(row.querySelector('a > span')).top); }
        });
        test('nothing of the list is over the player', async function(assert) {
            const { page } = await opened(1100), over = new Set();
            page.body.append(el('div', { className: 'screen' }));
            for (let x = 1; x < 1100; x += 10) {
                for (let y = 1; y < 600; y += 5) { over.add(page.elementFromPoint(x, y).className); }
            }
            assert.deepEqual([...over], ['screen']);
        });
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
