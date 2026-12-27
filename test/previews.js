// The tests are in previews_tests(), called once main.js and video.js are loaded: in a browser
// by the bootstrap at the end of this file (qunit.html), without a browser by
// test/qunit.bats (node). No server and no film needed.

var g_this_script = 'inside_test';

function previews_tests() {
    // replaces globals during a test
    const with_globals = async (fakes, use) => {
        const originals = Object.keys(fakes).map((name) => [name, globalThis[name]]);
        Object.assign(globalThis, fakes);
        try { await use(); } finally { for (const [name, original] of originals) { globalThis[name] = original; } }
    };
    const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

    // a directory, and an IntersectionObserver that is told what is on screen
    const directory = (files, use, { uitype = 'media_season', frame = async (link) => 'frame of ' + link } = {}) => {
        const page = { asked: [], open_films: [], observed: new Set() };
        const icons = files.map(() => ({ src: 'icon', classes: [], classList: { add(name) { icons.find((icon) => icon.classList == this).classes.push(name); } } }));
        const rows = files.map(([link, size = '1', date = '1'], i) =>
            ({ cells: [link, size, date].map((sort) => ({ dataset: { sort }, querySelector: () => icons[i] })) }));
        page.icons = icons;
        page.scroll = (...indexes) => page.on_change(icons.map((target, i) => ({ target, isIntersecting: indexes.includes(i) })).filter(({ target }) => page.observed.has(target)));
        return with_globals({
            IntersectionObserver: class {
                constructor(callback) { page.on_change = callback; }
                observe(icon) { page.observed.add(icon); }
                unobserve(icon) { page.observed.delete(icon); }
            },
            film_frame: (link) => { page.asked.push(link); return frame(link); },
            photo_preview: async (link, size) => { page.asked.push(link); return 'photo of ' + size; },
            dom: () => page.open_films,
        }, async () => {
            page.open = () => setup_previews(rows, uitype);
            page.open();
            try { await use(page); } finally { forget_previews(); }
        });
    };
    const sources = (page) => page.icons.map((icon) => icon.src).join();

    QUnit.module('setup_previews', { beforeEach: () => forget_previews() }, function() {
        QUnit.test('nothing in a default directory', (assert) => directory([['a.mkv']], async ({ icons, observed }) => {
            assert.equal(observed.size, 0);
            assert.equal(icons[0].classes.length, 0);
        }, { uitype: 'default' }));
        QUnit.test('only the films, only on screen, once', (assert) => directory([['a.mkv'], ['b.txt'], ['c.MP4'], ['d.avi'], ['e/']], async (page) => {
            assert.equal(page.icons.map((icon) => icon.classes.join()).join('|'), 'preview||preview|preview|');
            assert.equal(page.asked.length, 0, 'nothing before it is on screen');
            page.scroll(0, 1, 2);
            await settled();
            assert.equal(sources(page), 'frame of a.mkv,icon,frame of c.MP4,icon,icon');
            page.scroll(3);
            page.scroll(0, 2, 3);
            await settled();
            assert.equal(page.asked.join(), 'a.mkv,c.MP4,d.avi');
        }));
        QUnit.test('photos too, on any TV', async function(assert) {
            await with_globals({ Hisense: {}, VideoDecoder: undefined }, () => directory([['a.JPG', '7'], ['b.mkv'], ['c.webp', '8']], async (page) => {
                page.scroll(0, 1, 2);
                await settled();
                assert.equal(sources(page), 'photo of 7,icon,photo of 8');
            }));
        });
        QUnit.test('kept by the browser, until the film changes', (assert) => {
            const files = [['a.mkv', '10', '20']];
            return directory(files, async (page) => {
                page.scroll(0);
                await settled();
                page.icons[0].src = 'icon';
                page.open();
                assert.equal(sources(page), 'frame of a.mkv');
                assert.equal(page.observed.size, 0);
                files[0] = ['a.mkv', '10', '21'];
                await directory(files, async (changed) => assert.equal(changed.observed.size, 1));
            });
        });
        QUnit.test('one at a time, and not the ones that left the screen', (assert) => {
            let running = 0, most = 0;
            const frame = async () => { most = Math.max(most, ++running); await settled(); running--; return 'frame'; };
            return directory([['a.mkv'], ['b.mkv'], ['c.mkv']], async (page) => {
                page.scroll(0, 1);
                page.scroll(1, 2);
                page.scroll(2);
                for (let i = 0; i < 5; i++) { await settled(); }
                assert.equal(page.asked.join(), 'a.mkv,c.mkv');
                assert.equal(most, 1);
            }, { frame });
        });
        QUnit.test('none while a film is open, then again', (assert) => directory([['a.mkv']], async (page) => {
            page.open_films = ['player'];
            page.scroll(0);
            await settled();
            assert.equal(page.asked.length, 0);
            page.open_films = [];
            page.scroll(0);
            await settled();
            assert.equal(page.asked.join(), 'a.mkv');
        }));
        QUnit.test('a film that fails does not stop the others, and is not kept', (assert) => directory([['a.avi'], ['b.mkv']], async (page) => {
            page.scroll(0, 1);
            await settled();
            assert.equal(sources(page), 'icon,frame of b.mkv');
            page.open();
            assert.equal(page.observed.size, 1);
        }, { frame: async (link) => { if (link == 'a.avi') { throw new Error('codec'); } return 'frame of ' + link; } }));
    });

    QUnit.test('previews go on once the film is closed', async function(assert) {
        const listeners = {}, original = document.addEventListener;
        document.addEventListener = (type, listener) => { listeners[type] = listener; };
        try {
            await directory([['a.mkv'], ['b.mkv']], async (page) => {
                page.open_films = ['a film'];
                page.scroll(0, 1);
                await settled();
                assert.equal(page.asked.length, 0);
                page.open_films = [];
                listeners.focusin();
                await settled();
                assert.equal(page.asked.join(), 'a.mkv,b.mkv');
            });
        } finally { document.addEventListener = original; }
    });

    QUnit.module('keep', function() {
        QUnit.test('forget_previews, only them', function(assert) {
            localStorage.setItem('of another page', 'a');
            keep(PREVIEW_KEY + 'a', 'frame');
            forget_previews();
            assert.equal(localStorage.getItem(PREVIEW_KEY + 'a'), null);
            assert.equal(localStorage.getItem('of another page'), 'a');
            localStorage.removeItem('of another page');
        });
        QUnit.test('starts again when there is no more room', function(assert) {
            keep(PREVIEW_KEY + 'big', 'x'.repeat(4e6));
            const store = Object.getPrototypeOf(localStorage), original = store.setItem;
            store.setItem = function(key, value) { // a browser does it by itself, node does not
                if (Object.keys(this).some((other) => other.endsWith('big'))) { throw new Error('QuotaExceededError'); }
                original.call(this, key, value);
            };
            try { keep(PREVIEW_KEY + 'new', 'frame'); } finally { store.setItem = original; }
            assert.equal(localStorage.getItem(PREVIEW_KEY + 'big'), null);
            assert.equal(localStorage.getItem(PREVIEW_KEY + 'new'), 'frame');
            forget_previews();
        });
    });

    QUnit.module('film_frame', function() {
        // a <video> that answers `src` with an event, and a <canvas>
        // colors: of the 2 pixels a canvas has once the film is drawn, then once its WebGL copy is
        const with_film = ({ on_src = 'loadeddata', colors = [[1, 2]], ...size }, use) => {
            const listeners = {}, log = [];
            const video = {
                videoWidth: 1920, videoHeight: 800, ...size,
                addEventListener: (name, listener) => { listeners[name] = listener; },
                set src(link) { log.push('open'); Promise.resolve().then(() => (listeners[on_src] || (() => {}))()); },
                removeAttribute: (name) => log.push('no ' + name), load: () => log.push('stop'),
            };
            const canvas = (props) => ({ ...props, toDataURL: () => 'data:', getContext: () => ({
                drawImage: (from, ...place) => log.push('draw ' + (from == video ? '' : from + ' ') + place.join()),
                getImageData: () => ({ data: new Uint8ClampedArray(Uint32Array.from(colors.shift()).buffer) }),
            }) });
            return with_globals({
                el: (tag, props) => tag == 'video' ? video : canvas(props),
                range_reader: (link) => link, webgl_copy: () => 'copy', FORMATS: { mkv: { frame: async (read) => { log.push('read ' + read); return new Uint8Array(1); } } },
            }, () => use(log));
        };
        QUnit.test('small, then the decoder is free', (assert) => with_film({}, async (log) => {
            assert.equal(await film_frame('a.mkv'), 'data:');
            assert.equal(log.join('|'), 'read a.mkv|open|draw 0,0,240,100|no src|stop');
        }));
        QUnit.test('a canvas that stays black, WebGL has the picture', (assert) => with_film({ colors: [[0, 0], [1, 2]] }, async (log) => {
            assert.equal(await film_frame('a.mkv'), 'data:');
            assert.equal(log.join('|'), 'read a.mkv|open|draw 0,0,240,100|draw copy 0,0,240,100|no src|stop');
        }));
        QUnit.test('a blank frame is not a preview', (assert) => with_film({ colors: [[7, 7], [7, 7]] }, async (log) => {
            await assert.rejects(film_frame('a.mkv'), /a blank frame/);
            assert.equal(log[log.length - 1], 'stop');
        }));
        QUnit[document.createElement('canvas').getContext && document.createElement('canvas').getContext('webgl') ? 'test' : 'skip']('webgl_copy, a real one', function(assert) { // in a browser with WebGL
            const source = el('canvas', { width: 3, height: 2 }), context = source.getContext('2d');
            const COLORS = ['#ff0000', '#00ff00', '#0000ff', '#ffffff', '#000000', '#ffff00'];
            COLORS.forEach((color, i) => { context.fillStyle = color; context.fillRect(i % 3, i / 3 | 0, 1, 1); });
            const copy = webgl_copy(Object.assign(source, { videoWidth: 3, videoHeight: 2 }));
            assert.deepEqual([...copy.getContext('2d').getImageData(0, 0, 3, 2).data], [...context.getImageData(0, 0, 3, 2).data]);
            const wide = webgl_copy(Object.assign(source, { videoWidth: 5, videoHeight: 4 }));
            assert.deepEqual([wide.width, wide.height], [3, 2], 'only the picture of a film that says it is larger');
        });
        QUnit.test('cannot be played', (assert) => with_film({ on_src: 'error' }, async (log) => {
            await assert.rejects(film_frame('a.mkv'), /cannot be played/);
            assert.equal(log.slice(-2).join('|'), 'no src|stop');
        }));
        QUnit.test('no answer', (assert) => with_globals({ PREVIEW_TIMEOUT_MS: 1 }, () => with_film({ on_src: 'nothing' }, async (log) => {
            await assert.rejects(film_frame('a.mkv'), /no answer/);
            assert.equal(log[log.length - 1], 'stop');
        })));
        QUnit.test('a format without index asks nothing', (assert) => with_film({}, async (log) => {
            await assert.rejects(film_frame('a.avi'), /no preview of this format/);
            assert.equal(log.length, 0);
        }));
    });

    QUnit.module('photos', function() {
        // a .jpg from a camera: its tags are numbers of 2 (type 3) or 4 bytes (type 4), written from the left or from the right
        const camera_photo = ({ small = [], orientation = 1, is_little = false, before = [] }) => {
            const number = (value, size) => { const bytes = bytes_of_number(value).slice(4 - size); return is_little ? bytes.reverse() : bytes; };
            const tag = (id, value, size) => [...number(id, 2), ...number(size == 2 ? 3 : 4, 2), ...number(1, 4), ...number(value, size), ...Array(4 - size).fill(0)];
            const tags = (next, ...all) => [...number(all.length, 2), ...all.flatMap((one) => one), ...number(next, 4)];
            const first = (next) => tags(next, tag(0x0100, 9, 4), tag(0x0112, orientation, 2)), second = 8 + first(0).length;
            const place = (at) => tags(0, tag(0x0201, at, 4), tag(0x0202, small.length, 4)), at = second + place(0).length;
            const exif = [...(is_little ? [0x49, 0x49, 42, 0] : [0x4D, 0x4D, 0, 42]), ...number(8, 4), ...first(small.length ? second : 0), ...(small.length ? [...place(at), ...small] : [])];
            const part = (type, ...content) => [0xFF, type, ...bytes_of_number(content.length + 2).slice(2), ...content];
            return new Uint8Array([0xFF, 0xD8, ...before.flatMap((text) => part(0xE1, ...new TextEncoder().encode(text))), ...part(0xE1, 0x45, 0x78, 0x69, 0x66, 0, 0, ...exif), 0xFF, 0xDA, 1, 2, 3]);
        };
        QUnit.test('exif_of', function(assert) {
            const check = (photo, ...expected) => { const { small, turns } = exif_of(photo); assert.deepEqual([small && small.join(), turns], expected); };
            for (const is_little of [false, true]) {
                check(camera_photo({ is_little, small: [5, 6, 7] }), '5,6,7', 0);
                check(camera_photo({ is_little, small: [5, 6, 7], orientation: 6 }), '5,6,7', 1);
            }
            check(camera_photo({ small: [5], orientation: 3, before: ['http://ns.adobe.com/xap/1.0/', 'x'] }), '5', 2);
            check(camera_photo({ small: [5], orientation: 8 }), '5', 3);
            check(camera_photo({}), undefined, 0);
            check(new Uint8Array([0xFF, 0xD8, 0xFF, 0xDB, 0, 4, 1, 2, 0xFF]), undefined, undefined);
            check(new TextEncoder().encode('\x89PNG, or anything'), undefined, undefined);
            check(new Uint8Array(), undefined, undefined);
        });
        QUnit.test('photo_details', function(assert) {
            // an EXIF part written by another program (PIL)
            const photo = new Uint8Array('ffd8ffe1011a4578696600004d4d002a00000008000401100002000000080000003e0112000300000001000100008769000400000001000000468825000400000001000000ac00000000506978656c2037000005829a00050000000100000088829d00050000000100000090882700030000000100640000900300020000001400000098a405000300000001001a000000000000000000010000007d0000000900000005323032343a30373a31342031383a33323a303500000400010002000000024e0000000002000500000003000000e20003000200000002570000000004000500000003000000fa0000000000000030000000010000003300000001000002f40000001900000002000000010000001100000001000000c900000005'.match(/../g).map((byte) => parseInt(byte, 16)));
            assert.deepEqual(photo_details(exif_of(photo)), { text: '2024-07-14 18:32   Pixel 7   1/125 s   f/1.8   ISO 100   26 mm', place: [48.8584, -2.2945] });

            const details = (camera, shot, gps) => photo_details({ photo: { 0x0110: camera, 0x8769: 'shot', 0x8825: 'gps' }, read_tags: (part) => ({ shot, gps })[part] });
            assert.deepEqual(details('X100', { 0x829A: [2.5], 0x920A: [23.04] }, { 1: 'S', 2: [33, 51, 24], 3: 'E', 4: [151, 12, 0] }), { text: 'X100   2.5 s   23 mm', place: [-33.85667, 151.2] });
            assert.deepEqual(details('', { 0x9003: '0000:00:00 00:00:00', 0x829A: [NaN], 0x829D: [NaN] }, { 1: 'N', 2: [0, 0, 0], 3: 'E', 4: [0, 0, 0] }), { text: '' }, 'what the camera did not know');
            assert.deepEqual(details('X', {}, { 2: [NaN, NaN, NaN], 4: [1, 2, 3] }), { text: 'X' });
            assert.deepEqual(photo_details({ photo: { 0x0110: 'X' } }), { text: 'X' });
            assert.deepEqual([camera_photo({}), new Uint8Array()].map((bytes) => photo_details(exif_of(bytes))), [{ text: '' }, { text: '' }]);
        });
        // [bytes asked, bytes shown, its size]
        const preview_of = async (photo, size) => {
            const log = [];
            await with_globals({
                range_reader: () => async (at, size) => { log.push(at + '-' + size); return photo.subarray(at, at + size); },
                Blob: class { constructor([bytes]) { log.push(bytes.length); } },
                URL: { createObjectURL: () => 'url', revokeObjectURL: () => log.push('freed') },
                el: () => ({ naturalWidth: 160, naturalHeight: 120, decode: async () => {} }), turned: () => 'turned',
                small_picture: (img, shape) => (img == 'turned' ? 'turned ' : '') + shape,
            }, async () => { log.push(await photo_preview('a.jpg', size).catch((error) => error.message)); });
            return log.join();
        };
        QUnit.test('photo_preview, never reads a big photo', async function(assert) {
            const photo = camera_photo({ small: Array(500).fill(1), orientation: 6 });
            assert.equal(await preview_of(photo, '8000000'), '0-66000,500,freed,turned 1.3333333333333333');
            assert.equal(await preview_of(camera_photo({ small: [1] }), '8000000'), '0-66000,1,freed,0.75');
            assert.equal(await preview_of(camera_photo({}), '8000000'), '0-66000,a big photo without a small one inside');
            assert.equal(await preview_of(new Uint8Array(1000), '1000'), '0-1000,1000,freed,0.75', 'a small one is read whole');
        });
        QUnit[typeof window == 'undefined' ? 'skip' : 'test']('photo_preview, a real one', async function(assert) { // in a browser
            // red on the left, blue on the right
            const canvas = el('canvas', { width: 160, height: 120 }), context = canvas.getContext('2d');
            context.fillStyle = '#f00'; context.fillRect(0, 0, 80, 120); context.fillStyle = '#00f'; context.fillRect(80, 0, 80, 120);
            const small = new Uint8Array(await (await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg'))).arrayBuffer());
            const seen = async (orientation) => {
                let img;
                const photo = camera_photo({ small, orientation });
                await with_globals({ range_reader: () => async () => photo }, async () => { img = el('img', { src: await photo_preview('a.jpg', 5e6) }); });
                await img.decode();
                const { width, height } = img, shown = el('canvas', { width, height }).getContext('2d');
                shown.drawImage(img, 0, 0);
                const color = (x, y) => { const [red, , blue] = shown.getImageData(x, y, 1, 1).data; return red > blue ? 'red' : 'blue'; };
                return [width, height, 'left ' + color(9, height / 2), 'right ' + color(width - 9, height / 2), 'top ' + color(width / 2, 9), 'bottom ' + color(width / 2, height - 9)].join();
            };
            assert.ok(/^240,180,left red,right blue/.test(await seen(1)));
            assert.ok(/^240,180,left blue,right red/.test(await seen(3)));
            assert.ok(/^240,320,.*top red,bottom blue$/.test(await seen(6)));
            assert.ok(/^240,320,.*top blue,bottom red$/.test(await seen(8)));
        });
    });

    QUnit.module('on a Hisense TV', function() {
        QUnit.test('previews with VideoDecoder only', async function(assert) {
            const observed = [];
            for (const VideoDecoder of [undefined, class {}]) {
                await with_globals({ Hisense: {}, VideoDecoder }, () => directory([['a.mkv']], async (page) => observed.push(page.observed.size)));
            }
            assert.equal(observed.join(), '0,1');
        });

        const encode = (text) => new TextEncoder().encode(text), write = (id, ...parts) => mkv_write(MKV_ID[id], ...parts), box = mp4_write;
        const mkv = (codec) => joined(mkv_write(0x1A45DFA3, [7]), write('segment', write('info', [1]),
            write('tracks', write('track', write('codec', encode(codec)), write('codec_private', [1, 100, 0, 41, 9]))),
            write('cluster', write('timestamp', [0]), write('simple_block', [0x81, 0, 0, 0x80], [5, 6]), write('simple_block', [0x81, 0, 40, 0x80], [5, 6]))));
        const mp4 = (codec) => joined(box('ftyp', [1]), box('mdat', [5, 6]), box('moov', box('trak', box('mdia', box('minf', box('stbl',
            box('stsd', new Uint8Array(8), box(codec, new Uint8Array(78), box('pasp', [1]), box('avcC', [1, 100, 0, 41, 9])))))))));
        // a decoder that says what it was given
        const decode = async (film, refusal) => {
            const log = [];
            const VideoDecoder = class {
                constructor(on) { Object.assign(this, on); }
                configure({ codec, description }) { log.push(codec, (description || []).join()); }
                decode({ type, data }) { log.push(type, data.join()); if (!refusal) { this.output({ displayWidth: 1920, displayHeight: 960, close: () => log.push('frame closed') }); } }
                flush() { return refusal ? Promise.reject(refusal) : Promise.resolve(); }
                close() { log.push('closed'); }
            };
            await with_globals({
                VideoDecoder, EncodedVideoChunk: class { constructor(chunk) { Object.assign(this, chunk); } }, small_picture: (frame, shape) => 'picture ' + shape,
            }, async () => log.push(await decoded_picture(film)));
            return log.join('|');
        };
        QUnit.test('H.264, in both formats', async function(assert) {
            const expected = 'avc1.640029|1,100,0,41,9|key|5,6|closed|frame closed|picture 0.5';
            assert.equal(await decode(mkv_parts(mkv('V_MPEG4/ISO/AVC'))), expected);
            assert.equal(await decode(mp4_parts(mp4('avc1'))), expected);
        });
        QUnit.test('others need no description', async function(assert) {
            assert.equal(await decode(mkv_parts(mkv('V_VP8'))), 'vp8||key|5,6|closed|frame closed|picture 0.5');
            assert.ok(/^av01/.test(await decode(mp4_parts(mp4('av01')))));
        });
        QUnit.test('what it cannot decode', async function(assert) {
            await assert.rejects(decode(mkv_parts(mkv('V_MPEGH/ISO/HEVC'))), /cannot decode V_MPEGH/);
            await assert.rejects(decode(mp4_parts(mp4('avc1')), new Error('refused')), /refused/);
        });
    });

    // films of 30 key frames, one per second, each filled with its number
    const FRAMES = [...Array(30).keys()], SIZE = 5000;
    const reader_of = (film) => {
        const read = async (at, size) => { read.asked += size; return film.subarray(at, at + size); };
        return Object.assign(read, { asked: 0 });
    };

    QUnit.module('mkv_frame', function() {
        const write = (id, ...parts) => mkv_write(MKV_ID[id], ...parts), number = bytes_of_number;
        const film = ({ has_relative = true, in_group = false } = {}) => {
            const track = (id, type) => write('track', write('track_number', [id]), write('track_type', [type]), write('codec', [id]));
            const block = (id, fill, size) => {
                const content = [[0x80 | id, 1, 2, 0], new Uint8Array(size).fill(fill)];
                return in_group ? write('block_group', write('block', ...content)) : write('simple_block', ...content);
            };
            const sound = joined(write('timestamp', [9]), block(1, 0xFF, 100));
            const clusters = FRAMES.map((i) => write('cluster', sound, block(2, i, SIZE)));
            const info = write('info', write('timestamp_scale', number(1e6))), tracks = write('tracks', track(1, 2), track(2, 1));
            const seek = (id, at) => write('seek', write('seek_id', number(MKV_ID[id])), write('seek_position', number(at)));
            const seek_size = joined(write('seek_head', seek('info', 0), seek('tracks', 0), seek('cues', 0))).length;
            const start = seek_size + info.length + tracks.length;
            const cues = write('cues', ...FRAMES.map((i) => write('cue_point', write('cue_time', number(i * 1000)),
                ...[1, 2].map((id) => write('cue_positions', write('cue_track', [id]), write('cue_cluster', number(start + i * clusters[0].length)),
                    has_relative ? write('cue_relative', number(id == 2 ? sound.length : 0)) : [])))));
            return joined(mkv_write(0x1A45DFA3, [7]), write('segment',
                write('seek_head', seek('info', seek_size), seek('tracks', seek_size + info.length), seek('cues', start + clusters[0].length * 30)), info, tracks, ...clusters, cues));
        };
        const check = async (assert, options) => {
            const read = reader_of(film(options)), one = await mkv_frame(read);
            const [head, segment] = mkv_elements(one);
            assert.equal(head.data.join(), '7', 'the head of the film');
            const tracks = mkv_children(mkv_child(segment.data, 'tracks'), 'track');
            assert.equal(tracks.map((track) => mkv_child(track, 'track_number').join()).join('|'), '2', 'only the picture');
            const cluster = mkv_child(segment.data, 'cluster'), blocks = mkv_children(cluster, 'simple_block');
            assert.equal(mkv_child(cluster, 'timestamp').join(), '0');
            assert.equal(blocks.map((block) => block.subarray(0, 4).join()).join('|'), '130,0,0,128|130,0,40,128|130,0,80,128', 'track, time, key frame');
            assert.ok(blocks.every((block) => block.length == 4 + SIZE && block.subarray(4).every((byte) => byte == 3)), 'the frame at a tenth');
            return read.asked;
        };
        QUnit.test('one frame at a tenth of the film', (assert) => check(assert));
        QUnit.test('in a group', (assert) => check(assert, { in_group: true }));
        QUnit.test('an old film, without the place in the cluster', (assert) => check(assert, { has_relative: false }));
        QUnit.test('no index, not a film', async function(assert) {
            await assert.rejects(mkv_frame(reader_of(new Uint8Array(9999))), /no index/);
            await assert.rejects(mkv_frame(reader_of(new Uint8Array())), /no index/);
        });
    });

    QUnit.module('mp4_frame', function() {
        const box = mp4_write, table = (id, ...values) => box(id, ...[0, ...values].map(bytes_of_number));
        const header = (type) => box('hdlr', new Uint8Array(8), new TextEncoder().encode(type));
        const trak = (type, id, ...tables) => box('trak', table('tkhd', id), box('edts', [1]),
            box('mdia', table('mdhd', 0, 0, 1000, 0), header(type), box('minf', box('vmhd', [2]), box('dinf', [3]), box('stbl', ...tables))));
        const film = (...key_frames) => {
            const frames = FRAMES.map((i) => new Uint8Array(SIZE + i).fill(i)), mdat = box('mdat', ...frames);
            const samples = [table('stsd', 42), table('stts', 1, 30, 1000), table('ctts', 0), table('stsc', 1, 1, 30, 1),
                table('stsz', 0, 30, ...frames.map((frame) => frame.length)), table('stco', 1, 8)];
            return joined(mdat, box('moov', table('mvhd', 0, 0, 600), trak('soun', 1), trak('vide', 2, ...samples, key_frames.length ? table('stss', key_frames.length, ...key_frames) : [])));
        };
        const check = async (assert, expected, ...key_frames) => {
            const read = reader_of(film(...key_frames)), one = await mp4_frame(read);
            const moov = mp4_child(one, 'moov'), traks = mp4_children(moov, 'trak'), stbl = mp4_child(traks[0], 'mdia', 'minf', 'stbl');
            assert.equal(traks.length, 1, 'only the picture');
            assert.equal(mp4_type(traks[0]), 'vide');
            assert.equal(number_at(mp4_child(stbl, 'stsd'), 4), 42, 'the codec');
            assert.equal(mp4_child(traks[0], 'edts'), undefined, 'starts at once');
            const samples = mp4_samples(stbl);
            assert.equal(samples.map(({ size, time, duration }) => [size, time, duration].join()).join('|'), [0, 1000, 2000].map((time) => [SIZE + expected, time, 1000].join()).join('|'));
            assert.equal(new Set(samples.map(({ at }) => at)).size, 1, 'the frame is there once');
            const frame = one.subarray(samples[0].at, samples[0].at + samples[0].size);
            assert.ok(frame.length == SIZE + expected && frame.every((byte) => byte == expected), 'its bytes');
            assert.ok(read.asked < SIZE * 2, 'asked ' + read.asked);
        };
        QUnit.test('the key frame at a tenth of the film', (assert) => check(assert, 7, 1, 8, ...FRAMES.slice(10, 20)));
        QUnit.test('all are key frames', (assert) => check(assert, 3));
        QUnit.test('no index, not a film', async function(assert) {
            await assert.rejects(mp4_frame(reader_of(joined(box('moov', trak('vide', 1))))), /no index/, 'made of fragments');
            await assert.rejects(mp4_frame(reader_of(joined(box('moov', trak('soun', 1))))), /no index/, 'sound only');
            await assert.rejects(mp4_frame(reader_of(new Uint8Array(99))), /no index/);
        });
    });
}

if (typeof window !== 'undefined') {
    window.dyn_scripts[document.currentScript.src] = dynamic_script_load([base + 'main.js'])
    .then(() => dynamic_script_load([base + 'video.js'])).then(previews_tests);
}
