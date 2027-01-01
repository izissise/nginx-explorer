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

        QUnit.test('has_scripts', function(assert) {
            assert.deepEqual(['a.html', 'a.HTM', 'a.svg', 'a.xml', 'a.txt', 'html', 'a.html/'].map(has_scripts), [true, true, true, true, false, false, false]);
        });

        QUnit.test('vlc_link', function(assert) {
            const film = new URL('http://192.168.1.2:8080/S%C3%A9ries/A%20%231%3B.mkv');
            assert.equal(vlc_link(film, { userAgent: 'Mozilla/5.0 (Android 11; Mobile; rv:162.0)' }),
                'intent://192.168.1.2:8080/S%C3%A9ries/A%20%231%3B.mkv#Intent;scheme=http;package=org.videolan.vlc;type=video/*;end');
            assert.equal(decodeURIComponent(vlc_link(film, { userAgent: 'Mozilla/5.0 (X11; Linux x86_64)' }).split(',').slice(1).join()), '#EXTM3U\n#EXTINF:-1,A #1;.mkv\n' + film.href + '\n');
            assert.ok(decodeURIComponent(vlc_link(film, { userAgent: '' }, ['A & é.srt', 'Subs/A/2_English.srt'])).endsWith('/A%20%231%3B.mkv?srt=A%20%26%20%C3%A9.srt&srt=Subs/A/2_English.srt\n'), 'for the add-on of VLC');
            const long = decodeURIComponent(vlc_link(film, { userAgent: '' }, Array(100).fill('Subs/' + 'x'.repeat(200) + '.srt'))).split('\n')[2];
            assert.ok(long.startsWith(film.href + '?srt=Subs/x') && long.endsWith('x.srt') && long.length > 6700 && long.length <= 7000, 'nginx refuses a longer one');
        });

        QUnit.test('is_silent', function(assert) {
            const check = (seconds, sound) => is_silent({ played: { length: seconds ? 1 : 0, start: () => 10, end: () => 10 + seconds }, ...sound });
            assert.deepEqual([{ mozHasAudio: false }, { webkitAudioDecodedByteCount: 0, webkitVideoDecodedByteCount: 9 }].map((sound) => [0, .5, 2].map((seconds) => check(seconds, sound))), Array(2).fill([false, false, true]), 'known after a second');
            assert.deepEqual([{ mozHasAudio: true }, { webkitAudioDecodedByteCount: 9, webkitVideoDecodedByteCount: 9 }, { webkitAudioDecodedByteCount: 0, webkitVideoDecodedByteCount: 0 }, {}].map((sound) => check(2, sound)), Array(4).fill(false), 'has sound, or the browser does not say (Safari always counts 0)');
        });

        QUnit.test('sound_note_of', async function(assert) {
            const real = { has_vlc }, played = { length: 1, start: () => 0, end: () => 2 };
            const note_of = async (sounds, mozHasAudio = false) => {
                FORMATS.test = { tracks: async () => { const codecs = await sounds(); return codecs && [{ type: 'video', codec: 'V_AV1' }, ...codecs.map((codec) => ({ type: 'sound', codec }))]; } };
                const note = sound_note_of({ mozHasAudio, played }, 'a.test'), first = note();
                await new Promise((resolve) => setTimeout(resolve));
                return [first, note()];
            };
            has_vlc = () => true;
            try {
                const UNKNOWN = '🔇 this browser cannot play the sound of this film, try 🎞️';
                assert.deepEqual(await note_of(async () => ['A_EAC3', 'ec-3', 'A_OTHER']), [UNKNOWN, '🔇 this browser cannot play the sound of this film (E-AC-3, A_OTHER), try 🎞️']);
                assert.deepEqual(await note_of(async () => []), [UNKNOWN, '🔇 this film has no sound']);
                assert.deepEqual(await note_of(async () => undefined), [UNKNOWN, UNKNOWN]);
                assert.deepEqual(await note_of(async () => { throw new Error('cut'); }), [UNKNOWN, UNKNOWN]);
                assert.deepEqual(await note_of(() => assert.ok(false, 'reads the tracks of a film that has its sound'), true), ['', '']);
                has_vlc = () => false;
                assert.equal((await note_of(async () => ['A_DTS']))[1], '🔇 this browser cannot play the sound of this film (DTS)');
            } finally {
                delete FORMATS.test;
                Object.assign(globalThis, real);
            }
        });

        QUnit.test('signed_path', function(assert) {
            assert.deepEqual(['', 'abc', '1234567890'.repeat(8), 'é'].map(md5), ['1B2M2Y8AsgTpgAmY7PhCfg', 'kAFQmDzST7DWlj99KOF_cg', 'V-30oivjyVWsSdouIQe2eg', 'Zt3Nl8_eq7L2-4qZm0vHbw'], 'as openssl');
            const check = (pathname, folder, end) => assert.equal(signed_path(pathname, 'bob', 'key', 1800000000), `/___ngxp/vlc/bob/1800000000/${md5('1800000000' + folder + ' key')}${end}`);
            check('/S%C3%A9ries/A%20%231/b%3F.mkv', '/Séries/A #1', '/S%C3%A9ries/A%20%231/~/b%3F.mkv');
            check('/b.mkv', '', '/~/b.mkv');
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

        QUnit[typeof window == 'undefined' ? 'skip' : 'test']('setup_cursor_remote: scrolling is an arrow once there is a cursor', function(assert) { // in a browser
            const real = press, html = document.documentElement, listeners = {}, pressed = [];
            document.addEventListener = (type, listener) => { listeners[type] = listener; };
            press = (key) => pressed.push(key);
            try {
                setup_cursor_remote();
                listeners.scroll({ target: document, timeStamp: 0 });
                assert.equal(pressed.length, 0, 'the page scrolled to a tile');
                html.classList.add('cursor');
                listeners.scroll({ target: document, timeStamp: 1000 });
                assert.equal(pressed.join(), 'ArrowLeft');
            } finally { delete document.addEventListener; press = real; html.classList.remove('cursor'); }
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

        QUnit.test('loading_plan', function(assert) {
            const plan = (more) => loading_plan({ ahead: 0, left: 101, room: Infinity, speed: 1, rate: 1, ...more });
            assert.deepEqual(plan({ speed: 10 }), { is_enough: true, wait: 0, lasts: Infinity }, 'a normal film');
            assert.deepEqual(plan({ speed: .5 }), { is_enough: false, wait: 100, lasts: Infinity }, 'half of it has to be there first');
            assert.deepEqual(plan({ speed: .5, ahead: 30 }), { is_enough: false, wait: 40, lasts: Infinity });
            assert.ok(plan({ speed: .5, ahead: 50 }).is_enough);
            assert.deepEqual(plan({ speed: .5, room: 12 }), { is_enough: false, wait: 24, lasts: 24 }, 'more than the browser keeps');
            assert.ok(plan({ speed: 1.5, rate: 2 }).wait > 0, 'too slow for 2x only');
            assert.equal(plan({ speed: 0 }).wait, Infinity);
            assert.ok(plan({ speed: 0, ahead: 100.5 }).is_enough, 'all is there');
        });

        // a film of 1 MB per second, opened on a network that gives `speed` seconds of it per second to a browser that keeps `room`
        const on_network = ({ speed, room = Infinity, duration = 1000 }) => {
            const listeners = {}, start = performance.now() / 1000;
            const video = {
                currentTime: 0, duration, playbackRate: 1, seeking: false, paused: true, loaded: 0, networkState: 2,
                get played() { return { length: this.currentTime > 0 ? 1 : 0 }; },
                buffered: { length: 2, start: () => 0, end: (i) => [-1, video.loaded][i] },
                addEventListener: (type, listener) => { listeners[type] = listener; },
                pause() { this.paused = true; },
            };
            const loader = film_loader(video, duration * 1e6, () => { video.paused = false; listeners.play(); });
            let time = 0;
            const run = (seconds) => {
                for (const end = time + seconds; time < end; time++) {
                    video.loaded = Math.min(video.loaded + speed, video.currentTime + room, duration);
                    if (!video.paused) { video.currentTime = Math.min(video.currentTime + 1, video.loaded); }
                    if (!video.paused && video.currentTime == video.loaded) { listeners.waiting(); }
                    loader.check(start + time + 1);
                }
                return [video.paused ? 'waits' : 'plays', loader.note()];
            };
            loader.fill(start);
            return { video, listeners, loader, run, network: (now) => { speed = now; } };
        };
        QUnit.test('film_loader: a normal film starts at once', function(assert) {
            const { run } = on_network({ speed: 5, room: 40 });
            for (let i = 0; i < 90; i++) { assert.deepEqual(run(1), ['plays', ''], 'and there is nothing to say'); }
        });
        QUnit.test('film_loader: all that the browser keeps is there at once', function(assert) {
            const { run, video, listeners: on } = on_network({ speed: 500, room: 80 });
            for (let i = 0; i < 90; i++) { assert.deepEqual(run(1), ['plays', '']); }
            video.seeking = true;
            run(1);
            Object.assign(video, { seeking: false, currentTime: 600, loaded: 600 });
            for (let i = 0; i < 90; i++) { assert.deepEqual(run(1), ['plays', ''], 'also after a jump'); }
            Object.assign(video, { currentTime: 100, loaded: 110 });
            on.seeking();
            for (let i = 0; i < 9; i++) { assert.deepEqual(run(1), ['plays', ''], 'a jump too short to be seen'); }
        });
        QUnit.test('film_loader: waits for no stop until the end', function(assert) {
            const { run, video } = on_network({ speed: .8, duration: 100 });
            assert.deepEqual(run(3), ['waits', ''], 'not known yet');
            const [state, note] = run(4);
            assert.equal(state, 'waits');
            assert.ok(/^plays in 0:[2-3][0-9], without a stop/.test(note), note);
            for (let i = 0; i < 200 && video.currentTime < 98; i++) { if (video.currentTime) { assert.equal(run(1)[0], 'plays'); } else { run(1); } }
            assert.ok(video.currentTime >= 98, 'and there is none');
        });
        QUnit.test('film_loader: more than the browser keeps', function(assert) {
            const { run, video } = on_network({ speed: .5, room: 12 });
            try {
                run(20);
                assert.equal(Number(localStorage.getItem(LOAD_ROOM_KEY) || 0), 0, 'not known yet');
                let [state, note] = run(12);
                assert.equal(state, 'plays', 'nothing more came');
                assert.ok(/^plays for 0:[23][0-9]: the film needs 8 Mbit.s, the network gives [2-4]$/.test(note), note);
                assert.equal(Number(localStorage.getItem(LOAD_ROOM_KEY)), 12e6);
                [state, note] = run(10);
                assert.ok(/^stops in 0:[01][0-9] to load more$/.test(note), note);
                [state, note] = run(20);
                assert.deepEqual([state, video.currentTime > 15], ['waits', true]);
                assert.ok(/^plays in 0:[0-3][0-9], for 0:[23][0-9]: /.test(note), 'knows what the browser keeps: ' + note);
                on_network({ speed: .1, room: 3 }).run(60);
                assert.equal(Number(localStorage.getItem(LOAD_ROOM_KEY)), 12e6, 'the most it kept');
            } finally { localStorage.removeItem(LOAD_ROOM_KEY); }
        });
        QUnit.test('film_loader: follows the network, and OK', function(assert) {
            const { run, network, loader } = on_network({ speed: .5 });
            assert.equal(run(10)[0], 'waits');
            network(5);
            assert.deepEqual(run(10), ['plays', ''], 'faster now');
            network(0);
            assert.equal(run(80)[0], 'waits', 'nothing comes any more');
            assert.equal(loader.note(), 'waits for the network');
            loader.cancel();
            assert.equal(run(30)[0], 'waits', 'paused by the user: does not start by itself');
        });
        QUnit.test('film_loader: a browser that loads nothing before', function(assert) {
            const { run } = on_network({ speed: 0, duration: NaN });
            assert.equal(run(4)[0], 'waits');
            assert.equal(run(4)[0], 'plays');
        });

        QUnit.test('tile_film: stops on an image', function(assert) {
            const real = el;
            const stops_at = (...ends) => {
                const film = { currentTime: 0, seekable: { length: ends.length, end: () => ends[0] }, play: () => Promise.resolve(), pause() { this.is_paused = true; } };
                let shown;
                el = (tag, props) => Object.assign(film, props);
                try { tile_film('a.mkv', { before: (video) => { shown = video; } }); } finally { el = real; }
                film.onloadedmetadata();
                for (; !film.is_paused && film.currentTime < 99; film.currentTime++) { film.ontimeupdate(); }
                return shown == film && film.currentTime - 1;
            };
            assert.equal(stops_at(200), 21, 'a tenth of the film');
            assert.equal(stops_at(), 4, 'the TV cannot jump in it: near its start');
        });

        QUnit.test('install_on_tv: with the other apps', function(assert) {
            const files = { 'websdk/Appinfo.json': JSON.stringify({ AppInfo: [{ Id: 'other' }, { Id: 'nginx-explorer', URL: 'old' }], more: 1 }) };
            let is_allowed = true;
            globalThis.HiUtils_createRequest = (what, { path, writedata }) => {
                if (what == 'fileWrite') { files[path] = writedata; return { ret: true }; }
                return { ret: is_allowed, msg: is_allowed ? files[path] : '' };
            };
            try {
                assert.ok(install_on_tv('https://films.example', 'data:icon'));
                const { AppInfo, more } = JSON.parse(files['websdk/Appinfo.json']);
                assert.deepEqual([more, ...AppInfo.map(({ Id, URL, IconURL }) => [Id, URL, IconURL].join(' '))], [1, 'other  ', 'nginx-explorer https://films.example/ data:icon']);
                is_allowed = false;
                const before = files['websdk/Appinfo.json'];
                assert.notOk(install_on_tv('https://films.example', 'data:icon'));
                assert.equal(files['websdk/Appinfo.json'], before, 'not read, so not written');
            } finally { delete globalThis.HiUtils_createRequest; }
        });

        QUnit[document.body ? 'test' : 'skip']('app_icon', async function(assert) { // in a browser
            const src = app_icon(), img = el('img', { src }), context = el('canvas', { width: 240, height: 240 }).getContext('2d');
            await img.decode();
            context.drawImage(img, 0, 0);
            const color = (x, y) => context.getImageData(x, y, 1, 1).data.join();
            assert.deepEqual([color(5, 5), color(150, 60), color(60, 180)], ['255,255,255,255', '0,179,71,255', '0,150,57,255'], 'the folder of the logo');
            assert.ok(src.startsWith('data:image/png') && src.length < 10000, 'the TV keeps it 4 times in its list of apps: ' + src.length);
        });

        QUnit.test('format_time', function(assert) {
            assert.equal(format_time(0), '00:00:00');
            assert.equal(format_time(3725.9), '01:02:05');
            assert.deepEqual([5, 65, 725, 3725].map(short_time), ['0:05', '1:05', '12:05', '01:02:05']);
        });

        // in a browser: a listing of 2 columns, moved with keys
        QUnit[document.body ? 'test' : 'skip']('a listing and its player', async function(assert) {
            const LINKS = ['a.mkv', 'a.fr.srt', 'b.mkv', 'other.srt', 'photo 1.png', 'photo 2.png', 'dir/', 'Subs/'];
            const PIXEL = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
            const rows = LINKS.map((link) => el('tr', { style: 'display: block; height: 100px' }, [format_name(link, link), format_size(1000)]));
            const list = table(['Filename'], rows);
            dom('#qunit-fixture')[0].append(el('style', { innerText: '.hide { display: none !important }' }), list);
            dom('#ftbody')[0].style = 'display: grid; grid-template-columns: 400px 400px';
            const real = { film_player, open_film, sound_choice, play_in_vlc, film_loader, range_reader, exif_of, photo_details }, vlc = [];
            range_reader = (link) => async () => link;
            exif_of = (start) => start;
            photo_details = (text) => ({ text, place: [48.8584, -2.2945] });
            film_loader = (video, size, play) => ({ ...real.film_loader(video, size, play), fill: play });
            play_in_vlc = (link) => { vlc.push(link); };
            let is_paused = true;
            const subtitle_steps = [];
            film_player = (link) => {
                const player = real.film_player(link), video = player.querySelector('video');
                Object.defineProperty(video, 'paused', { get: () => is_paused });
                video.play = async () => { is_paused = false; };
                video.pause = () => { is_paused = true; };
                player.querySelector('source').src = PIXEL;
                return player;
            };
            open_film = () => ({ next: (step) => { subtitle_steps.push(step); } });
            sound_choice = (video, link, on_choice) => {
                const sounds = ['EN', 'FR', 'JA'];
                if (link == 'b.mkv') { on_choice(sounds[0]); } // the other one has no choice
                return { next: () => { sounds.push(sounds.shift()); on_choice(sounds[0]); } };
            };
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
                assert.deepEqual(tiles().map((tile) => tile.dataset.link), LINKS.filter((link) => !['a.fr.srt', 'Subs/'].includes(link)), 'the subtitles of a film are not listed');
                document.activeElement.blur();
                press('ArrowDown');
                assert.equal(at(), 'a.mkv', 'starts on the first one');
                press('ArrowRight');
                assert.equal(at(), 'b.mkv');
                press('ArrowRight');
                assert.equal(at(), 'b.mkv', 'the end of the row');
                assert.notOk(press('ArrowLeft', { altKey: true }), 'a shortcut of the browser');
                assert.notOk(press('a'), 'not a key of the remote');
                add_play_buttons(true);
                press('1'); press('1', { repeat: true });
                assert.deepEqual([vlc.splice(0), screen()], [has_vlc() ? ['b.mkv'] : [], undefined], '1: VLC, and not the player of the page');
                focus_on(tiles().find((tile) => tile.dataset.link == 'dir/'));
                press('1');
                assert.deepEqual(vlc, [], 'not a film');
                for (const button of dom('#ftbody b')) { button.remove(); }
                focus_on(tiles()[1]);

                press('Enter');
                assert.ok(screen(), 'the film is open');
                assert.notOk(is_paused, 'and plays');
                press('Enter', { repeat: true });
                assert.notOk(is_paused, 'OK held a bit long');
                press('Enter');
                assert.ok(is_paused);
                press('ArrowUp'); press('ArrowUp', { repeat: true });
                assert.deepEqual(subtitle_steps, [1]);
                const speeds = TV_SPEEDS.map(() => { press('ArrowDown'); return screen().querySelector('video').playbackRate; });
                assert.deepEqual(speeds, [1.25, 1.5, 2, 1]);
                press('Enter');
                assert.notOk(is_paused);
                press('1'); press('1', { repeat: true });
                assert.deepEqual(vlc, has_vlc() ? ['b.mkv'] : [], '1: VLC, where there is one');
                assert.equal(is_paused, has_vlc());
                globalThis.Hisense = {};
                assert.deepEqual([1, 2].map(() => { press('ArrowDown'); return screen().querySelector('video').playbackRate; }), [2, 1], 'only the speeds this TV has');
                delete globalThis.Hisense;
                const sound = () => (screen().querySelector('[title=sound]:not(.hide)') || {}).value;
                assert.equal(sound(), '🗣️ EN');
                press('2'); press('2', { repeat: true });
                assert.equal(sound(), '🗣️ FR', '2: the next sound');
                screen().querySelector('[title=sound]').click();
                assert.deepEqual([sound(), screen().innerText.split('2 🗣️').length], ['🗣️ JA', 2], 'and its button; the key is said once');
                press('ColorF1Green'); press('Subtitle');
                assert.deepEqual(subtitle_steps, [1, -1, 1], 'green: the one before');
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
                assert.deepEqual([film(), dom('.screen').length, sound()], ['a.mkv', 1, undefined], 'yellow: the one before, that has one sound');
                press('ColorF3Blue', { repeat: true });
                assert.equal(film(), 'a.mkv');
                press('Unidentified', { keyCode: 406 });
                assert.equal(film(), 'b.mkv');
                press('Escape');
                assert.equal(at(), 'b.mkv', 'on the tile of the last film seen');

                const vlc_button = () => screen().querySelector('[title="play in VLC"]');
                press('Enter');
                assert.notOk(vlc_button(), 'a remote has 1');
                press('Escape');
                document.documentElement.classList.add('mouse');
                press('Enter');
                vlc_button().click();
                assert.deepEqual([vlc.pop(), is_paused], ['b.mkv', true], 'the VLC button, for a mouse');
                press('Escape');
                document.documentElement.classList.remove('mouse');

                press('Enter');
                screen().querySelector('video').dispatchEvent(new Event('ended'));
                assert.equal(at(), 'other.srt', 'the end of the film: on the next one');

                press('ArrowDown');
                assert.equal(at(), 'photo 2.png');
                press('Enter');
                press('ArrowRight'); press('ArrowLeft'); press('ArrowLeft');
                assert.ok(screen().querySelector('img').src.endsWith('/photo%201.png'), 'stops at the first image');
                assert.equal(screen().querySelector('.tv_bar').innerText.replace(/\s+/g, ' '), 'photo 1.png1 / 2 ◀ ▶', 'says which one');
                await new Promise((resolve) => setTimeout(resolve, 0));
                assert.equal(screen().querySelector('.tv_bar i').innerText.replace(/\s+/g, ' '), 'photo 1.png 📍 48.8584° N, 2.2945° W', 'and what the camera wrote, once');
                assert.equal(screen().querySelector('.tv_bar a').href, 'https://www.openstreetmap.org/?mlat=48.8584&mlon=-2.2945#map=15/48.8584/-2.2945');
                press('Backspace');
                assert.equal(at(), 'photo 1.png', 'on the tile of the last image seen');

                document.removeEventListener('keydown', on_remote_key); // the normal list
                document.removeEventListener('click', on_tile_click);
                document.documentElement.classList.add('mouse');
                add_play_buttons();
                const here = [...dom('#ftbody [title="play here"]')];
                assert.equal(here.length, 2);
                here[0].click();
                press(' ');
                assert.deepEqual([film(), is_paused], ['a.mkv', true], 'the same player, with its keys');
                press('PageUp');
                assert.deepEqual([film(), dom('.screen').length], ['b.mkv', 1], 'the next film, not its download');
                screen().querySelector('[title=close]').click();
                assert.deepEqual([screen(), at()], [undefined, 'b.mkv']);
                assert.notOk(press('ArrowDown'), 'the keys are for the page again');
                const buttons = [...dom('#ftbody [title="play in VLC"]')];
                assert.equal(buttons.length, has_vlc() ? 2 : 0, 'the normal list: one for each film');
                if (has_vlc()) { buttons[1].click(); assert.equal(vlc.pop(), 'b.mkv'); }
            } finally {
                Object.assign(window, real);
                document.documentElement.classList.remove('mouse');
                document.removeEventListener('keydown', on_remote_key);
                document.removeEventListener('click', on_tile_click);
                if (screen()) { screen().remove(); }
                sessionStorage.removeItem(TV_LAST_TILE_KEY + document.location.pathname);
            }
        });

        // the app stops listening after the test (else each click on this page goes to what has the focus), and the real mouse waits
        const without_mouse = () => {
            const { prototype } = EventTarget, real = prototype.addEventListener, added = [], MOUSE = ['mousemove', 'mousedown', 'click', 'wheel'];
            const ignore = (event) => { if (event.isTrusted) { event.stopImmediatePropagation(); event.preventDefault(); } };
            prototype.addEventListener = function(...args) { added.push([this, args]); real.apply(this, args); };
            for (const type of MOUSE) { window.addEventListener(type, ignore, { capture: true, passive: false }); }
            return () => {
                prototype.addEventListener = real;
                for (const [target, args] of added) { target.removeEventListener(...args); }
            };
        };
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
            const with_mouse = without_mouse();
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
                with_mouse();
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
            assert.deepEqual(press(password, '1'), [false, 0], 'a digit is for the text');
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
