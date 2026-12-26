// The tests are in remote_tests(), called once main.js, video.js and tv.js are loaded: in a browser
// by the bootstrap at the end of this file (qunit.html), without a browser by test/qunit.bats (node)

var g_this_script = 'inside_test';

function remote_tests() {
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

    QUnit.module('tv', function() {
        QUnit.test('is_tv', function(assert) {
            const check = (expected, userAgent, maxTouchPoints = 0, has_mouse = true) => assert.equal(is_tv({ userAgent, maxTouchPoints }, has_mouse), expected, userAgent);
            check(true, 'Mozilla/5.0 (Android 11; Mobile; rv:162.0) Gecko/162.0 Firefox/162.0'); // the Bouygues box
            check(true, 'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36', 1);
            check(true, 'Mozilla/5.0 (SMART-TV; Linux; Tizen 7.0) AppleWebKit/537.36');
            check(true, 'Mozilla/5.0 (X11; Linux aarch64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/111.0.0.0 Safari/537.36', 0, false); // the Edenwood TV
            check(false, 'Mozilla/5.0 (Android 14; Mobile; rv:162.0) Gecko/162.0 Firefox/162.0', 5, false);
            check(false, 'Mozilla/5.0 (X11; Linux x86_64; rv:162.0) Gecko/20100101 Firefox/162.0');
        });

        QUnit.test('path_links', function(assert) {
            const check = (pathname, ...expected) => assert.deepEqual(path_links(pathname).map((e) => [e.tagName.toLowerCase(), e.innerText, e.tagName.toLowerCase() == 'a' ? new URL(e.href, 'http://tv').pathname : '']), expected);
            check('/', ['a', '🗃️', '/']);
            check('/films/', ['a', '🗃️', '/'], ['span', 'films', '']);
            check('/S%C3%A9ries/100%25%20%231/2024/', ['a', '🗃️', '/'], ['a', 'Séries', '/S%C3%A9ries/'], ['a', '100% #1', '/S%C3%A9ries/100%25%20%231/'], ['span', '2024', '']);
        });

        QUnit.test('vlc_link', function(assert) {
            const film = new URL('http://192.168.1.2:8080/S%C3%A9ries/A%20%231%3B.mkv');
            assert.equal(vlc_link(film, { userAgent: 'Mozilla/5.0 (Android 11; Mobile; rv:162.0)' }),
                'intent://192.168.1.2:8080/S%C3%A9ries/A%20%231%3B.mkv#Intent;scheme=http;package=org.videolan.vlc;type=video/*;end');
            assert.equal(decodeURIComponent(vlc_link(film, { userAgent: 'Mozilla/5.0 (X11; Linux x86_64)' }).split(',')[1]), '#EXTM3U\n' + film.href + '\n');
        });

        QUnit.test('box_towards', function(assert) {
            const box = (left, top, width = 90, height = 40) => ({ left, top, right: left + width, bottom: top + height });
            const boxes = [
                box(0, 0, 20, 20), box(30, 0, 200, 20), // 0 1: the path, its links are as wide as their names
                box(0, 50), box(100, 50), box(200, 50), // 2 3 4: the tiles
                box(0, 100), box(100, 100.4), //           5 6
                box(100, 140), //                          7, against 6
            ];
            const check = (from, up, right, down, left) => assert.deepEqual(
                ['ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft'].map((key) => box_towards(key, boxes[from], boxes)), [up, right, down, left], 'from ' + from);
            check(0, undefined, 1, 2, undefined);
            check(1, undefined, undefined, 2, 0);
            check(2, 0, 3, 5, undefined);
            check(3, 1, 4, 6, 2);
            check(4, 1, undefined, 6, 3); // the last row is shorter
            check(5, 2, 6, 7, undefined);
            check(6, 3, undefined, 7, 5);
        });

        QUnit.test('arrow_of_move', function(assert) {
            const check = (expected, clientX, clientY, movementX = 0, movementY = 0) => assert.equal(arrow_of_move({ clientX, clientY, movementX, movementY }, 1280, 720), expected);
            check('ArrowRight', 776, 388, 6); check('ArrowLeft', 776, 388, -30); check('ArrowDown', 776, 392, 0, 6); check('ArrowUp', 776, 392, 0, -6);
            check(undefined, 776, 388); // the page changed under it
            check('ArrowRight', 1272, 300); check('ArrowLeft', 0, 300); check('ArrowDown', 500, 712); check('ArrowUp', 500, 0); // against the edges
            check(undefined, 1272, 712); check('ArrowLeft', 1268, 712, -6); // a corner
            assert.deepEqual([arrow_towards(120, 0), arrow_towards(0, -120), arrow_towards(0, 0.4)], ['ArrowRight', 'ArrowUp', undefined]); // scrolled
        });

        QUnit.test('seeker_of: presses add up, the film moves once', async function(assert) {
            const moves = [];
            const video = { duration: 100, at: 50, get currentTime() { return this.at; }, set currentTime(at) { moves.push(this.at = at); } };
            let draws = 0;
            const seeker = seeker_of(video, () => { draws++; });
            const [back, forward] = [seeker.move(-10), seeker.move(10)];
            forward({}); forward({}); back({});
            assert.deepEqual([seeker.time(), video.at, draws], [60, 50, 3], 'shown at once');
            await wait(TV_SEEK_AFTER_MS + 50);
            assert.deepEqual(moves, [60]);
            forward({}); forward({ repeat: true });
            assert.equal(seeker.time(), 100, 'a held key is faster, and stops at the end');
            for (let i = 0; i < 9; i++) { back({ repeat: true }); }
            assert.equal(seeker.time(), 0);
            await wait(TV_SEEK_AFTER_MS + 50);
            assert.deepEqual(moves, [60, 0]);
            video.duration = NaN; // not known yet
            forward({});
            assert.equal(seeker.time(), 0);
        });

        QUnit.test('reserve_of: loads more once the film stopped twice', async function(assert) {
            const listeners = {}, send = (type, timeStamp) => listeners[type].forEach((listener) => listener({ timeStamp }));
            let loaded = 12, plays = 0;
            const video = {
                currentTime: 10, paused: false, buffered: { length: 2, end: (i) => [5, loaded][i] },
                addEventListener: (type, listener) => { (listeners[type] = listeners[type] || []).push(listener); },
                pause() { this.paused = true; },
            };
            const play = () => { plays++; video.paused = false; send('play'); };
            const check_ms = TV_RESERVE_CHECK_MS;
            TV_RESERVE_CHECK_MS = 30;
            try {
                const reserve = reserve_of(video, play), stop_at = (time) => { send('waiting', time); return reserve.is_filling(); };
                assert.notOk(stop_at(0), 'once can happen');
                assert.notOk(stop_at(TV_RUNS_DRY_MS + 1), 'much later');
                assert.ok(stop_at(TV_RUNS_DRY_MS + 5000));
                assert.ok(video.paused);
                const loading = setInterval(() => { loaded += 3; }, 10);
                await wait(120);
                assert.ok(reserve.is_filling(), 'as long as it loads');
                clearInterval(loading);
                await wait(90);
                assert.deepEqual([reserve.is_filling(), plays], [false, 1], 'the browser has no room for more');
                stop_at(TV_RUNS_DRY_MS + 9000);
                play();
                assert.notOk(reserve.is_filling(), 'OK does not wait');
                await wait(90);
                assert.equal(plays, 2);
                video.currentTime = 100;
                send('seeked');
                assert.notOk(stop_at(TV_RUNS_DRY_MS + 9500), 'a film that only starts, or moved');
            } finally { TV_RESERVE_CHECK_MS = check_ms; }
        });

        QUnit.test('format_time', function(assert) {
            assert.equal(format_time(0), '00:00:00');
            assert.equal(format_time(3725.9), '01:02:05');
        });

        // in a browser: a listing of 2 columns, moved with keys
        QUnit[document.body ? 'test' : 'skip']('a listing and its player', async function(assert) {
            const LINKS = ['a.mkv', 'a.fr.srt', 'b.mkv', 'other.srt', 'photo 1.png', 'photo 2.png', 'dir/'];
            const PIXEL = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
            const rows = LINKS.map((link) => el('tr', { style: 'display: block; height: 20px' }, [format_name(link, link)]));
            const list = table(['Filename'], rows);
            dom('#qunit-fixture')[0].append(el('style', { innerText: '.hide { display: none !important }' }), list);
            dom('#ftbody')[0].style = 'display: grid; grid-template-columns: 100px 100px';
            const real = { film_player, open_film, play_in_vlc }, vlc = [];
            play_in_vlc = (link) => { vlc.push(link); };
            let is_paused = true, subtitle_clicks = 0;
            film_player = (link) => {
                const player = real.film_player(link), video = player.querySelector('video');
                Object.defineProperty(video, 'paused', { get: () => is_paused });
                video.play = async () => { is_paused = false; };
                video.pause = () => { is_paused = true; };
                player.querySelector('source').src = PIXEL;
                return player;
            };
            open_film = () => ({ next: () => { subtitle_clicks++; } });
            const press = (key, more) => {
                const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...more });
                document.activeElement.dispatchEvent(event);
                if (key == 'Enter' && !event.defaultPrevented) { document.activeElement.click(); }
                return event.defaultPrevented;
            };
            const at = () => document.activeElement.dataset.link;
            const screen = () => dom('.screen')[0];
            document.addEventListener('keydown', on_remote_key);
            document.addEventListener('click', on_tile_click);
            try {
                hide_subtitle_files(rows);
                assert.deepEqual(tiles().map((tile) => tile.dataset.link), LINKS.filter((link) => link != 'a.fr.srt'), 'the subtitles of a film are not listed');
                document.activeElement.blur();
                press('ArrowDown');
                assert.equal(at(), 'a.mkv', 'starts on the first one');
                press('ArrowRight');
                assert.equal(at(), 'b.mkv');
                press('ArrowRight');
                assert.equal(at(), 'b.mkv', 'the end of the row');
                assert.notOk(press('ArrowLeft', { altKey: true }), 'a shortcut of the browser');
                assert.notOk(press('a'), 'not a key of the remote');

                press('Enter');
                assert.ok(screen(), 'the film is open');
                assert.notOk(is_paused, 'and plays');
                press('Enter', { repeat: true });
                assert.notOk(is_paused, 'OK held a bit long');
                press('Enter');
                assert.ok(is_paused);
                press('ArrowUp'); press('ArrowUp', { repeat: true });
                assert.equal(subtitle_clicks, 1);
                const speeds = TV_SPEEDS.map(() => { press('ArrowDown'); return screen().querySelector('video').playbackRate; });
                assert.deepEqual(speeds, [1.25, 1.5, 2, 1]);
                const holds = [0, 400, TV_HOLD_MS + 100, TV_HOLD_MS + 150].map((timeStamp, i) => { remote_keys.Enter({ repeat: i > 0, timeStamp }); return vlc.length; });
                assert.deepEqual([...holds, ...vlc], navigator.userAgent.includes('Android') ? [0, 0, 1, 1, 'b.mkv'] : [0, 0, 0, 0], 'OK held: VLC, where there is one');
                assert.ok(navigator.userAgent.includes('Android') == is_paused);
                document.documentElement.classList.add('hisense');
                assert.deepEqual([1, 2].map(() => { press('ArrowDown'); return screen().querySelector('video').playbackRate; }), [2, 1], 'only the speeds this TV has');
                document.documentElement.classList.remove('hisense');
                const subtitles_before = subtitle_clicks;
                press('ColorF1Green'); press('Subtitle');
                assert.equal(subtitle_clicks, subtitles_before + 2, 'other buttons for the same thing');
                for (const key of ['0', 'ColorF0Red']) {
                    let place = 50;
                    Object.defineProperty(screen().querySelector('video'), 'currentTime', { configurable: true, get: () => place, set: (at) => { place = at; } });
                    press(key);
                    assert.equal(place, 0, 'from the start');
                }
                press('Unidentified', { keyCode: 461 });
                assert.notOk(screen(), 'the Back of a TV that does not name it');
                assert.equal(at(), 'b.mkv', 'back on its tile');

                const film = () => screen().dataset.film;
                press('Enter');
                press('Unidentified', { keyCode: 406 });
                assert.equal(film(), 'b.mkv', 'blue: the next film, but there is none');
                press('Unidentified', { keyCode: 405 });
                assert.deepEqual([film(), dom('.screen').length], ['a.mkv', 1], 'yellow: the one before');
                press('ColorF3Blue', { repeat: true });
                assert.equal(film(), 'a.mkv');
                press('Unidentified', { keyCode: 406 });
                assert.equal(film(), 'b.mkv');
                press('Escape');
                assert.equal(at(), 'b.mkv', 'on the tile of the last film seen');

                press('Enter');
                screen().querySelector('video').dispatchEvent(new Event('ended'));
                assert.equal(at(), 'other.srt', 'the end of the film: on the next one');

                press('ArrowDown');
                assert.equal(at(), 'photo 2.png');
                press('Enter');
                press('ArrowRight'); press('ArrowLeft'); press('ArrowLeft');
                assert.ok(screen().querySelector('img').src.endsWith('/photo%201.png'), 'stops at the first image');
                press('Backspace');
                assert.equal(at(), 'photo 1.png', 'on the tile of the last image seen');
            } finally {
                Object.assign(window, real);
                document.removeEventListener('keydown', on_remote_key);
                document.removeEventListener('click', on_tile_click);
                if (screen()) { screen().remove(); }
                sessionStorage.removeItem(TV_LAST_TILE_KEY + document.location.pathname);
            }
        });

        QUnit[document.body ? 'test' : 'skip']('a remote with a cursor', async function(assert) {
            const page = document.documentElement, keys = [], real_keys = remote_keys, style = page.style.cssText;
            const key = ({ key, repeat }) => { keys.push(key + (repeat ? ' held' : '')); };
            const send = (type, options) => document.body.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: 50, clientY: 50, ...options }));
            const taken = () => keys.splice(0).join();
            const released = () => wait(CURSOR_RELEASED_MS + 50);
            const button = el('input', { type: 'button' });
            let clicks = 0;
            button.addEventListener('click', () => { clicks++; });
            dom('#qunit-fixture')[0].append(button);
            remote_keys = { ArrowRight: key, ArrowDown: key, ArrowLeft: key };
            document.addEventListener('keydown', on_remote_key);
            setup_cursor_remote();
            try {
                page.style.cssText = 'width: 300%; height: 300%; overflow: auto'; // like main.css
                button.focus();
                send('mousemove', { movementX: 6 });
                await released();
                assert.equal(taken(), 'ArrowRight', 'and nothing from the page being put in the middle');
                send('mousemove', { movementY: 6 });
                send('mousemove', { movementY: 30 });
                assert.equal(taken(), 'ArrowDown', 'one press, although it moves twice');
                for (const end = Date.now() + CURSOR_REPEAT_MS + 50; Date.now() < end; await wait(30)) { send('mousemove', { movementY: 30 }); }
                assert.equal(taken(), 'ArrowDown held');
                await released();
                page.scrollBy(-120, 0);
                await released();
                assert.equal(taken(), 'ArrowLeft', 'against an edge, the TV scrolls');
                assert.deepEqual([page.scrollLeft, page.scrollTop].map(Math.round), [innerWidth, innerHeight], 'room to scroll again');

                page.scrollBy(100, 0); // where the middle was, before the bar of the browser opened or closed
                window.dispatchEvent(new Event('resize'));
                await released();
                assert.equal(taken(), '', 'another size of the window is not a press');

                assert.notOk(send('click', { detail: 1 }), 'where the cursor is does not matter');
                assert.equal(clicks, 1, 'OK is for what is selected');
                assert.ok(send('click', { detail: 0 }), 'the browser sends a form');

                for (let i = 0; i < 3; i++) { send('mousemove', { movementX: 5, movementY: 5 }); }
                assert.ok(page.classList.contains('mouse'), 'this one is pointed with');
                send('mousemove', { movementX: 6 });
                assert.equal(taken(), '');
            } finally {
                page.style.cssText = style;
                page.classList.remove('cursor', 'mouse');
                page.scrollTo(0, 0);
                remote_keys = real_keys;
                document.removeEventListener('keydown', on_remote_key);
            }
        });

        QUnit[document.body ? 'test' : 'skip']('the login form', function(assert) {
            const fields = ['text', 'password'].map((type) => el('input', { type })), form = el('form', {}, [...fields, el('input', { type: 'submit', value: 'Sign In' })]);
            dom('#qunit-fixture')[0].append(form);
            const press = (field, key) => {
                let focused = 0, event;
                field.focus();
                field.onfocus = () => { focused++; };
                form.addEventListener('keydown', (e) => { event = e; on_remote_key(e); }, { once: true });
                field.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
                return [event.defaultPrevented, focused];
            };
            const [user, password] = fields;
            assert.deepEqual(press(user, 'Enter'), [true, 1], 'OK opens the keyboard');
            user.value = 'me';
            assert.deepEqual(press(user, 'Enter'), [true, 1], 'no password yet');
            password.value = 'secret';
            assert.deepEqual(press(password, 'Enter'), [false, 0], 'sends the form');
            assert.deepEqual(['ArrowLeft', 'Backspace'].map((key) => press(password, key)), [[false, 0], [false, 0]], 'for the text');
        });
    });
}

if (typeof window !== 'undefined') {
    window.dyn_scripts[document.currentScript.src] = dynamic_script_load([base + 'main.js'])
    .then(() => dynamic_script_load([base + 'video.js'])).then(() => dynamic_script_load([base + 'tv.js'])).then(remote_tests);
}
