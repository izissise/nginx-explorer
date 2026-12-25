// The tests are in subtitles_tests(), called once main.js is loaded: in a browser
// by the bootstrap at the end of this file (qunit.html), without a browser by
// test/qunit.bats (node). No server and no film needed: the films are built here.

var g_this_script = 'inside_test';

function subtitles_tests() {
    QUnit.module('subtitle files', function() {
        QUnit.test('srt_files_of', function(assert) {
            const files = ['../', 'Film 1.mkv', 'Film 1.srt', 'Film 1.fr.SRT', 'Film 10.srt', 'Film 1.txt', 'film 1.srt'];
            const found = srt_files_of('Film 1.mkv', files);
            assert.equal(found.map((srt) => srt.file).join(), 'Film 1.srt,Film 1.fr.SRT');
            assert.equal(found.map((srt) => srt.label).join(), 'srt,fr.SRT');
        });

        QUnit.test('parse_srt', function(assert) {
            const lines = parse_srt('1\n00:00:01,500 --> 00:00:02,000\nOne, two\nthree\n\n2\n01:02:03.250 --> 01:02:04.000\n<i>Four</i>');
            assert.equal(lines.length, 2);
            assert.equal(lines[0].start, 1.5);
            assert.equal(lines[0].end, 2);
            assert.equal(lines[0].text, 'One, two\nthree');
            assert.equal(lines[1].start, 3723.25);
            assert.equal(lines[1].text, '<i>Four</i>');
        });
        QUnit.test('parse_srt, windows line breaks and styling', function(assert) {
            const lines = parse_srt('1\r\n00:00:01,000 --> 00:00:02,000\r\n{\\an8}One\r\ntwo\r\n\r\n2\r\n00:00:03,000 --> 00:00:04,000\r\nthree\r\n');
            assert.equal(lines.map((line) => line.text).join('|'), 'One\ntwo|three');
        });
        QUnit.test('parse_srt, only the damaged lines are lost', function(assert) {
            const lines = parse_srt([
                '1\nno time', '2\n00:00:05,000 --> 00:00:04,000\nends before it starts', '3\n00:00:01,000 --> 00:00:02,000\n',
                '4\nabc --> def\nnot a time', '\n\n5\n00:00:06,000 --> 00:00:07,000\ngood',
            ].join('\n\n'));
            assert.equal(lines.map((line) => line.text).join('|'), 'good');
            assert.equal(parse_srt('').length, 0);
        });

        QUnit.test('decode_text', function(assert) {
            assert.equal(decode_text(new Uint8Array([0xC3, 0xA9])), 'é', 'UTF-8');
            assert.equal(decode_text(new Uint8Array([0xEF, 0xBB, 0xBF, 0x61])), 'a', 'UTF-8 with a BOM');
            assert.equal(decode_text(new Uint8Array([0xE9, 0x9C])), 'éœ', 'windows-1252');
        });

        QUnit.test('ass_text', function(assert) {
            assert.equal(ass_text('0,0,Default,,0,0,0,,{\\an8}One, two\\Nthree\\hfour'), 'One, two\nthree four');
            assert.equal(ass_text('0,0,Default,,0,0,0,,{\\an5\\p1}m 0 0 l 100 0'), '', 'a drawing');
            assert.equal(ass_text('0,0,Default'), '', 'cut short');
        });
    });

    // a server that has one answer, and remembers what it was asked
    const with_server = async (answer, use) => {
        const original = globalThis.fetch, asked = [];
        globalThis.fetch = async (url, options) => { asked.push([url, options?.headers?.Range]); return answer; };
        try { await use(asked); } finally { globalThis.fetch = original; }
    };

    QUnit.module('subtitle requests', function() {
        QUnit.test('range_reader', (assert) => with_server(new Response('abc', { status: 206 }), async (asked) => {
            const bytes = await range_reader('100% #1.mkv')(10, 3);
            assert.equal(bytes.join(), '97,98,99');
            assert.equal(asked.join(), '100%25%20%231.mkv,bytes=10-12');
        }));
        QUnit.test('range_reader, never reads a whole film', function(assert) {
            const answer = new Response('the whole film', { status: 200 });
            return with_server(answer, async () => {
                await assert.rejects(range_reader('film.mkv')(0, 3), /no partial content \(200\)/);
                await assert.rejects(answer.text(), 'the download was stopped');
            });
        });
        QUnit.test('fetch_srt', (assert) => with_server(new Response('1\n00:00:01,000 --> 00:00:02,000\none'), async () => {
            assert.equal((await fetch_srt('film.srt'))[0].text, 'one');
        }));
        QUnit.test('fetch_srt, refused', (assert) => with_server(new Response('<html>', { status: 401 }), () =>
            assert.rejects(fetch_srt('film.srt'), /refused \(401\)/)));
    });

    /* A small .mkv maker */

    const bytes_of = (text) => [...new TextEncoder().encode(text)];
    const number = (value) => [24, 16, 8, 0].map((shift) => (value >> shift) & 0xFF);
    const element = (id, ...content) => {
        const data = content.flat(Infinity);
        return [...id.toString(16).match(/../g).map((byte) => parseInt(byte, 16)), 0x10, ...number(data.length).slice(1), ...data]; // size on 4 bytes
    };
    const optional = (id, value, to_bytes) => value === undefined ? [] : element(id, to_bytes(value));
    const track = ({ id = 1, type = 17, codec = 'S_TEXT/UTF8', language, name, encoding }) => element(MKV_ID.track,
        element(MKV_ID.track_number, id), element(MKV_ID.track_type, type), element(MKV_ID.codec, bytes_of(codec)),
        optional(MKV_ID.language, language, bytes_of), optional(MKV_ID.name, name, bytes_of),
        encoding ? element(MKV_ID.encodings, element(MKV_ID.encoding, encoding)) : []);
    const ZLIB = element(MKV_ID.compression, element(MKV_ID.compression_algorithm, 0));

    // Lines are in a cluster each, after something else; the index comes last, further than the first read
    const film = ({ tracks = [{}], lines = [], scale, has_index = true }) => {
        const VOID = 0xEC, CLUSTER = 0x1F43B675, SIMPLE_BLOCK = 0xA3, OTHER = element(0xE7, 0);
        const head = {
            info: element(MKV_ID.info, optional(MKV_ID.timestamp_scale, scale, number)),
            tracks: element(MKV_ID.tracks, tracks.map(track)),
            padding: element(VOID, new Array(MKV_START_BYTES).fill(0)),
        };
        const seek = (id, at) => element(MKV_ID.seek, element(MKV_ID.seek_id, number(id)), element(MKV_ID.seek_position, number(at)));
        const seek_head_size = element(MKV_ID.seek_head, [1, 2, 3].slice(has_index ? 0 : 1).map(() => seek(0, 0))).length;
        let at = seek_head_size + head.info.length + head.tracks.length + head.padding.length;
        const clusters = [], cues = [];
        for (const { id = 1, time, payload, text, duration, cue_duration, has_place = true } of lines) {
            const block = [0x80 | id, 0, 0, 0, payload ? [...payload] : bytes_of(text)];
            const cluster = element(CLUSTER, OTHER, duration === undefined ? element(SIMPLE_BLOCK, block)
                : element(MKV_ID.block_group, element(MKV_ID.block, block), element(MKV_ID.block_duration, number(duration))));
            cues.push(element(MKV_ID.cue_point, element(MKV_ID.cue_time, number(time)), element(MKV_ID.cue_positions,
                element(MKV_ID.cue_track, id), element(MKV_ID.cue_cluster, number(at)),
                has_place ? element(MKV_ID.cue_relative, OTHER.length) : [], optional(MKV_ID.cue_duration, cue_duration, number))));
            clusters.push(cluster);
            at += cluster.length;
        }
        const seek_head = element(MKV_ID.seek_head, seek(MKV_ID.info, seek_head_size), seek(MKV_ID.tracks, seek_head_size + head.info.length),
            has_index ? seek(MKV_ID.cues, at) : []);
        return new Uint8Array([element(0x1A45DFA3, 0),
            element(MKV_ID.segment, seek_head, head.info, head.tracks, head.padding, clusters, element(MKV_ID.cues, cues))].flat(Infinity));
    };
    const subtitles_of = (description) => {
        const bytes = film(description);
        return mkv_subtitles(async (at, size) => bytes.subarray(at, at + size));
    };
    const texts_of = async (track) => (await Promise.all(track.lines.map((line) => line.read()))).map((line) => line.text).join('|');

    QUnit.module('mkv_subtitles', function() {
        QUnit.test('two tracks among others, lines mixed', async function(assert) {
            const [french, english, ...others] = await subtitles_of({
                tracks: [{ id: 1, type: 1, codec: 'V_MPEG4/ISO/AVC' }, { id: 2, type: 2, codec: 'A_AAC' }, { id: 3, language: 'fre' }, { id: 4, language: 'eng', name: 'SDH' }],
                lines: [{ id: 1, time: 0, text: 'picture' }, { id: 3, time: 1000, text: 'Été', duration: 500 }, { id: 4, time: 1000, text: 'Summer', duration: 500 }, { id: 3, time: 2000, text: 'Hiver', duration: 500 }],
            });
            assert.equal(others.length, 0);
            assert.equal(french.label, 'fre');
            assert.equal(english.label, 'eng SDH');
            assert.equal(await texts_of(french), 'Été|Hiver');
            assert.equal(await texts_of(english), 'Summer');
        });
        QUnit.test('times', async function(assert) {
            const [{ lines }] = await subtitles_of({ lines: [
                { time: 2000, text: 'in the block', duration: 1500, cue_duration: 9000 },
                { time: 5000, text: 'in the index', cue_duration: 2500 },
                { time: 9000, text: 'nowhere' },
            ] });
            const read = await Promise.all(lines.map((line) => line.read()));
            assert.equal(read.map((line) => line.start).join(), '2,5,9');
            assert.equal(read.map((line) => line.end).join(), [3.5, 7.5, 9 + MKV_DEFAULT_LINE_SECONDS].join());
        });
        QUnit.test('times that are not in milliseconds', async function(assert) {
            const [{ lines: [line] }] = await subtitles_of({ scale: 100000, lines: [{ time: 20000, text: 'a', duration: 5000 }] });
            const { start, end } = await line.read();
            assert.equal(start.toFixed(3), '2.000');
            assert.equal(end.toFixed(3), '2.500');
        });
        QUnit.test('names', async function(assert) {
            const tracks = await subtitles_of({ tracks: [{ id: 1 }, { id: 2, language: 'und' }, { id: 3, language: 'und', name: 'Forced' }] });
            assert.equal(tracks.map((track) => track.label).join(), 'eng,track 2,Forced');
        });
        QUnit.test('ASS and SSA', async function(assert) {
            const tracks = await subtitles_of({ tracks: [{ id: 1, codec: 'S_TEXT/ASS' }, { id: 2, codec: 'S_TEXT/SSA' }], lines: [1, 2].map((id) =>
                ({ id, time: 1000, text: '0,0,Default,,0,0,0,,{\\i1}One, two\\Nthree', duration: 500 })) });
            assert.equal(await texts_of(tracks[0]), 'One, two\nthree');
            assert.equal(await texts_of(tracks[1]), 'One, two\nthree');
        });
        QUnit.test('compressed', async function(assert) {
            const stream = new Blob(['Été']).stream().pipeThrough(new CompressionStream('deflate'));
            const payload = new Uint8Array(await new Response(stream).arrayBuffer());
            const [track] = await subtitles_of({ tracks: [{ encoding: ZLIB }], lines: [{ time: 1000, payload, duration: 500 }] });
            assert.equal(await texts_of(track), 'Été');
        });
        QUnit.test('a line longer than the first read', async function(assert) {
            const text = 'x'.repeat(MKV_LINE_BYTES * 3);
            const [track] = await subtitles_of({ lines: [{ time: 1000, text, duration: 500 }] });
            assert.equal(await texts_of(track), text);
        });
        QUnit.test('tracks that cannot be read here are listed, not readable', async function(assert) {
            const [LZO, ENCRYPTED] = [element(MKV_ID.compression, element(MKV_ID.compression_algorithm, 2)), element(0x5035, 0)];
            const tracks = await subtitles_of({
                tracks: [{ id: 1, codec: 'S_HDMV/PGS' }, { id: 2, encoding: LZO }, { id: 3, encoding: ENCRYPTED }, { id: 4 }, { id: 5 }],
                lines: [1, 2, 3, 4, 5].map((id) => ({ id, time: 1000, text: 'a', duration: 500, has_place: id != 4 })),
            });
            assert.equal(tracks.map((track) => track.is_readable).join(), 'false,false,false,false,true');
        });
        QUnit.test('not a film, or no index', async function(assert) {
            const read_from = (bytes) => async (at, size) => bytes.subarray(at, at + size);
            assert.equal((await subtitles_of({ has_index: false, lines: [{ time: 0, text: 'a' }] })).length, 0);
            assert.equal((await mkv_subtitles(read_from(new Uint8Array()))).length, 0, 'empty');
            assert.equal((await mkv_subtitles(read_from(new Uint8Array(9999)))).length, 0, 'zeros');
            assert.equal((await mkv_subtitles(read_from(new Uint8Array(9999).fill(0xFF)))).length, 0, 'ones');
            assert.equal((await mkv_subtitles(read_from(new Uint8Array(bytes_of('<html>login</html>'))))).length, 0, 'a page');
        });
        QUnit.test('reads small parts only', async function(assert) {
            const bytes = film({ lines: [{ time: 1000, text: 'a', duration: 500 }] }), sizes = [];
            const [track] = await mkv_subtitles(async (at, size) => { sizes.push(size); return bytes.subarray(at, at + size); });
            await track.lines[0].read();
            assert.ok(Math.max(...sizes) <= MKV_START_BYTES, sizes.join());
        });
        QUnit.test('a refused request is an error', (assert) =>
            assert.rejects(mkv_subtitles(async () => { throw new Error('401'); }), /401/));
    });

    /* A <video> with just what the player uses */

    const fake_target = (object = {}) => {
        const listeners = [];
        return Object.assign(object, {
            addEventListener: (type, listener) => listeners.push([type, listener]),
            send: (type) => listeners.filter(([t]) => t == type).forEach(([, listener]) => listener()),
        });
    };
    const fake_track = (label, language = '') => ({ label, language, mode: 'disabled', cues: [], addCue(cue) { this.cues.push(cue); } });
    const fake_video = () => {
        const video = fake_target({ currentTime: 0, textTracks: fake_target([]) });
        video.add = (track) => { video.textTracks.push(track); video.textTracks.send('addtrack'); };
        video.addTextTrack = (kind, label) => {
            const track = fake_track(label);
            video.textTracks.push(track);
            Promise.resolve().then(() => video.textTracks.send('addtrack')); // later, like a browser
            return track;
        };
        return video;
    };
    const showing = (video) => video.textTracks.filter((track) => track.mode == 'showing').map((track) => track.label || track.language).join();
    const settled = () => new Promise((resolve) => { const { port1, port2 } = new MessageChannel(); port1.onmessage = () => { port1.close(); resolve(); }; port2.postMessage(''); });
    const text_line = (start, text = String(start)) => ({ start, end: start + 2, text });
    const film_line = (start, read = async () => text_line(start)) => ({ start, end: start + 2, read });
    const inside = (label, lines = [], is_readable = true) => ({ label, lines, is_readable });
    globalThis.VTTCue ??= class { constructor(start, end, text) { Object.assign(this, { startTime: start, endTime: end, text }); } };

    QUnit.module('line_loader', function() {
        const loader_for = (lines) => {
            const video = fake_video(), track = fake_track('fre');
            return { video, track, load: line_loader(video, track, lines), texts: () => track.cues.map((cue) => cue.text).join() };
        };
        QUnit.test('from the current line to the next minute, once', async function(assert) {
            const { video, load, texts } = loader_for([0, 9, 10, 40, 69, 71, 500].map((start) => film_line(start)));
            video.currentTime = 10;
            await load();
            assert.equal(texts(), '9,10,40,69');
            await load();
            assert.equal(texts(), '9,10,40,69', 'nothing twice');
            video.currentTime = 500;
            await load();
            assert.equal(texts(), '9,10,40,69,500', 'after a jump');
            video.currentTime = 0;
            await load();
            assert.equal(texts(), '9,10,40,69,500,0', 'and back');
        });
        QUnit.test('one request at a time', async function(assert) {
            let running = 0, most = 0;
            const read = (start) => async () => { most = Math.max(most, ++running); await settled(); running--; return text_line(start); };
            const { load, texts } = loader_for([1, 2, 3].map((start) => film_line(start, read(start))));
            await Promise.all([load(), load(), load()]);
            assert.equal(most, 1);
            assert.equal(texts(), '1,2,3');
        });
        QUnit.test('a jump goes before the lines that were next', async function(assert) {
            const { video, load, texts } = loader_for([film_line(1, async () => { video.currentTime = 300; return text_line(1); }), film_line(2), film_line(300)]);
            await load();
            assert.equal(texts(), '1,300');
        });
        QUnit.test('a line that fails, a line without text', async function(assert) {
            const { load, texts } = loader_for([film_line(1, async () => { throw new Error('429'); }), film_line(2, async () => text_line(2, '')), film_line(3)]);
            await load();
            assert.equal(texts(), '3');
        });
    });

    QUnit.module('subtitle_choice', function() {
        const player_with = () => {
            const video = fake_video(), button = {};
            return { video, button, subtitles: subtitle_choice(video, button), press: () => { button.onclick(); return showing(video); } };
        };
        QUnit.test('no subtitles at all', function(assert) {
            const { button, press } = player_with();
            assert.equal(button.value, '💬 -');
            assert.equal(press(), '');
            assert.equal(button.value, '💬 -');
        });
        QUnit.test('the button goes through all of them, one at a time', function(assert) {
            const { video, button, subtitles, press } = player_with();
            subtitles.add_file('srt', Promise.resolve([]));
            subtitles.add_file('fr.srt', Promise.resolve([]));
            subtitles.set_inside([inside('jpn')]);
            assert.equal(showing(video), 'srt', 'the first one is on');
            assert.equal(button.value, '💬 srt');
            assert.equal([press(), press(), press(), press()].join(), 'fr.srt,jpn,,srt');
        });
        QUnit.test('none stays none when others arrive or the film plays again', function(assert) {
            const { video, button, subtitles, press } = player_with();
            subtitles.add_file('srt', Promise.resolve([]));
            assert.equal(press(), '');
            subtitles.set_inside([inside('fre')]);
            video.add(fake_track('', 'eng'));
            video.send('playing');
            assert.equal(showing(video), '');
            assert.equal(button.value, '💬 -');
        });
        QUnit.test('a choice stays when others arrive', function(assert) {
            const { video, subtitles, press } = player_with();
            subtitles.add_file('srt', Promise.resolve([]));
            subtitles.add_file('fr.srt', Promise.resolve([]));
            press();
            subtitles.set_inside([inside('jpn')]);
            assert.equal(showing(video), 'fr.srt');
        });
        QUnit.test('the ones the browser lists are replaced by the ones read here', function(assert) {
            const { video, subtitles, press } = player_with();
            video.add(fake_track('', 'fre'));
            video.add(fake_track('', 'pgs'));
            assert.equal(showing(video), 'fre', 'until the film is read');
            subtitles.set_inside([inside('fre SDH'), inside('pictures', [], false)]);
            assert.equal(showing(video), 'fre SDH');
            assert.equal([press(), press(), press()].join(), 'pgs,,fre SDH', 'pictures are left to the browser');
        });
        QUnit.test('the ones of the browser see a change, a TV shows them otherwise', function(assert) {
            const { video, subtitles } = player_with(), modes = [];
            subtitles.add_file('srt', Promise.resolve([]));
            video.add(Object.defineProperty(fake_track('', 'fre'), 'mode', { set: (mode) => modes.push(mode) }));
            assert.equal(modes.join(), 'hidden,disabled');
        });
        QUnit.test('lines of a file', async function(assert) {
            const { video, subtitles } = player_with();
            await subtitles.add_file('srt', Promise.resolve([text_line(1), text_line(5)]));
            assert.equal(video.textTracks[0].cues.map((cue) => cue.text).join(), '1,5');
        });
        QUnit.test('a file that fails does not stop the others', async function(assert) {
            const { video, subtitles, press } = player_with();
            await subtitles.add_file('srt', Promise.reject(new Error('404')));
            await subtitles.add_file('fr.srt', Promise.resolve([text_line(1)]));
            assert.equal(press(), 'fr.srt');
            assert.equal(video.textTracks[1].cues.length, 1);
        });
        QUnit.test('only the chosen track of the film is read, as it plays', async function(assert) {
            const { video, subtitles, press } = player_with();
            subtitles.set_inside([inside('fre', [film_line(1), film_line(100)]), inside('eng', [film_line(1)])]);
            const cues = () => video.textTracks.map((track) => track.cues.length).join();
            await settled();
            assert.equal(cues(), '1,0');
            video.currentTime = 90;
            video.send('timeupdate');
            await settled();
            assert.equal(cues(), '2,0');
            video.currentTime = 0;
            press();
            await settled();
            assert.equal(cues(), '2,1');
        });
    });
}

if (typeof window !== 'undefined') {
    window.dyn_scripts[document.currentScript.src] = dynamic_script_load([base + 'main.js']).then(subtitles_tests);
}
