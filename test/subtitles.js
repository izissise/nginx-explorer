// The tests are in subtitles_tests(), called once main.js and video.js are loaded: in a browser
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
            assert.equal(decode_text(new Uint8Array([0xFF, 0xFE, 0xE9, 0])), 'é', 'UTF-16');
            assert.equal(decode_text(new Uint8Array([0xFE, 0xFF, 0, 0xE9])), 'é', 'UTF-16, the other way');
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
        globalThis.fetch = async (url, options) => { asked.push([url, ((options || {}).headers || {}).Range]); return answer; };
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
        // folders: { address: its files }, the language of the browser, the last subtitles chosen
        const found_in = async (film, files, folders, language = 'xx', chosen = '') => {
            const real = { fetch: globalThis.fetch, dom: globalThis.dom, browser_language: globalThis.browser_language };
            Object.assign(globalThis, {
                dom: () => files.map((link) => ({ querySelector: () => ({ dataset: { link } }) })), browser_language: () => language,
                fetch: async (url) => folders[url] ? new Response(['../', ...folders[url]].map((name) => `<a href="${name.split('/').map(encodeURIComponent).join('/')}">${name.slice(0, 9)}..&gt;</a>  21-May-2020 10:00  9\n`).join('')) : new Response('', { status: 404 }),
            });
            localStorage.setItem(SUBTITLES_KEY, chosen);
            try { return (await subtitle_files(film)).map(({ file, label }) => label + '=' + file); } finally { Object.assign(globalThis, real); localStorage.removeItem(SUBTITLES_KEY); }
        };
        QUnit.test('subtitle_files, a folder for each film', async function(assert) {
            const LANGUAGES = 'English Portuguese Arabic Czech Danish German Greek Spanish Spanish Finnish French Hebrew Hungarian Indonesian Italian Japanese Korean Bokmal Dutch Polish Portuguese Romanian Russian Swedish Thai Turkish Vietnamese Chinese Chinese'.split(' ');
            const NAME = 'The.Circle.S01E10 #1', FOLDER = 'Subs/' + NAME + '/', files = [NAME + '.mp4', 'The.Circle.S01E11.mp4', 'Subs/'];
            const folders = { 'Subs/': [NAME + '/', 'The.Circle.S01E11/'], 'Subs/The.Circle.S01E10%20%231/': LANGUAGES.map((name, i) => `${i + 2}_${name}.srt`).sort() }; // 10_ is before 2_, as nginx does
            const found = await found_in(files[0], files, folders);
            assert.equal(found.length, 29);
            assert.equal(found[0], `English=${FOLDER}2_English.srt`);
            assert.deepEqual([found[7], found[8], found[19], found[28]], [`Spanish=${FOLDER}9_Spanish.srt`, `Spanish 2=${FOLDER}10_Spanish.srt`, `Polish=${FOLDER}21_Polish.srt`, `Chinese 2=${FOLDER}30_Chinese.srt`]);
            const first = async (...wanted) => (await found_in(files[0], files, folders, ...wanted)).slice(0, 3).map((one) => one.split('=')[0]).join();
            assert.equal(await first('French'), 'French,English,Portuguese', 'the language of the browser');
            assert.equal(await first('French', 'Spanish 2'), 'Spanish 2,French,English', 'the last chosen');
            assert.equal(await first('French', 'fre SDH'), 'French,English,Portuguese', 'it was in another film');
        });
        QUnit.test('subtitle_files, in Extras/', async function(assert) {
            const files = ['a.mp4', 'b.mp4', 'Extras/'], subs = (path) => ({ [path]: ['a/', 'b/'], [path + 'a/']: ['10_French.srt', '2_English.srt'], [path + 'b/']: ['2_English.srt'] });
            const deep = { 'Extras/': ['Making of/', 'Private/', 'The.Show %.S01/', 'a.txt'], 'Extras/Making%20of/': ['film.mp4'], 'Extras/The.Show%20%25.S01/': ['RARBG.txt', 'Subs/'], ...subs('Extras/The.Show%20%25.S01/Subs/') };
            assert.deepEqual(await found_in('a.mp4', files, deep, 'French'), ['French=Extras/The.Show %.S01/Subs/a/10_French.srt', 'English=Extras/The.Show %.S01/Subs/a/2_English.srt'], 'in its folder; Private/ cannot be read');
            assert.deepEqual(await found_in('b.mp4', files, { 'Extras/': ['Subs/', 'x/'], ...subs('Extras/Subs/') }), ['English=Extras/Subs/b/2_English.srt']);
            assert.deepEqual(await found_in('b.mp4', files, { 'Extras/': ['x.mp4'] }), []);
            assert.deepEqual(await found_in('b.mp4', files, {}), []);
        });
        QUnit.test('subtitle_files, the other places', async function(assert) {
            const subs = { 'subs/': ['English.srt', 'a.fr.srt', 'a.nfo'] };
            assert.deepEqual(await found_in('a.mkv', ['a.mkv', 'a.srt', 'subs/', 'a.txt'], subs), ['srt=a.srt', 'fr.srt=subs/a.fr.srt', 'English=subs/English.srt'], 'one film');
            assert.deepEqual(await found_in('a.mkv', ['a.mkv', 'b.mkv', 'subs/'], subs), ['fr.srt=subs/a.fr.srt'], 'English.srt is of a or b');
            assert.deepEqual(await found_in('a.mkv', ['a.mkv', 'a.srt', 'Subs/'], {}), ['srt=a.srt'], 'a folder that cannot be read');
            assert.deepEqual(await found_in('a.mkv', ['a.mkv', 'Subs.srt', 'Submarine/'], {}), []);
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
    const track = ({ id = 1, type = 17, codec = 'S_TEXT/UTF8', language, name, encoding, header, details = [] }) => element(MKV_ID.track,
        element(MKV_ID.track_number, id), element(MKV_ID.track_type, type), element(MKV_ID.codec, bytes_of(codec)),
        optional(MKV_ID.language, language, bytes_of), optional(MKV_ID.name, name, bytes_of),
        optional(MKV_ID.codec_private, header, bytes_of), details, encoding ? element(MKV_ID.encodings, element(MKV_ID.encoding, encoding)) : []);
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
        QUnit.test('WebVTT', async function(assert) {
            const tracks = await subtitles_of({ tracks: [{ id: 1, codec: 'D_WEBVTT/SUBTITLES' }, { id: 2, codec: 'S_TEXT/WEBVTT' }], lines: [
                { id: 1, time: 1000, text: 'name\nline:0\nOne\ntwo', duration: 500 }, { id: 2, time: 1000, text: 'Three', duration: 500 }] });
            assert.equal(await texts_of(tracks[0]), 'One\ntwo');
            assert.equal(await texts_of(tracks[1]), 'Three');
        });
        QUnit.test('pictures, each one stays until the next', async function(assert) {
            const [{ lines, is_readable }] = await subtitles_of({ tracks: [{ codec: 'S_HDMV/PGS' }],
                lines: [{ time: 1000, payload: PGS }, { time: 9000, payload: [] }, { time: 30000, payload: PGS, duration: 2000, cue_duration: 2000 }] });
            assert.ok(is_readable);
            assert.equal(lines.map((line) => [line.start, line.end].join('-')).join(), '1-9,9-30,30-32');
            const { start, end, text, picture } = await lines[0].read();
            assert.equal([start, end, text].join(), '1,9,');
            assert.equal(picture().parts.length, 2);
            assert.equal((await lines[1].read()).picture().parts.length, 0, 'an empty one');
        });
        QUnit.test('a line longer than the first read', async function(assert) {
            const text = 'x'.repeat(MKV_LINE_BYTES * 3);
            const [track] = await subtitles_of({ lines: [{ time: 1000, text, duration: 500 }] });
            assert.equal(await texts_of(track), text);
        });
        QUnit.test('tracks that cannot be read here are listed, not readable', async function(assert) {
            const [LZO, ENCRYPTED] = [element(MKV_ID.compression, element(MKV_ID.compression_algorithm, 2)), element(0x5035, 0)];
            const tracks = await subtitles_of({
                tracks: [{ id: 1, codec: 'S_DVBSUB' }, { id: 2, encoding: LZO }, { id: 3, encoding: ENCRYPTED }, { id: 4 }, { id: 5 }],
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

    /* A small .mp4 maker */

    const short = (value) => number(value).slice(2);
    const box = (name, ...content) => { const data = content.flat(Infinity); return [...number(data.length + 8), ...bytes_of(name), ...data]; };
    const big_box = (name, ...content) => { const data = content.flat(Infinity); return [...number(1), ...bytes_of(name), ...number(0), ...number(data.length + 16), ...data]; };
    const table = (name, ...values) => box(name, number(0), values.flat().map(number));
    const tx3g = (text) => { const bytes = bytes_of(text); return [...short(bytes.length), ...bytes, ...(text ? box('styl', 0, 0) : [])]; };
    const FRE = 6 << 10 | 18 << 5 | 5;

    // samples: [duration in ms, bytes], `per_chunk` in each chunk; the index comes after the film
    const mp4_film = (tracks) => {
        const mdat = [], start = box('ftyp').length + 16;
        const traks = tracks.map(({ id, type = 'sbtl', format = 'tx3g', language = 0, name, samples = [], per_chunk = [1], edits, chapters, wide, entry = [] }, i) => {
            const offsets = [], sizes = samples.map(([, bytes]) => bytes.length);
            for (let at = 0, chunk = 0; at < samples.length; chunk++) {
                mdat.push(0xAA); // something else between the chunks
                offsets.push(start + mdat.length);
                for (const end = at + (per_chunk[chunk] || per_chunk[per_chunk.length - 1]); at < end && at < samples.length; at++) { mdat.push(...samples[at][1]); }
            }
            const is_same = new Set(sizes).size == 1;
            return box('trak',
                box('tkhd', number(0), number(0), number(0), number(id || i + 1)),
                chapters ? box('tref', box('chap', number(chapters))) : [],
                edits ? box('edts', table('elst', edits.length, edits.flatMap((edit) => [...edit, 0x10000]))) : [],
                box('mdia', box('mdhd', number(0), number(0), number(0), number(1000), number(0), short(language)), box('hdlr', number(0), number(0), bytes_of(type)),
                    box('minf', box('stbl',
                        box('stsd', number(0), number(1), number(8 + entry.length || 16), bytes_of(format), entry),
                        table('stts', samples.length, samples.flatMap(([duration]) => [1, duration])),
                        table('stsc', per_chunk.length, per_chunk.flatMap((count, chunk) => [chunk + 1, count, 1])),
                        table('stsz', is_same ? [sizes[0], sizes.length] : [0, sizes.length, ...sizes]),
                        table(wide ? 'co64' : 'stco', offsets.length, wide ? offsets.flatMap((at) => [0, at]) : offsets)))),
                name ? box('udta', box('name', bytes_of(name))) : []);
        });
        return new Uint8Array([box('ftyp'), big_box('mdat', mdat), box('moov', box('mvhd', number(0), number(0), number(0), number(600)), traks)].flat(Infinity));
    };
    const reader_of = (bytes) => async (at, size) => bytes.subarray(at, at + size);
    const mp4_lines = async (track) => (await Promise.all(track.lines.map((line) => line.read()))).map((line) => [line.start, line.end, line.text].join(' ')).join('|');

    QUnit.test('the tracks of a film', async function(assert) {
        const check = async (read, expected, message) => assert.deepEqual(JSON.parse(JSON.stringify(await read || null, (key, value) => ['show', 'hide'].includes(key) ? undefined : value)), expected, message);
        const VIDEO = { type: 1, codec: 'V_VP9', details: element(MKV_ID.video, element(MKV_ID.width, 7, 128), element(MKV_ID.height, 4, 56)) };
        const SOUND = { type: 2, codec: 'A_EAC3', language: 'fre', details: element(MKV_ID.audio, element(MKV_ID.channels, 6)) };
        for (const has_index of [true, false]) {
            await check(mkv_tracks(reader_of(film({ tracks: [VIDEO, SOUND, {}, { type: 3 }], has_index }))), [{ type: 'video', codec: 'V_VP9', language: 'eng', width: 1920, height: 1080 },
                { type: 'sound', codec: 'A_EAC3', language: 'fre', channels: 6 }, { type: 'subtitles', codec: 'S_TEXT/UTF8', language: 'eng' }, { codec: 'S_TEXT/UTF8', language: 'eng' }]);
        }
        await check(mkv_tracks(reader_of(new Uint8Array())), null, 'not a film');

        const zeros = (count) => new Array(count).fill(0), sound = (channels, ...parts) => [...zeros(16), 0, channels, ...zeros(10), ...parts];
        const esds = (...settings) => box('esds', number(0), 3, 0x80, 0x80, 0x80, 34, zeros(3), 4, 20, zeros(13), 5, 0x80, 0x80, 0x80, 2, settings); // lengths of 4 bytes, and of 1
        await check(mp4_tracks(reader_of(mp4_film([{ type: 'vide', format: 'avc1', entry: [...zeros(24), 7, 128, 3, 32] }, { type: 'soun', format: 'ec-3', entry: sound(2) }, { type: 'soun', format: 'ac-3', entry: sound(6) },
            { type: 'soun', format: 'mp4a', entry: sound(2, esds(0x11, 0xB0)) }, { type: 'soun', format: 'mp4a', entry: sound(2, esds(0x11, 0x90)) }, {}, { type: 'text' }]))), [
            { type: 'video', codec: 'avc1', language: '', width: 1920, height: 800 }, { type: 'sound', codec: 'ec-3', language: '' }, { type: 'sound', codec: 'ac-3', language: '', channels: 6 },
            { type: 'sound', codec: 'mp4a', language: '', channels: 6 }, { type: 'sound', codec: 'mp4a', language: '', channels: 2 }, { type: 'subtitles', codec: 'tx3g', language: '' }, { codec: 'tx3g', language: '' }]);
        await check(mp4_tracks(reader_of(new Uint8Array())), null, 'not a film');
    });

    QUnit.module('the sound that browsers find', function() {
        // a server that knows ranges, and a browser that reads all from `start`, part after part
        const received = async (bytes, changes, start = 0) => {
            const read = async (url, { headers: { Range } }) => {
                const [from, to = bytes.length - 1] = Range.match(/\d+/g).map(Number);
                return new Response(bytes.slice(from, to + 1), { status: 206, headers: { 'Content-Range': 'bytes {0}-{1}/{2}'.format(from, Math.min(to, bytes.length - 1), bytes.length) } });
            };
            const all = new Uint8Array(bytes.length - start), url = 'https://a.b/film.mkv?change=' + encodeURIComponent(JSON.stringify(changes));
            for (let at = start, part; at < bytes.length; at += part.length) {
                const answer = await changed_film({ url, headers: new Map([['Range', 'bytes={0}-'.format(at)]]) }, read);
                part = new Uint8Array(await answer.arrayBuffer());
                if (answer.status != 206 || !part.length || !answer.headers.get('Content-Range').startsWith('bytes {0}-{1}/'.format(at, at + part.length - 1))) { return 'a wrong answer at ' + at; }
                all.set(part, at - start);
            }
            return all;
        };
        QUnit.test('only the chosen one', async function(assert) {
            const SOUNDS = ['eng', 'fre', 'jpn'];
            const mkv = film({ tracks: [{ type: 1 }, ...SOUNDS.map((language) => ({ type: 2, language })), {}] });
            const mp4 = mp4_film([{ type: 'vide', format: 'avc1' }, ...SOUNDS.map(() => ({ type: 'soun', format: 'ac-3', entry: new Array(28).fill(0) })), {}]);
            for (const [bytes, tracks_of, count] of [[mkv, mkv_tracks, 5], [mp4, mp4_tracks, 3]]) { // a hidden track of .mp4 is no more in the list
                const sounds = (await tracks_of(reader_of(bytes))).filter(({ type }) => type == 'sound');
                for (const chosen of [0, 1, 2]) {
                    const changed = await received(bytes, sounds.map(({ show, hide }, i) => i == chosen ? show : hide));
                    const tracks = await tracks_of(reader_of(changed)), found = tracks.filter(({ type }) => type == 'sound');
                    assert.deepEqual([changed.length, tracks.length, found.length, found[0].show], [bytes.length, count, 1, sounds[chosen].show]);
                    assert.equal(changed[sounds[chosen].show[0]], sounds[chosen].show[1].charCodeAt(0), 'browsers take it');
                }
            }
        });
        QUnit.test('wherever the browser starts to read', async function(assert) {
            const bytes = new Uint8Array(3.5 * CHANGED_BLOCK).fill(7), changes = [[CHANGED_BLOCK + 9, 'free'], [2 * CHANGED_BLOCK - 2, 'free']], expected = bytes.slice();
            for (const [at, text] of changes) { expected.set(bytes_of(text), at); }
            for (const start of [0, 5, CHANGED_BLOCK, CHANGED_BLOCK + 11, 2 * CHANGED_BLOCK - 1, 2 * CHANGED_BLOCK, 3 * CHANGED_BLOCK + 1]) {
                assert.equal(String(await received(bytes, changes, start)), String(expected.slice(start)), 'from ' + start);
            }
        });
        QUnit.test('an error stays one', async function(assert) {
            const answer = await changed_film({ url: 'https://a.b/c?change=[[9,"!"]]', headers: new Map() }, async () => new Response('login', { status: 401 }));
            assert.deepEqual([answer.status, await answer.text()], [401, 'login']);
        });
    });

    QUnit.module('mp4_subtitles', function() {
        const samples = [[1000, tx3g('')], [1500, tx3g('Été')], [500, tx3g('')], [2000, tx3g('Hiver, {\\an8}deux\nlignes')]];
        const EXPECTED = '1 2.5 Été|3 5 Hiver, deux\nlignes';
        QUnit.test('tracks among others, names', async function(assert) {
            const tracks = await mp4_subtitles(reader_of(mp4_film([{ type: 'vide', format: 'avc1' }, { type: 'soun', format: 'mp4a' },
                { language: FRE, samples }, { language: 0x55C4, name: 'SDH', samples: [[1000, tx3g('a')]] }, { type: 'text', format: 'text', samples }])));
            assert.equal(tracks.map((track) => track.label).join(), 'fre,SDH,track 5');
            assert.equal(await mp4_lines(tracks[0]), EXPECTED);
            assert.equal(await mp4_lines(tracks[1]), '0 1 a');
            assert.equal(await mp4_lines(tracks[2]), EXPECTED);
        });
        QUnit.test('lines grouped in chunks, big offsets', async function(assert) {
            for (const per_chunk of [[4], [2], [1, 2, 1], [1, 3]]) {
                const [track] = await mp4_subtitles(reader_of(mp4_film([{ samples, per_chunk, wide: true }])));
                assert.equal(await mp4_lines(track), EXPECTED, per_chunk.join());
            }
        });
        QUnit.test('all lines of the same size', async function(assert) {
            const [track] = await mp4_subtitles(reader_of(mp4_film([{ samples: ['a', 'b', 'c'].map((text) => [1000, tx3g(text)]), per_chunk: [2] }])));
            assert.equal(await mp4_lines(track), '0 1 a|1 2 b|2 3 c');
        });
        QUnit.test('a track that starts late, or skips its start', async function(assert) {
            const late = async (edits) => mp4_lines((await mp4_subtitles(reader_of(mp4_film([{ samples: [[2000, tx3g('a')]], edits }]))))[0]);
            assert.equal(await late([[6000, 0xFFFFFFFF], [1200, 0]]), '10 12 a');
            assert.equal(await late([[1200, 500]]), '-0.5 1.5 a');
        });
        QUnit.test('chapters are not subtitles', async function(assert) {
            const tracks = await mp4_subtitles(reader_of(mp4_film([{ type: 'vide', chapters: 2 }, { type: 'text', format: 'text', samples }, { samples }])));
            assert.equal(tracks.map((track) => track.label).join(), 'track 3');
        });
        QUnit.test('WebVTT', async function(assert) {
            const cue = (text) => box('vttc', box('iden', 0x31), box('payl', bytes_of(text)));
            const [track] = await mp4_subtitles(reader_of(mp4_film([{ type: 'text', format: 'wvtt', samples: [[1000, [...cue('One'), ...cue('Two')]], [1000, box('vtte')]] }])));
            assert.equal(await mp4_lines(track), '0 1 One\nTwo|1 2 ');
        });
        QUnit.test('tracks that cannot be read here are listed, not readable', async function(assert) {
            const tracks = await mp4_subtitles(reader_of(mp4_film([{ type: 'subp', format: 'mp4s', samples }, { type: 'clcp', format: 'c608', samples }, {}, { samples }])));
            assert.equal(tracks.map((track) => track.is_readable).join(), 'false,false,false,true');
        });
        QUnit.test('not a film, or no index', async function(assert) {
            for (const bytes of [[], new Array(99).fill(0), new Array(99).fill(0xFF), bytes_of('<html>login</html>'), [...box('ftyp'), ...number(0), ...bytes_of('mdat'), 1, 2, 3]]) {
                assert.equal((await mp4_subtitles(reader_of(new Uint8Array(bytes)))).length, 0);
            }
        });
        QUnit.test('does not read the film', async function(assert) {
            const film = mp4_film([{ samples: [[1000, new Array(9999).fill(0)], [1000, tx3g('a')]] }]), read = reader_of(film);
            let asked = 0;
            await mp4_subtitles((at, size) => { asked += size; return read(at, size); });
            assert.ok(asked < 1000, String(asked));
        });
    });

    /* Pictures */

    const segment = (type, ...content) => { const data = content.flat(Infinity); return [type, ...short(data.length), ...data]; };
    const pgs_screen = (...objects) => segment(0x16, short(1920), short(1080), 0x10, 0, 0, 0x80, 0, 0, objects.length, objects.map(([id, x, y]) => [short(id), 0, 0, short(x), short(y)]));
    const pgs_palette = segment(0x14, 0, 0, [1, 235, 128, 128, 255], [2, 16, 128, 128, 128]); // white, half black
    const pgs_object = (id, width, height, runs) => segment(0x15, short(id), 0, 0xC0, 0, short(runs.length + 4), short(width), short(height), runs);
    const PGS = [pgs_screen([0, 10, 20], [1, 30, 40]), pgs_palette, pgs_object(0, 3, 2, [1, 0, 2, 0, 0, 2, 0, 0x82, 1, 0, 0]), pgs_object(1, 1, 1, [1]), segment(0x80)].flat();
    const [WHITE, SHADE, NONE] = ['255,255,255,255', '0,0,0,128', '0,0,0,0'];
    const pixels_of = ({ pixels }) => [...pixels].map((pixel) => [...new Uint8Array(Uint32Array.of(pixel).buffer)].join());

    QUnit.module('pictures', function() {
        QUnit.test('pgs_picture', function(assert) {
            const { width, height, parts } = pgs_picture(new Uint8Array(PGS));
            assert.equal([width, height].join(), '1920,1080');
            assert.equal(parts.map(({ x, y, width, height }) => [x, y, width, height].join()).join('|'), '10,20,3,2|30,40,1,1');
            assert.deepEqual(pixels_of(parts[0]), [WHITE, NONE, NONE, SHADE, WHITE, WHITE]);
        });
        QUnit.test('pgs_picture, long runs, cut in two', function(assert) {
            const runs = [0, 0x41, 0x2C, 0, 0xC1, 0x2C, 1]; // 300 of nothing, 300 white
            const cut = [segment(0x15, short(0), 0, 0x80, 0, short(11), short(300), short(2), runs.slice(0, 4)), segment(0x15, short(0), 0, 0x40, runs.slice(4))].flat();
            const pixels = pixels_of(pgs_picture(new Uint8Array([...pgs_screen([0, 0, 0]), ...pgs_palette, ...cut])).parts[0]);
            assert.equal(pixels.length, 600);
            assert.equal([pixels[299], pixels[300], pixels[599]].join('|'), [NONE, WHITE, WHITE].join('|'));
        });
        QUnit.test('pgs_picture, nothing to show', function(assert) {
            assert.equal(pgs_picture(new Uint8Array([...pgs_screen(), ...segment(0x80)])).parts.length, 0);
            assert.equal(pgs_picture(new Uint8Array(pgs_screen([7, 0, 0]))).parts.length, 0, 'a part of an earlier picture');
        });
        QUnit.test('vobsub_picture', function(assert) {
            // 5x3 at 16,32. even lines: 2 of color 1 then color 2 to the end, 5 of color 3; odd: color 0 to the end
            const lines = [0x90, 0x00, 0x20, 0x17], odd = [0x00, 0x00]; // 9: 2x1, 0002: rest of 2, 0; 17: 5x3
            const commands = [0, 0, 0, 0, 1, 3, 0x32, 0x10, 4, 0xF8, 0xF0, 5, 0x01, 0x00, 0x14, 0x02, 0x00, 0x22, 6, 0, 4, 0, 8, 0xFF];
            const packet = new Uint8Array([...short(10 + commands.length), ...short(10), ...lines, ...odd, ...commands]);
            const header = 'size: 720x576\npalette: 000000, ffffff, 0000ff, 102030, 0, 0';
            const { width, height, is_stretched, parts: [part] } = vobsub_picture(packet, header);
            assert.equal([width, height, is_stretched, part.x, part.y, part.width, part.height].join(), '720,576,true,16,32,5,3');
            const [ONE, TWO, THREE] = ['255,255,255,255', '0,0,255,136', '16,32,48,255'];
            assert.deepEqual(pixels_of(part), [ONE, ONE, TWO, TWO, TWO, NONE, NONE, NONE, NONE, NONE, THREE, THREE, THREE, THREE, THREE]);
        });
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
    globalThis.VTTCue = globalThis.VTTCue || class { constructor(start, end, text) { Object.assign(this, { startTime: start, endTime: end, text }); } };

    QUnit.test('keep_place: a film starts where it was left', function(assert) {
        const KEY = PLACE_KEY + 'test', kept = () => Number(localStorage.getItem(KEY));
        const opened = () => { const video = Object.assign(fake_video(), { duration: 1000, seeking: false }); keep_place(video, KEY); video.send('loadedmetadata'); return video; };
        const play_to = (video, time) => { video.currentTime = time; video.send('timeupdate'); return kept(); };
        const video = opened();
        assert.equal(video.currentTime, 0, 'the first time');
        assert.deepEqual([10, 100, 102, 106].map((time) => play_to(video, time)), [0, 100, 100, 106], 'not for the very start, and not all the time');
        video.duration = NaN;
        assert.equal(play_to(video, 0), 106, 'the player is closed');
        const again = opened();
        assert.equal(again.currentTime, 106);
        again.seeking = true;
        assert.equal(play_to(again, 0), 106, 'not there yet');
        again.seeking = false;
        assert.equal(play_to(again, 0), 0, 'back to the start');
        assert.deepEqual([500, 960].map((time) => play_to(again, time)), [500, 0], 'seen to its end');
        assert.equal(localStorage.getItem(KEY), null, 'nothing stays');
        const clip = Object.assign(opened(), { duration: 44 });
        play_to(clip, 40);
        clip.ended = true;
        assert.equal(play_to(clip, 44), 0, 'a clip whose last part is short');
    });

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

    QUnit.module('subtitle_choice', function(hooks) {
        hooks.afterEach(() => localStorage.removeItem(SUBTITLES_KEY));
        const player_with = () => {
            const video = fake_video(), names = [], pictures = [];
            const subtitles = subtitle_choice(video, (picture) => pictures.push(picture), (name) => names.push(name));
            return { video, names, pictures, subtitles, press: () => { subtitles.next(1); return showing(video); } };
        };
        QUnit.test('no subtitles at all', function(assert) {
            const { names, press } = player_with();
            assert.equal(names.pop(), '-');
            assert.equal(press(), '');
            assert.equal(names.pop(), '-');
        });
        QUnit.test('next() goes through all of them, one at a time', function(assert) {
            const { video, names, subtitles, press } = player_with();
            subtitles.add_file('srt', () => Promise.resolve([]));
            subtitles.add_file('fr.srt', () => Promise.resolve([]));
            subtitles.set_inside([inside('jpn')]);
            assert.equal(showing(video), 'srt', 'the first one is on');
            assert.equal(names.pop(), 'srt');
            assert.equal([press(), press(), press(), press()].join(), 'fr.srt,jpn,,srt');
        });
        QUnit.test('none stays none when others arrive or the film plays again', function(assert) {
            const { video, names, subtitles, press } = player_with();
            subtitles.add_file('srt', () => Promise.resolve([]));
            assert.equal(press(), '');
            subtitles.set_inside([inside('fre')]);
            video.add(fake_track('', 'eng'));
            video.send('playing');
            assert.equal(showing(video), '');
            assert.equal(names.pop(), '-');
        });
        QUnit.test('a choice stays when others arrive', function(assert) {
            const { video, subtitles, press } = player_with();
            subtitles.add_file('srt', () => Promise.resolve([]));
            subtitles.add_file('fr.srt', () => Promise.resolve([]));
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
            subtitles.add_file('srt', () => Promise.resolve([]));
            video.add(Object.defineProperty(fake_track('', 'fre'), 'mode', { set: (mode) => modes.push(mode) }));
            assert.equal(modes.join(), 'hidden,disabled');
        });
        QUnit.test('pictures: shown with their line, gone with it or with the track', async function(assert) {
            const { video, pictures, subtitles, press } = player_with();
            let decoded = 0;
            subtitles.set_inside([inside('pgs', [film_line(1, async () => ({ start: 1, end: 3, picture: () => { decoded++; return 'picture'; } }))])]);
            await settled();
            const [track] = video.textTracks;
            assert.equal(decoded, 0, 'not before it is shown');
            const shown = (cues) => { track.activeCues = cues; track.oncuechange(); return pictures[pictures.length - 1]; };
            assert.equal(shown(track.cues), 'picture');
            assert.equal(shown([]), undefined);
            shown(track.cues);
            press();
            assert.equal(pictures[pictures.length - 1], undefined, 'no subtitles');
        });
        QUnit.test('lines of a file', async function(assert) {
            const { video, subtitles } = player_with();
            subtitles.add_file('srt', () => Promise.resolve([text_line(1), text_line(5)]));
            await settled();
            assert.equal(video.textTracks[0].cues.map((cue) => cue.text).join(), '1,5');
        });
        QUnit.test('a file is read when it is chosen, once', async function(assert) {
            const { video, subtitles, press } = player_with(), asked = [];
            for (const name of ['English', 'French', 'Thai']) { subtitles.add_file(name, async () => { asked.push(name); return [text_line(1)]; }); }
            video.send('timeupdate');
            assert.equal(asked.join(), 'English');
            press();
            assert.equal(localStorage.getItem(SUBTITLES_KEY), 'French', 'for the next film');
            press(); press(); press(); press();
            await settled();
            assert.equal(asked.join(), 'English,French,Thai');
            assert.equal(video.textTracks[0].cues.length, 1);
        });
        QUnit.test('a file that fails does not stop the others', async function(assert) {
            const { video, subtitles, press } = player_with();
            subtitles.add_file('srt', () => Promise.reject(new Error('404')));
            subtitles.add_file('fr.srt', () => Promise.resolve([text_line(1)]));
            assert.equal(press(), 'fr.srt');
            await settled();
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

    QUnit.module('sound_choice', function(hooks) {
        const SOUNDS = [{ type: 'sound', codec: 'A_EAC3', channels: 6, language: 'eng', show: [1, 'E'], hide: [1, '!'] }, { type: 'sound', codec: 'A_AAC', language: 'fre', name: 'VFF', show: [2, 'F'], hide: [2, '!'] }];
        hooks.before(() => { FORMATS.test = { tracks: async () => [{ type: 'video' }, ...SOUNDS] }; });
        hooks.after(() => { delete FORMATS.test; });
        hooks.afterEach(() => localStorage.removeItem(SOUND_KEY));
        const opened = async (given, browser = { serviceWorker: { controller: {} } }) => {
            const names = [], source = {}, log = [];
            const video = Object.assign(fake_video(), { playbackRate: 1, paused: true, querySelector: () => source, load: () => log.push('load'), play: async () => { log.push('play'); } }, given);
            const sound = sound_choice(video, 'a b.test', (name) => names.push(name), browser);
            video.send('loadedmetadata');
            await settled();
            return { video, names, source, log, next: async () => { sound.next(); await settled(); } };
        };
        QUnit.test('with a changed film, that goes on where it was', async function(assert) {
            const { video, names, source, log, next } = await opened({ currentTime: 50, playbackRate: 1.5, paused: false });
            await next();
            assert.deepEqual(names, ['EN E-AC-3 5.1', 'FR VFF']);
            assert.equal(decodeURIComponent(source.src), 'a b.test?change=[[1,"!"],[2,"F"]]');
            Object.assign(video, { currentTime: 0, playbackRate: 1, paused: true }); // what load() does
            await next(); // pressed again before it is there
            video.send('loadedmetadata');
            assert.deepEqual([video.currentTime, video.playbackRate, log.join()], [50, 1.5, 'load,load,play']);
            assert.equal(decodeURIComponent(source.src), 'a b.test?change=[[1,"E"],[2,"!"]]');
        });
        QUnit.test('by the browser, when it can (Safari, some TVs)', async function(assert) {
            const audioTracks = [{ enabled: true }, { enabled: false }];
            const { names, log, next } = await opened({ audioTracks }, {});
            await next();
            assert.deepEqual([audioTracks.map(({ enabled }) => enabled), names.pop(), log], [[false, true], 'FR VFF', []]);
        });
        QUnit.test('the same one for the next film', async function(assert) {
            await (await opened()).next();
            const { names, log } = await opened();
            assert.deepEqual([names.pop(), log], ['FR VFF', ['load']]);
        });
        QUnit.test('the first time, the page waits for its worker', async function(assert) {
            const calls = [], serviceWorker = fake_target({ controller: null });
            const active = { postMessage: () => calls.push('control') };
            Object.assign(serviceWorker, { register: async (url, { scope }) => { calls.push(url + ' ' + scope); }, ready: Promise.resolve({ active }) });
            const { names, log, next } = await opened({}, { serviceWorker });
            await next();
            assert.deepEqual([calls, log], [['/___ngxp/video.js /', 'control'], []], 'not loaded before');
            serviceWorker.controller = {};
            serviceWorker.send('controllerchange');
            await settled();
            await next();
            assert.deepEqual([calls.length, log, names.length], [2, ['load', 'load'], 3]);
        });
        QUnit.test('the page cannot have a worker: says the sound that is heard', async function(assert) {
            const { names, log, next } = await opened({}, { serviceWorker: fake_target({ register: async () => { throw new Error('certificate'); } }) });
            await next();
            assert.deepEqual([names, log], [['EN E-AC-3 5.1'], []]);
        });
        QUnit.test('no choice: no button', async function(assert) {
            const { names, next } = await opened({}, {}); // http, and a browser that cannot
            await next();
            assert.deepEqual(names, []);
        });
    });
}

if (typeof window !== 'undefined') {
    window.dyn_scripts[document.currentScript.src] = dynamic_script_load([base + 'main.js'])
    .then(() => dynamic_script_load([base + 'video.js'])).then(subtitles_tests);
}
