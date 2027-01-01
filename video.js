/* Films: the player, its subtitles and the previews. Loaded with main.js, which has el(), dom(), file_ext()... */

var SUBTITLES_READ_AHEAD_SECONDS = 60;
var PLACE_KEY = 'ngxp place '; // localStorage, one for each film that was not seen to its end
var PLACE_EVERY_SECONDS = 5;
var VLC_LINK_SECONDS = 24 * 3600;
var SUBTITLES_KEY = 'ngxp subtitles'; // localStorage, the name of the last ones chosen
var SOUND_KEY = 'ngxp sound'; // localStorage, the last one chosen
var SUBTITLES_FOLDER = /^sub(s|titles)?\/$/i, EXTRAS_FOLDER = /^extras?\/$/i;
var ADDRESS_MAX = 7000; // nginx refuses more than 8 KB
var MKV = { subtitles: mkv_subtitles, tracks: mkv_tracks, frame: mkv_frame, parts: mkv_parts };
var MP4 = { subtitles: mp4_subtitles, tracks: mp4_tracks, frame: mp4_frame, parts: mp4_parts };
var FORMATS = { mkv: MKV, webm: MKV, mp4: MP4, m4v: MP4, mov: MP4 }; // the films that can be read here

// on_choice gets the name of the subtitles, next(1) and next(-1) of what it returns choose others
function open_film(player, on_choice) {
    const film = player.dataset.film;
    const video = player.querySelector('video');
    const canvas = el('canvas', { width: 0 });
    video.after(canvas);
    const subtitles = subtitle_choice(video, (picture) => draw_picture(canvas, video, picture), on_choice);
    if (is_film(film)) { keep_place(video, PLACE_KEY + document.location.pathname + film); } // not for music
    const format = FORMATS[file_ext(film)];
    subtitle_files(film).then((files) => {
        for (const { file, label } of files) { subtitles.add_file(label, () => fetch_srt(file)); }
        return format && format.subtitles(range_reader(film)).then(subtitles.set_inside);
    }).catch(log_failure(film));
    return subtitles;
}

// The film starts again where it was left
function keep_place(video, key) {
    let place = Number(localStorage.getItem(key)); // 0 when there is none
    video.addEventListener('loadedmetadata', () => { if (place) { video.currentTime = place; } }, { once: true });
    video.addEventListener('timeupdate', () => {
        const { currentTime, duration, seeking, ended } = video;
        const is_closed = !duration; // its time is 0 then
        if (is_closed || seeking || !ended && Math.abs(currentTime - place) < PLACE_EVERY_SECONDS) { return; }
        place = currentTime;
        const is_in_the_middle = place > 30 && place < duration * .95; // the last part is the credits
        if (is_in_the_middle) { keep(key, place); } else { localStorage.removeItem(key); }
    });
}

async function play_in_vlc(link) {
    const subtitles = navigator.userAgent.includes('Android') ? [] : await subtitle_files(link); // VLC on Android takes only files of the device
    const film = new URL(encode_path(link), document.location.href), key = await fetch('/___ngxp/vlc/key'); // refused without a login
    if (key.ok) { film.pathname = signed_path(film.pathname, g_this_script.attributes.user.value, await key.text()); }
    const href = vlc_link(film, navigator, subtitles.map(({ file }) => file));
    el('a', { href, ...(href.startsWith('data:') ? { download: link + '.m3u' } : {}) }).click();
}

// VLC does not have the cookie of the login: with this address nginx lets it read the files of this folder, see nginx-explorer.conf
// shortcut: for a day, then the film stops loading and has to be opened again from the page
function signed_path(pathname, user, key, until = Math.floor(Date.now() / 1000) + VLC_LINK_SECONDS) {
    const [, folder, file] = pathname.match(/^(.*)(\/[^/]+)$/);
    return `/___ngxp/vlc/${encodeURIComponent(user)}/${until}/${md5(until + decodeURIComponent(folder) + ' ' + key)}${folder}/~${file}`;
}

// In base64url, for the secure_link of nginx. Browsers do not have it: https://datatracker.ietf.org/doc/html/rfc1321
function md5(text) {
    const SHIFTS = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
    const bytes = new TextEncoder().encode(text), padded = new Uint8Array(((bytes.length + 8 >> 6) + 1) * 64), view = new DataView(padded.buffer);
    padded.set([...bytes, 0x80]);
    view.setUint32(padded.length - 8, bytes.length * 8, true);
    const sums = new Uint32Array([0x67452301, 0xEFCDAB89, 0x98BADCFE, 0x10325476]);
    for (let block = 0; block < padded.length; block += 64) {
        let [a, b, c, d] = sums;
        for (let i = 0; i < 64; i++) {
            const round = i >> 4, shift = SHIFTS[round * 4 + i % 4];
            const mixed = [b & c | ~b & d, d & b | ~d & c, b ^ c ^ d, c ^ (b | ~d)][round];
            const word = view.getUint32(block + [i, 5 * i + 1, 3 * i + 5, 7 * i][round] % 16 * 4, true);
            const sum = a + mixed + word + Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) | 0;
            [a, b, c, d] = [d, b + (sum << shift | sum >>> 32 - shift) | 0, b, c];
        }
        [a, b, c, d].forEach((value, i) => { sums[i] += value; });
    }
    const result = new DataView(new ArrayBuffer(16));
    sums.forEach((sum, i) => result.setUint32(i * 4, sum, true));
    return btoa(String.fromCharCode(...new Uint8Array(result.buffer))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
}

function vlc_link({ href, host, pathname, protocol }, { userAgent }, subtitles = []) {
    if (userAgent.includes('Android')) { return `intent://${host}${pathname}#Intent;scheme=${protocol.slice(0, -1)};package=org.videolan.vlc;type=video/*;end`; }
    // a playlist, a computer opens it with its player for audio/x-mpegurl or application/vnd.apple.mpegurl: Firefox uses one or the other, whatever is said here
    // The subtitles are for an add-on of VLC, nginx ignores them: VLC refuses the ones that a playlist names
    const name = decodeURIComponent(pathname.split('/').pop()).replace(/\s+/g, ' ');
    const address = subtitles.map((file, i) => (i ? '&' : '?') + 'srt=' + encode_path(file)).reduce((all, one) => (all + one).length > ADDRESS_MAX ? all : all + one, href);
    return 'data:audio/x-mpegurl,' + encodeURIComponent(`#EXTM3U\n#EXTINF:-1,${name}\n${address}\n`);
}

// next(1) goes through the subtitles read here (.srt files, then inside the film), then the
// ones only the browser may be able to show (it lists them on some TVs), then none.
function subtitle_choice(video, show_picture, on_choice) {
    const read_here = new Map(); // text track -> loads its lines around the current time
    let inside = []; // the subtitle tracks of the film
    let chosen; // undefined: nothing chosen yet, null: no subtitles

    const from_browser = () => [...video.textTracks].filter((track) => !read_here.has(track));
    const choices = () => [...read_here.keys(), ...from_browser().filter((_, i) => !(inside[i] || {}).is_readable)];
    const load = () => { if (read_here.has(chosen)) { read_here.get(chosen)(); } };
    const draw = () => {
        const cue = [...(chosen && chosen.activeCues || [])].pop();
        show_picture(cue && cue.picture && cue.picture());
    };
    const show = () => {
        if (chosen !== null && !choices().includes(chosen)) { chosen = choices()[0]; }
        for (const track of from_browser()) {
            track.mode = 'hidden'; // a TV shows them although they are 'disabled', until it sees a change
            track.mode = 'disabled';
        }
        for (const track of read_here.keys()) { track.mode = 'disabled'; }
        if (chosen) { chosen.mode = 'showing'; }
        load();
        draw();
        on_choice(chosen ? chosen.label || chosen.language || '?' : '-');
    };
    const add = (label, loader_of) => {
        const track = video.addTextTrack('subtitles', label);
        track.oncuechange = draw;
        read_here.set(track, loader_of(track));
        return track;
    };
    video.addEventListener('timeupdate', load);
    video.addEventListener('playing', show);
    video.textTracks.addEventListener('addtrack', show);
    show();

    return {
        next(step) {
            const all = [...choices(), null];
            chosen = all[(all.indexOf(chosen) + step + all.length) % all.length];
            if (chosen) { keep(SUBTITLES_KEY, chosen.label); }
            show();
        },
        add_file(label, read) { // read() is called when they are chosen: there can be 30 files
            let is_read = false;
            add(label, (track) => () => {
                if (is_read) { return; }
                is_read = true;
                read().then((lines) => lines.forEach((line) => add_line(track, line))).catch(log_failure(label));
            });
            show();
        },
        set_inside(tracks) {
            inside = tracks;
            for (const { label, lines } of tracks.filter((track) => track.is_readable)) {
                add(label, (track) => line_loader(video, track, lines));
            }
            show();
        },
    };
}

/* The sounds of a film. Safari and some TVs can change it (audioTracks). The other browsers play the first one that they find: so
   the others are hidden from them, a few bytes that are changed when they arrive here. The file stays as it is.
   That needs a service worker, so https: it is this file too, for the players only, and only once a sound was chosen.
   shortcut: a TV whose player loads the film by itself, without audioTracks, stays on the first sound */

// on_choice gets the name of the sound, when there is a choice
function sound_choice(video, link, on_choice, { serviceWorker } = navigator) {
    const format = FORMATS[file_ext(link)];
    let sounds = [], chosen = 0;
    let left; // where the film was, until it is there again
    const native = () => video.audioTracks && video.audioTracks.length == sounds.length && [...video.audioTracks];
    const choose = async (n) => {
        chosen = n;
        if (native()) {
            native().forEach((track, i) => { track.enabled = i == n; });
        } else {
            await control_films(serviceWorker);
            if (chosen != n) { return; } // another one since
            const { currentTime, playbackRate, paused } = video;
            left = left || { currentTime, playbackRate, paused };
            const changes = sounds.map(({ show, hide }, i) => i == n ? show : hide);
            video.querySelector('source').src = '{0}?change={1}'.format(encodeURIComponent(link), encodeURIComponent(JSON.stringify(changes)));
            video.load();
        }
        on_choice(sounds[n].label);
    };
    const is_loaded = new Promise((resolve) => video.addEventListener('loadedmetadata', () => {
        resolve();
        if (!left) { return; }
        const { paused, ...place } = left;
        left = undefined;
        Object.assign(video, place);
        if (!paused) { video.play().catch(log_failure(link)); }
    }));
    Promise.all([format && format.tracks(range_reader(link)), is_loaded]).then(([tracks]) => {
        sounds = (tracks || []).filter(({ type }) => type == 'sound').map((track, i) => ({ ...track, label: sound_label(track, i + 1) }));
        if (sounds.length < 2 || !native() && !serviceWorker) { sounds = []; return undefined; }
        on_choice(sounds[0].label);
        const last = sounds.findIndex(({ label }) => label == localStorage.getItem(SOUND_KEY));
        return last > 0 && choose(last);
    }).catch(log_failure(link));
    return {
        next() {
            if (!sounds.length) { return; }
            choose((chosen + 1) % sounds.length).catch(log_failure(link));
            keep(SOUND_KEY, sounds[chosen].label);
        },
    };
}

function sound_label({ language, name, codec, channels }, number) {
    return track_label(short_language({ language }).toUpperCase(), name || (CODEC_NAMES[codec] || codec) + (CHANNELS[channels] || ''), number);
}

async function control_films(serviceWorker) {
    if (serviceWorker.controller) { return; }
    const is_controlled = new Promise((resolve) => serviceWorker.addEventListener('controllerchange', resolve, { once: true }));
    await serviceWorker.register('/___ngxp/video.js', { scope: '/' });
    (await serviceWorker.ready).active.postMessage('control this page'); // a new one does not, nor does any after a forced reload
    await is_controlled;
}

var CHANGED_BLOCK = 65536; // Chrome keeps films by blocks: a part that ends in the middle of one is an error

// Only for a player: an address with other bytes must not make a page. All parts of the film are new answers: Chrome refuses a mix
async function changed_film({ url, headers }, read = fetch) {
    const changes = JSON.parse(new URL(url).searchParams.get('change')), places = changes.map(([at]) => at);
    const [start = 0, last = Infinity] = ((headers.get('Range') || '').match(/\d+/g) || []).map(Number);
    const block_of = (at) => Math.floor(at / CHANGED_BLOCK) * CHANGED_BLOCK;
    const from = block_of(Math.min(...places)), to = block_of(Math.max(...places) + 3) + CHANGED_BLOCK; // a change has 4 bytes at most
    const end = Math.min(last, start < from ? from - 1 : start < to ? to - 1 : Infinity); // the browser asks for the next part
    const answer = await read(url, { headers: { Range: `bytes=${start}-${end < Infinity ? end : ''}` } }), { status } = answer;
    let { body } = answer;
    if (status == 206 && start >= from && start < to) {
        body = new Uint8Array(await answer.arrayBuffer());
        for (const [at, text] of changes) { [...text].forEach((letter, i) => { body[at + i - start] = letter.charCodeAt(0); }); } // outside of this part: nothing happens
    }
    return new Response(body, { status, headers: answer.headers });
}

if (typeof skipWaiting == 'function') { // this file is the service worker
    addEventListener('install', () => skipWaiting());
    addEventListener('message', (event) => event.waitUntil(clients.claim()));
    addEventListener('fetch', (event) => {
        const { request } = event;
        if (request.destination == 'video' && request.url.includes('?change=')) { event.respondWith(changed_film(request)); }
    });
}

// Loads the lines from the current time on, one by one: the current line comes first, and the film keeps its bandwidth
function line_loader(video, track, lines) {
    const waiting = new Set(lines);
    const next_line = () => {
        const now = video.currentTime;
        return [...waiting].find((line) => line.end >= now && line.start <= now + SUBTITLES_READ_AHEAD_SECONDS);
    };
    let is_loading = false;
    return async () => {
        if (is_loading) { return; }
        is_loading = true;
        for (let line = next_line(); line; line = next_line()) {
            waiting.delete(line);
            await line.read().then((read) => add_line(track, read)).catch(log_failure(track.label));
        }
        is_loading = false;
    };
}

// picture: decodes it, only when it is shown (a film has thousands, of several MB each)
function add_line(track, { start, end, text = '', picture }) {
    if (text || picture) { track.addCue(Object.assign(new VTTCue(start, end, text), { picture })); }
}

function log_failure(what) {
    return (error) => console.log('{0}: {1}'.format(what, error));
}

function range_reader(link) {
    return async (at, size) => {
        const response = await fetch(encodeURIComponent(link), { headers: { Range: 'bytes={0}-{1}'.format(at, at + size - 1) } });
        if (response.status != 206) {
            if (response.body) { response.body.cancel(); } // would be the whole file
            throw new Error('no partial content ({0})'.format(response.status));
        }
        return new Uint8Array(await response.arrayBuffer());
    };
}

/* Subtitle files */

// [{ file, label }]
async function subtitle_files(film) {
    const files = [...dom('#ftbody tr')].map(link_of);
    return [...srt_files_of(film, files), ...(await srt_files_in_folders(film, files).catch(log_failure('subtitles')) || [])];
}

async function srt_files_in_folders(film, files) {
    const is_only_film = files.filter(is_film).length == 1;
    const found = await in_each(await subtitle_folders(files), (folder) => srt_files_in_folder(film, folder, is_only_film));
    for (const wanted of [browser_language(), localStorage.getItem(SUBTITLES_KEY)]) { // the first one is shown: the last chosen, or else the language of the browser
        const at = found.findIndex(({ label }) => label == wanted);
        if (at > 0) { found.unshift(...found.splice(at, 1)); }
    }
    return found;
}

// Subs/, or else Extras/Subs/, or else Extras/release/Subs/
async function subtitle_folders(files) {
    const subs_of = (folder, names) => names.filter((name) => SUBTITLES_FOLDER.test(name)).map((name) => folder + name);
    const next_to_film = subs_of('', files), extras = files.find((file) => EXTRAS_FOLDER.test(file));
    if (next_to_film.length || !extras) { return next_to_film; }
    const names = await list_files(extras), in_extras = subs_of(extras, names);
    if (in_extras.length) { return in_extras; }
    const folders = names.filter((name) => name.endsWith('/') && name != '../').map((name) => extras + name);
    return in_each(folders, async (folder) => subs_of(folder, await list_files(folder)));
}

// what is found in all the folders, without the ones that cannot be read
async function in_each(folders, find) {
    return (await Promise.all(folders.map((folder) => find(folder).catch(log_failure(folder))))).flatMap((found) => found || []);
}

// Subs/film/2_English.srt, Subs/film.en.srt, or Subs/2_English.srt when there is only one film
async function srt_files_in_folder(film, folder, is_only_film) {
    let names = await list_files(folder);
    const own_folder = film.slice(0, film.lastIndexOf('.')) + '/', has_own_folder = names.includes(own_folder);
    if (has_own_folder) { names = await list_files(folder += own_folder); }

    const found = srt_files_of(film, names), count = {};
    if (has_own_folder || is_only_film) {
        const others = names.filter((name) => file_ext(name) == 'srt' && !found.some(({ file }) => file == name));
        for (const file of others.sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))) {
            const language = file.slice(0, -'.srt'.length).replace(/^\d+[_. -]+/, '');
            count[language] = (count[language] || 0) + 1;
            found.push({ file, label: count[language] > 1 ? language + ' ' + count[language] : language });
        }
    }
    return found.map(({ file, label }) => ({ file: folder + file, label }));
}

// 'French'. shortcut: nothing before Chrome 81, these TVs start with the first file until one is chosen
function browser_language() {
    return Intl.DisplayNames ? new Intl.DisplayNames('en', { type: 'language' }).of(navigator.language.split('-')[0]) : '';
}

async function list_files(folder) {
    const page = await (await fetch_file(folder)).text();
    return page.split('<a href="').slice(1).map((link) => decodeURIComponent(link.slice(0, link.indexOf('"'))));
}

async function fetch_file(link) {
    const response = await fetch(encode_path(link));
    if (!response.ok) { throw new Error('refused ({0})'.format(response.status)); }
    return response;
}

// film.srt, film.fr.srt... for film.mkv
function srt_files_of(film, files) {
    const base = film.slice(0, film.lastIndexOf('.') + 1);
    return files.filter((file) => file.startsWith(base) && file_ext(file) == 'srt')
        .map((file) => ({ file, label: file.slice(base.length) }));
}

async function fetch_srt(link) {
    return parse_srt(decode_text(new Uint8Array(await (await fetch_file(link)).arrayBuffer())));
}

// UTF-16 says so in its first 2 bytes; old subtitle files are often not UTF-8
function decode_text(bytes) {
    const utf16 = { 0xFEFF: 'utf-16be', 0xFFFE: 'utf-16le' }[number_at(bytes, 0, 2)];
    try {
        return new TextDecoder(utf16 || 'utf-8', { fatal: true }).decode(bytes);
    } catch {
        return new TextDecoder('windows-1252').decode(bytes);
    }
}

function parse_srt(file) {
    const seconds = (time) => time.trim().replace(',', '.').split(':').reduce((total, part) => total * 60 + parseFloat(part), 0);
    return file.replace(/\r\n?/g, '\n').split(/\n\s*\n/).flatMap((block) => {
        const lines = block.split('\n');
        const timing = lines.findIndex((line) => line.includes('-->'));
        if (timing < 0) { return []; }
        const [start, end] = lines[timing].split('-->').map(seconds);
        const text = plain_text(lines.slice(timing + 1).join('\n'));
        return text && end > start ? [{ start, end, text }] : [];
    });
}

// {\an8}, {\i1}... are styling, \N is a line break
function plain_text(text) {
    return text.replace(/\r\n?/g, '\n').replace(/\{\\[^}]*\}/g, '').replace(/\\N/gi, '\n').replace(/\\h/g, ' ').trim();
}

// in a film: ReadOrder,Layer,Style,Name,MarginL,MarginR,MarginV,Effect,Text
function ass_text(event) {
    const text = event.split(',').slice(8).join(',');
    const is_drawing = /\{[^}]*\\p[1-9]/.test(text);
    return is_drawing ? '' : plain_text(text);
}

// in a .webm: a line for the name, one for the settings, then the text
function webm_text(cue) {
    return cue.split('\n').slice(2).join('\n').trim();
}

/* Subtitles inside films */

// Browsers do not show them, so they are read out of the film: its index tells where each line is.
// <format>_subtitles(read) gives the subtitle tracks of a film, in its order:
//     { label, is_readable, lines: [{ start, end, read() }] }
// read(at, size) gives a promise of that part of the film, read() one of { start, end, text or picture() }.
// <format>_tracks(read) gives all its tracks, nothing when the film cannot be read:
//     { type: 'video', 'sound' or 'subtitles', codec, language, width, height, channels }

// these take undefined, for an optional part that is not there
function number_of(bytes) {
    return bytes && bytes.reduce((total, byte) => total * 256 + byte, 0);
}

function number_at(bytes, at, size = 4) {
    return number_of(bytes && bytes.subarray(at, at + size));
}

function utf8(bytes) {
    return bytes && new TextDecoder().decode(bytes).replace(/\0+$/, '');
}

function track_label(language, name, number) {
    return [language == 'und' ? '' : language, name].filter(Boolean).join(' ') || 'track {0}'.format(number);
}

/* .mkv, .webm */

// Format: https://www.matroska.org/technical/elements.html
var MKV_ID = {
    segment: 0x18538067,
    seek_head: 0x114D9B74, seek: 0x4DBB, seek_id: 0x53AB, seek_position: 0x53AC,
    info: 0x1549A966, timestamp_scale: 0x2AD7B1,
    tracks: 0x1654AE6B, track: 0xAE, track_number: 0xD7, track_type: 0x83, codec: 0x86, codec_private: 0x63A2, name: 0x536E, language: 0x22B59C,
    video: 0xE0, width: 0xB0, height: 0xBA, audio: 0xE1, channels: 0x9F,
    encodings: 0x6D80, encoding: 0x6240, compression: 0x5034, compression_algorithm: 0x4254,
    cues: 0x1C53BB6B, cue_point: 0xBB, cue_time: 0xB3, cue_positions: 0xB7,
    cue_track: 0xF7, cue_cluster: 0xF1, cue_relative: 0xF0, cue_duration: 0xB2,
    cluster: 0x1F43B675, timestamp: 0xE7, simple_block: 0xA3, block_group: 0xA0, block: 0xA1, block_duration: 0x9B,
};
var MKV_VIDEO_TRACK = 1;
var MKV_SUBTITLE_TRACK = 17;
var MKV_TRACK_TYPES = { [MKV_VIDEO_TRACK]: 'video', 2: 'sound', [MKV_SUBTITLE_TRACK]: 'subtitles' };
var MKV_DEFAULT_LANGUAGE = 'eng';
var MKV_DEFAULT_SCALE = 1e6; // nanoseconds
var MKV_HEADER_MAX_BYTES = 12;
var MKV_START_BYTES = 4096; // the table of contents is at the start
var MKV_LINE_BYTES = 2048; // more than nearly all lines, longer ones are read again
var MKV_DEFAULT_LINE_SECONDS = 5; // for the rare line that does not say how long it lasts
var MKV_TEXT_OF_CODEC = {
    'S_TEXT/UTF8': plain_text, 'S_TEXT/ASS': ass_text, 'S_TEXT/SSA': ass_text,
    'S_TEXT/WEBVTT': plain_text, 'D_WEBVTT/SUBTITLES': webm_text, 'D_WEBVTT/CAPTIONS': webm_text,
};
var MKV_PICTURE_OF_CODEC = { 'S_HDMV/PGS': pgs_picture, 'S_VOBSUB': vobsub_picture };

async function mkv_subtitles(read) {
    const index = await mkv_read_index(read);
    if (!index) { return []; }
    const tick = (mkv_uint(index.info, 'timestamp_scale') || MKV_DEFAULT_SCALE) / 1e9; // in seconds
    const tracks = mkv_children(index.tracks, 'track')
        .filter((entry) => mkv_uint(entry, 'track_type') == MKV_SUBTITLE_TRACK)
        .map(mkv_describe_track);
    const by_number = new Map(tracks.filter((track) => track.decode).map((track) => [track.number, track]));
    for (const cue of mkv_children(index.cues, 'cue_point')) {
        const start = mkv_uint(cue, 'cue_time') * tick;
        for (const place of mkv_children(cue, 'cue_positions')) {
            const track = by_number.get(mkv_uint(place, 'cue_track'));
            const relative = mkv_uint(place, 'cue_relative');
            if (!track || relative === undefined) { continue; }
            const cluster = index.start + mkv_uint(place, 'cue_cluster');
            const end_after = (ticks) => ticks ? start + ticks * tick : undefined;
            const line = { start, end: end_after(mkv_uint(place, 'cue_duration')) };
            line.read = async () => {
                const { ticks, ...content } = await mkv_read_line(read, cluster, relative, track);
                return { start, end: end_after(ticks) || line.end, ...content };
            };
            track.lines.push(line);
        }
    }
    for (const { lines, is_pictures } of tracks) {
        // a picture stays until the next one, which may be empty
        lines.forEach((line, i) => { line.end = line.end || (is_pictures && lines[i + 1] && lines[i + 1].start || line.start + MKV_DEFAULT_LINE_SECONDS); });
    }
    return tracks.map(({ label, lines }) => ({ label, lines, is_readable: lines.length > 0 }));
}

async function mkv_tracks(read) {
    const index = await mkv_read_index(read, ['tracks']);
    return index && mkv_children(index.tracks, 'track').map((entry) => {
        const type = mkv_child(entry, 'track_type');
        const at = index.tracks_at + type.byteOffset + type.length - 1 - index.tracks.byteOffset; // its last byte, in the film
        return {
            type: MKV_TRACK_TYPES[number_of(type)],
            show: [at, '\x02'], // what to write in the film, and where: this track is a sound…
            hide: [at, '!'], // …or one that browsers do not know
            name: utf8(mkv_child(entry, 'name')),
            codec: utf8(mkv_child(entry, 'codec')),
            language: utf8(mkv_child(entry, 'language')) || MKV_DEFAULT_LANGUAGE,
            width: mkv_uint(entry, 'video', 'width'),
            height: mkv_uint(entry, 'video', 'height'),
            channels: mkv_uint(entry, 'audio', 'channels'),
        };
    });
}

async function mkv_read_index(read, names = ['info', 'tracks', 'cues']) {
    const start = await read(0, MKV_START_BYTES);
    const segment = [...mkv_elements(start)].find((element) => element.id == MKV_ID.segment);
    if (!segment) { return null; }
    const position = new Map([...mkv_elements(segment.data)].map((element) => [element.id, element.at]));
    for (const seek of mkv_children(mkv_child(segment.data, 'seek_head'), 'seek')) {
        position.set(mkv_uint(seek, 'seek_id'), mkv_uint(seek, 'seek_position'));
    }
    if (!names.every((name) => position.has(MKV_ID[name]))) { return null; }
    const index = { head: start.subarray(0, segment.at), start: segment.start };
    await Promise.all(names.map(async (name) => {
        const at = segment.start + position.get(MKV_ID[name]), { data, start } = await mkv_read_whole(read, at, MKV_HEADER_MAX_BYTES);
        index[name] = data;
        index[name + '_at'] = at + start;
    }));
    return index;
}

// decode is missing when the kind of subtitles is not known here, or encrypted
function mkv_describe_track(entry) {
    const number = mkv_uint(entry, 'track_number');
    const language = utf8(mkv_child(entry, 'language')) || MKV_DEFAULT_LANGUAGE;
    const codec = utf8(mkv_child(entry, 'codec'));
    const header = utf8(mkv_child(entry, 'codec_private'));
    const encoding = mkv_child(entry, 'encodings', 'encoding');
    const compression = mkv_child(encoding, 'compression');
    const is_deflated = Boolean(compression) && !mkv_uint(compression, 'compression_algorithm');
    const text_of = MKV_TEXT_OF_CODEC[codec], picture_of = MKV_PICTURE_OF_CODEC[codec];
    const decode = text_of ? (bytes) => ({ text: text_of(utf8(bytes)) }) : picture_of && ((bytes) => ({ picture: () => picture_of(bytes, header) }));
    return {
        number,
        label: track_label(language, utf8(mkv_child(entry, 'name')), number),
        is_deflated,
        is_pictures: Boolean(picture_of),
        decode: !encoding || is_deflated ? decode : undefined,
        lines: [],
    };
}

async function mkv_read_line(read, cluster_at, relative, track) {
    const [cluster] = mkv_elements(await read(cluster_at, MKV_HEADER_MAX_BYTES));
    const { payload, ticks } = mkv_block(await mkv_read_whole(read, cluster_at + cluster.start + relative));
    return {
        ticks,
        ...track.decode(track.is_deflated ? await inflate(payload) : payload),
    };
}

async function mkv_read_whole(read, at, first_bytes = MKV_LINE_BYTES) {
    const [element] = mkv_elements(await read(at, first_bytes));
    return element.data.length < element.size ? mkv_elements(await read(at, element.start + element.size)).next().value : element;
}

// a block is alone, or in a group with its duration
function mkv_block({ id, data }) {
    const block = id == MKV_ID.block_group ? mkv_child(data, 'block') : id == MKV_ID.simple_block ? data : undefined;
    if (!block) { return {}; }
    const track = mkv_number(block, 0, false);
    return {
        track: track.value,
        payload: block.subarray(track.length + 3), // after the track, the time and the flags
        ticks: block == data ? undefined : mkv_uint(data, 'block_duration'),
    };
}

async function inflate(bytes) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
}

// the first byte tells the length: 1xxxxxxx is one byte, 01xxxxxx two...
function mkv_number(bytes, at, keep_marker) {
    const length = Math.clz32(bytes[at]) - 23;
    let value = keep_marker ? bytes[at] : bytes[at] & (0xFF >> length);
    for (let i = 1; i < length; i++) { value = value * 256 + bytes[at + i]; }
    return { value, length };
}

// `data` is cut short when the element goes past the end of `bytes`
function* mkv_elements(bytes) {
    let at = 0;
    while (at < bytes.length) {
        const id = mkv_number(bytes, at, true);
        const size = mkv_number(bytes, at + id.length, false);
        const start = at + id.length + size.length;
        if (!Number.isFinite(size.value)) { return; }
        yield { id: id.value, at, start, size: size.value, data: bytes.subarray(start, start + size.value) };
        at = start + size.value;
    }
}

function mkv_children(bytes, name) {
    return bytes ? [...mkv_elements(bytes)].filter((element) => element.id == MKV_ID[name]).map((element) => element.data) : [];
}

function mkv_child(bytes, ...path) {
    return path.reduce((data, name) => mkv_children(data, name)[0], bytes);
}

function mkv_uint(bytes, ...path) {
    return number_of(mkv_child(bytes, ...path));
}

/* .mp4, .m4v, .mov */

// Format: https://developer.apple.com/documentation/quicktime-file-format
// shortcut: films made of fragments (streaming) have no index here, read their `sidx` if one shows up
var MP4_HEADER_MAX_BYTES = 16;
var MP4_TRACK_START_BYTES = 2048; // what describes it, before its long tables
var MP4_SUBTITLE_TRACKS = ['sbtl', 'subt', 'subp', 'clcp', 'text'];
var MP4_TRACK_TYPES = { vide: 'video', soun: 'sound', sbtl: 'subtitles', subt: 'subtitles', subp: 'subtitles', clcp: 'subtitles' }; // text is mostly for chapters
var MP4_TEXT_OF_FORMAT = {
    tx3g: mp4_text, text: mp4_text,
    wvtt: (bytes) => mp4_children(bytes, 'vttc').map((cue) => utf8(mp4_child(cue, 'payl'))).join('\n'),
};

async function mp4_subtitles(read) {
    const moov = await mp4_read_moov(read);
    const movie_scale = mp4_time_scale(mp4_child(moov, 'mvhd'));
    const all_tracks = mp4_children(moov, 'trak').map((trak) => {
        const tkhd = mp4_child(trak, 'tkhd');
        return { trak, id: number_at(tkhd, tkhd[0] ? 20 : 12), chapters: numbers(mp4_child(trak, 'tref', 'chap'), 0) };
    });
    const chapters = all_tracks.flatMap((track) => track.chapters); // are text too
    return all_tracks
        .filter(({ trak, id }) => MP4_SUBTITLE_TRACKS.includes(mp4_type(trak)) && !chapters.includes(id))
        .map(({ trak, id }) => {
            const mdhd = mp4_child(trak, 'mdia', 'mdhd'), stbl = mp4_child(trak, 'mdia', 'minf', 'stbl');
            const scale = mp4_time_scale(mdhd);
            const delay = mp4_delay(mp4_child(trak, 'edts', 'elst'), movie_scale, scale);
            const text_of = MP4_TEXT_OF_FORMAT[utf8(mp4_child(stbl, 'stsd').subarray(12, 16))];
            const lines = !text_of ? [] : mp4_samples(stbl).filter(({ size }) => size > 2).map(({ at, size, time, duration }) => { // 2: no text
                const start = time / scale + delay, end = start + duration / scale;
                return { start, end, read: async () => ({ start, end, text: text_of(await read(at, size)) }) };
            });
            return { label: track_label(mp4_language(mdhd), utf8(mp4_child(trak, 'udta', 'name')), id), lines, is_readable: lines.length > 0 };
        });
}

async function mp4_tracks(read) {
    const moov = await mp4_find_moov(read), tracks = [];
    if (!moov) { return undefined; }
    for (let at = moov.at, box; at < moov.at + moov.size; at += box.start + box.size) {
        [box] = mp4_boxes(await read(at, MP4_TRACK_START_BYTES));
        if (!box) { break; }
        const mdia = box.id == 'trak' && mp4_child(box.data, 'mdia'), stsd = mdia && mp4_child(mdia, 'minf', 'stbl', 'stsd');
        if (!stsd) { continue; }
        const type = MP4_TRACK_TYPES[mp4_type(box.data)], tkhd = mp4_child(box.data, 'tkhd');
        tracks.push({
            type, codec: utf8(stsd.subarray(12, 16)), language: mp4_language(mp4_child(mdia, 'mdhd')),
            ...(type == 'video' ? { width: number_at(stsd, 40, 2), height: number_at(stsd, 42, 2) } : {}),
            ...(type == 'sound' ? { channels: mp4_channels(stsd) } : {}),
            show: [at + box.start + tkhd.byteOffset - box.data.byteOffset + 3, String.fromCharCode(tkhd[3] | 1)], // only the first one is enabled
            hide: [at + 4, 'free'], // not a track, but unused bytes
        });
    }
    return tracks;
}

// stsd says 2 for nearly all films; for AAC the real number is in the settings of its decoder (esds)
function mp4_channels(stsd) {
    const SOUND_AT = 44, said = number_at(stsd, 32, 2), esds = mp4_child(stsd.subarray(SOUND_AT), 'esds');
    if (!esds) { return said > 2 ? said : undefined; }
    let at = 4;
    for (const size of [3, 13, 0]) { // of the parts around these settings: each has a type, its length (1 to 4 bytes), then that
        while (esds[++at] & 0x80);
        at += 1 + size;
    }
    const channels = number_at(esds, at, 2) >> 3 & 15;
    return channels == 7 ? 8 : channels;
}

function mp4_type(trak) {
    return utf8(mp4_child(trak, 'mdia', 'hdlr').subarray(8, 12));
}

async function mp4_read_moov(read) {
    const moov = await mp4_find_moov(read);
    return moov && read(moov.at, moov.size);
}

// from box to box: it is often after the film
async function mp4_find_moov(read) {
    for (let at = 0, box; ; at += box.start + box.size) {
        [box] = mp4_boxes(await read(at, MP4_HEADER_MAX_BYTES));
        if (!box) { return undefined; }
        if (box.id == 'moov') { return { at: at + box.start, size: box.size }; }
    }
}

function mp4_time_scale(header) {
    return number_at(header, header && header[0] ? 20 : 12);
}

// 3 letters of 5 bits; .mov may have a number instead
function mp4_language(mdhd) {
    const code = number_at(mdhd, mdhd[0] ? 32 : 20, 2);
    return code < 0x400 || code == 0x7FFF ? '' : String.fromCharCode(...[10, 5, 0].map((shift) => 96 + (code >> shift & 31)));
}

// in seconds: the track may start after the film, or skip its own start
function mp4_delay(elst = [], movie_scale, scale) {
    const size = elst[0] ? 8 : 4;
    let delay = 0;
    for (let at = 8; at < elst.length; at += 2 * size + 4) {
        const is_empty = elst[at + size] == 0xFF; // -1
        if (!is_empty) { return delay - number_at(elst, at + size, size) / scale; }
        delay += number_at(elst, at, size) / movie_scale;
    }
    return delay;
}

// { at, size } in bytes, { time, duration } in the time scale of the track
function mp4_samples(stbl) {
    const table = (name, at = 8, size) => numbers(mp4_child(stbl, name), at, size);
    const [same_size, count, ...sizes] = table('stsz', 4);
    const durations = repeated(table('stts'));
    const runs = table('stsc'); // by 3: first chunk (from 1), samples in each chunk, description
    const samples = [];
    let run = 0, time = 0;
    [...table('stco'), ...table('co64', 8, 8)].forEach((at, chunk) => {
        if (runs[run + 3] == chunk + 1) { run += 3; }
        for (let left = runs[run + 1]; left > 0 && samples.length < count; left--) {
            const size = same_size || sizes[samples.length], duration = durations.next().value || 0;
            samples.push({ at, size, time, duration });
            at += size;
            time += duration;
        }
    });
    return samples;
}

// 2 7 1 9: 7 7 9
function* repeated(pairs) {
    for (let i = 0; i < pairs.length; i += 2) {
        for (let left = pairs[i]; left > 0; left--) { yield pairs[i + 1]; }
    }
}

// a film has 100 000s of them
function numbers(bytes, at, size = 4) {
    if (!bytes) { return []; }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
    return Array.from({ length: (bytes.length - at) / size }, (_, i) => size == 4 ? view.getUint32(at + i * size) : Number(view.getBigUint64(at + i * size)));
}

// its size, the text, then styling
function mp4_text(bytes) {
    return plain_text(decode_text(bytes.subarray(2, 2 + number_at(bytes, 0, 2))));
}

// same as mkv_elements
function* mp4_boxes(bytes) {
    for (let at = 0; at + 8 <= bytes.length;) {
        const is_big = number_at(bytes, at) == 1;
        const start = at + (is_big ? 16 : 8);
        const size = (is_big ? number_at(bytes, at + 8, 8) : number_at(bytes, at)) - (start - at);
        if (size < 0) { return; } // 0: until the end of the film
        yield { id: utf8(bytes.subarray(at + 4, at + 8)), at, start, size, data: bytes.subarray(start, start + size) };
        at = start + size;
    }
}

function mp4_children(bytes, id) {
    return bytes ? [...mp4_boxes(bytes)].filter((box) => box.id == id).map((box) => box.data) : [];
}

function mp4_child(bytes, ...path) {
    return path.reduce((data, id) => mp4_children(data, id)[0], bytes);
}

/* Subtitles that are pictures */

// { width, height, parts: [{ x, y, width, height, pixels }] }, the size is the one of the screen they were made for
function draw_picture(canvas, video, picture) {
    canvas.width = 0; // nothing left of the one before
    if (!picture) { return; }
    // DVD pixels are not square: the picture takes the shape of the film
    const stretch = picture.is_stretched ? video.videoWidth / video.videoHeight * picture.height / picture.width : 1;
    Object.assign(canvas, { width: picture.width * stretch, height: picture.height });
    for (const { x, y, width, height, pixels } of picture.parts) {
        canvas.getContext('2d').drawImage(canvas_of(width, height, pixels), x * stretch, y, width * stretch, height);
    }
}

function canvas_of(width, height, pixels, shown_width = width, shown_height = height) {
    const canvas = el('canvas', { width: shown_width, height: shown_height });
    canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(pixels.buffer), width), 0, 0);
    return canvas;
}

// a pixel as canvas stores it, clamped to 0-255
function pixel_of(red, green, blue, alpha) {
    return new Uint32Array(Uint8ClampedArray.of(red, green, blue, alpha).buffer)[0];
}

// Blu-ray, segments of: type (1 byte), size (2), data
// Format: https://blog.thescorpius.com/index.php/2017/07/15/presentation-graphic-stream-sup-files-bluray-subtitle-format/
// shortcut: each picture is read alone, one that reuses a part of the picture before it (fades) lacks that part
function pgs_picture(bytes) {
    const PALETTE = 0x14, OBJECT = 0x15, SCREEN = 0x16;
    const colors = new Uint32Array(256), objects = {};
    let screen = new Uint8Array();
    for (let at = 0, size; at < bytes.length; at += 3 + size) {
        size = number_at(bytes, at + 1, 2);
        const type = bytes[at], data = bytes.subarray(at + 3, at + 3 + size), id = number_at(data, 0, 2);
        if (type == SCREEN) { screen = data; }
        for (let i = 2; type == PALETTE && i < size; i += 5) {
            const [color, luma, cr, cb, alpha] = data.subarray(i, i + 5);
            const [y, r, b] = [1.164 * (luma - 16), cr - 128, cb - 128];
            colors[color] = pixel_of(y + 1.793 * r, y - 0.213 * b - 0.533 * r, y + 2.112 * b, alpha);
        }
        if (type == OBJECT && data[3] & 0x80) { objects[id] = { width: number_at(data, 7, 2), height: number_at(data, 9, 2), runs: [...data.subarray(11)] }; }
        else if (type == OBJECT && objects[id]) { objects[id].runs.push(...data.subarray(4)); } // the rest of a big one
    }
    const parts = [];
    for (let i = 11; i < screen.length; i += screen[i + 3] & 0x80 ? 16 : 8) {
        const object = objects[number_at(screen, i, 2)];
        if (object) { parts.push({ ...object, x: number_at(screen, i + 4, 2), y: number_at(screen, i + 6, 2), pixels: pgs_pixels(object, colors) }); }
    }
    return { width: number_at(screen, 0, 2), height: number_at(screen, 2, 2), parts };
}

// a color alone is one pixel, 0 starts a run: its flags and size, then its color
function pgs_pixels({ width, height, runs }, colors) {
    const pixels = new Uint32Array(width * height);
    for (let at = 0, pixel = 0; at < runs.length;) {
        let color = runs[at++], size = 1;
        if (!color) {
            const flags = runs[at++];
            size = flags & 0x40 ? (flags & 0x3F) << 8 | runs[at++] : flags & 0x3F;
            color = flags & 0x80 ? runs[at++] : 0;
        }
        pixels.fill(colors[color], pixel, pixel + size);
        pixel += size;
    }
    return pixels;
}

// DVD, read by half bytes. header: the .idx file, with the size of the screen and 16 colors
// Format: http://dvd.sourceforge.net/dvdinfo/spu.html
function vobsub_picture(bytes, header) {
    const COLORS = 3, ALPHAS = 4, AREA = 5, LINES = 6, SIZE_OF_COMMAND = [0, 0, 0, 4, 4, 12, 8];
    const [, screen_width, screen_height] = header.match(/size: *(\d+)x(\d+)/).map(Number);
    const palette = header.match(/palette: *(.*)/)[1].split(',').map((color) => parseInt(color, 16));
    const halves = [...bytes].flatMap((byte) => [byte >> 4, byte & 15]);
    const read = (at, size) => halves.slice(at, at + size).reduce((total, half) => total * 16 + half, 0);

    const place = {}; // of each command
    for (let at = 2 * read(4, 4) + 8, command; (command = read(at, 2)) in SIZE_OF_COMMAND && at < halves.length; at += 2 + SIZE_OF_COMMAND[command]) {
        place[command] = at + 2;
    }
    const colors = [3, 2, 1, 0].map((i) => {
        const color = palette[halves[place[COLORS] + i]];
        return pixel_of(color >> 16, color >> 8 & 255, color & 255, halves[place[ALPHAS] + i] * 17);
    });
    const [left, right, top, bottom] = [0, 3, 6, 9].map((i) => read(place[AREA] + i, 3));
    const width = right - left + 1, height = bottom - top + 1;

    const pixels = new Uint32Array(width * height);
    const at = [0, 4].map((i) => 2 * read(place[LINES] + i, 4)); // of the even lines, of the odd ones
    for (let y = 0; y < height; y++) {
        for (let x = 0, size; x < width; x += size) {
            let run = 0;
            for (let least = 4; least <= 256 && run < least / 4; least *= 4) { run = run * 16 + halves[at[y % 2]++]; }
            size = run >> 2 || width - x; // 0: the rest of the line
            pixels.fill(colors[run & 3], y * width + x, y * width + Math.min(x + size, width));
        }
        at[y % 2] += at[y % 2] % 2; // each line starts on a byte
    }
    return { width: screen_width, height: screen_height, is_stretched: true, parts: [{ x: left, y: top, width, height, pixels }] };
}

/* Tags, in place of what makes the names of films long and alike: first what the name says, then what is inside the film */

// By kind: how it is written, and what to show when it is not that. The title is what comes before all of them
var NAME_TAGS = [
    ['pixels', /\b(2160|1440|1080|720|576|480)p\b/i],
    ['video', /\b([xh][. ]?264|AVC)\b/i, 'H.264'], ['video', /\b([xh][. ]?265|HEVC)\b/i, 'H.265'], ['video', /\bAV1\b/i], ['video', /\bXviD\b/i, 'XviD'],
    ['depth', /\b10[. -]?bits?\b/i, '10 bit'], ['light', /\bHDR(10)?\b/],
    ['sound', /\b(E-?AC-?3(?!\w)|DDP(?=[. ]?\d)|DD\+)/i, 'E-AC-3'], ['sound', /\b(AC-?3(?!\w)|DD(?=\d[. ]\d))/i, 'AC-3'], ['sound', /\bAAC(?=\d[. ]\d|\W|$)/i, 'AAC'], ['sound', /\bDTS\b/],
    ['languages', /\b((TRUE)?FRENCH|VF[FQ]?)\b/, 'fr'], ['languages', /\b(MULTI|DUAL)\b/, 'multi'], ['subtitles', /\bVOSTFR\b/i, 'fr'],
    ['source', /\b(([A-Z]{2,4}|iP)[. ])?[Ww][Ee][Bb](-?DL|-?[Rr][Ii][Pp]|(?=[. -][xXhH]))\b/], ['source', /\b(Blu-?Ray|B[DR]Rip|HDTV|DVDRip|HDRip|HDLight)\b/i],
];
var CODEC_NAMES = { // .mkv, then .mp4
    'V_MPEG4/ISO/AVC': 'H.264', 'V_MPEGH/ISO/HEVC': 'H.265', V_AV1: 'AV1', V_VP9: 'VP9', V_VP8: 'VP8', 'V_MPEG4/ISO/ASP': 'MPEG-4', V_MPEG2: 'MPEG-2',
    A_AAC: 'AAC', A_AC3: 'AC-3', A_EAC3: 'E-AC-3', A_DTS: 'DTS', A_TRUEHD: 'TrueHD', A_OPUS: 'Opus', A_VORBIS: 'Vorbis', A_FLAC: 'FLAC', 'A_MPEG/L3': 'MP3',
    avc1: 'H.264', avc3: 'H.264', hvc1: 'H.265', hev1: 'H.265', av01: 'AV1', vp09: 'VP9', mp4v: 'MPEG-4',
    mp4a: 'AAC', 'ac-3': 'AC-3', 'ec-3': 'E-AC-3', dtsc: 'DTS', Opus: 'Opus', fLaC: 'FLAC',
};
var CHANNELS = { 1: ' 1.0', 2: ' 2.0', 6: ' 5.1', 8: ' 7.1' };
var TAG_KINDS = { // in this order: symbol, meaning, and where it goes when it has no place of its own; main.css gives the colors and the places
    format: ['📦', 'kind of file'], pixels: ['📺', 'size of the picture'], video: ['🎬', 'video codec'], depth: ['🎨', 'colors', 'video'], light: ['🎨', 'colors', 'video'],
    sound: ['🔊', 'sound'], languages: ['🗣️', 'spoken'], subtitles: ['💬', 'subtitles'], source: ['📥', 'made from'],
};
var TAGS_START_BYTES = 16384; // most .mkv describe their tracks there: one request

function tag_jobs(rows) {
    return rows.filter((row) => is_film(link_of(row))).map((row) => {
        const [cell] = row.cells, link = link_of(row), format = FORMATS[file_ext(link)], line = el('small', { className: 'tags' });
        const show = (facts) => { line.innerText = ''; line.append(...tag_places(film_tags(link, { ...split_name(link).said, ...JSON.parse(facts) }))); };
        const ask = format && (async () => JSON.stringify(await film_facts(format, range_reader(link))));
        cell.classList.add('tagged');
        if (is_tv_page()) { cell.querySelector('a > span').after(line); } else { cell.querySelector('a').before(line); } // in the list only the name is a link, a tile is all one button
        show('{}');
        return { key: PREVIEW_KEY + 'tags ' + preview_key(row), link, target: cell, show, ask };
    });
}

// The same places for all files, to be aligned
function tag_places(tags) {
    const places = Object.keys(TAG_KINDS).filter((kind) => !TAG_KINDS[kind][2]).map((place) => {
        const here = tags.filter(({ kind }) => (TAG_KINDS[kind][2] || kind) == place).map(({ text, title }) => el('i', { innerText: text, title }));
        return el('span', { className: place + (here.length > 1 ? ' many' : '') }, here.length ? [el('span', {}, here)] : []);
    });
    while (!places[places.length - 1].firstChild) { places.pop(); } // nothing to align after the last tag
    return places;
}

// The names that are shown, and sorted: shorter ones. The real one is in the tooltip
function name_files(rows) {
    for (const row of rows) {
        const link = link_of(row), tile = row.querySelector('a');
        tile.title = link;
        if (link.endsWith('/')) { continue; }
        const name = without_show(is_film(link) ? split_name(link).title : link, document.location.pathname);
        tile.querySelector('span').innerText = row.cells[0].dataset.sort = name;
    }
}

// In 'The.Show.S01.1080p/' and in 'The Show (2014)/Season 1/', 'The Show S01E01 Pilot' is 'S01E01 Pilot'.
// The two names can differ by their accents, capitals, punctuation and small words. '203_The Show EP03_Back' is 'S02E03 Back'
function without_show(title, path) {
    const GAP = String.raw`[^\p{L}\p{N}]*`, SMALL_WORDS = `(?:(?:and|et|the)${GAP})*`;
    const EPISODE = /^\W*(\d+[\W_]+)?(S\d{1,2}[ .]?E|\d{1,2}x\d\d|E(p(isode)?)?[ .]?\d|(Season|Saison) ?\d|\d+_\d)/i;
    const plain = title.normalize('NFD'); // the accents are apart from their letters, GAP takes them
    for (const folder of decodeURIComponent(path).split('/')) {
        const show = folder.normalize('NFD').replace(/\p{M}/gu, '').split(/[\W_](?:(?:19|20)\d\d|S\d|Season|Saison)/i)[0];
        const words = (show.match(/[\p{L}\p{N}]+/gu) || []).filter((word) => !/^(and|et|the)$/i.test(word));
        if (!words.length) { continue; }
        const letters = words.map((word) => [...word].join(GAP)).join(GAP + SMALL_WORDS);
        const name = String.raw`(?:${SMALL_WORDS}${letters}(?![\p{L}\p{N}])(?:${GAP}(?:19|20)\d\d(?!\d))?[^\p{L}\p{N}([]*)+`; // with its year, maybe twice
        const numbered = new RegExp(String.raw`^(\d)(\d\d)[\W_]+${name}(?:EP?\d+[\W_]*|(?=[\p{L}\p{N}]))`, 'iu'); // '203_The Show EP03_'
        const named = new RegExp(String.raw`^(\d+[\W_]+|\W*S\d+\W?Ep?\d+\W+(?=.* - ))?${name}`, 'iu'); // 'The Show ', '01 The Show ', 'S01E01 The Show '
        const short = plain.replace(numbered, 'S0$1E$2 ').replace(named, '$1');
        if (short != plain && EPISODE.test(short)) { return short.normalize().trim(); }
    }
    return title;
}

// 'The.Show.S01E01.Pilot.1080p.NF.WEB-DL.H.264-X.mkv': { title: 'The Show S01E01 Pilot', said: { pixels: '1080p', video: 'H.264', source: 'NF WEB-DL' } }
function split_name(link) {
    const name = link.slice(0, link.lastIndexOf('.')), words = name.replace(/_/g, ' '), said = {};
    let end = name.length;
    for (const [kind, pattern, shown] of NAME_TAGS) {
        const found = words.match(pattern);
        if (!found) { continue; }
        said[kind] = said[kind] || shown || found[0].replace('.', ' ');
        end = Math.min(end, found.index);
    }
    const title = end < name.length && name.slice(0, end).replace(/[\s._([-]+$/, '');
    if (!title) { return { title: name, said }; }
    const is_dotted = title.split(/[._]/).length > title.split(' ').length;
    return { title: is_dotted ? title.replace(/[._]+/g, ' ') : title, said };
}

// What is inside, without what is not known. The same kinds as NAME_TAGS, sound and languages can have several
async function film_facts(format, read) {
    const start = await read(0, TAGS_START_BYTES);
    const tracks = await format.tracks(async (at, size) => at + size <= start.length ? start.subarray(at, at + size) : read(at, size)) || [];
    const all = (type, describe) => {
        const found = new Set(tracks.filter((track) => track.type == type).map(describe).filter(Boolean));
        return found.size ? [...found] : undefined;
    };
    const [video = {}] = tracks.filter(({ type }) => type == 'video');
    return {
        pixels: video.width ? pixels_name(video) : undefined,
        video: CODEC_NAMES[video.codec],
        sound: all('sound', ({ codec, channels }) => CODEC_NAMES[codec] && CODEC_NAMES[codec] + (CHANNELS[channels] || '')),
        languages: all('sound', short_language),
        subtitles: all('subtitles', short_language),
    };
}

// 1920x800 is a 1080p film without its black bands
function pixels_name({ width, height }) {
    const lines = Math.max(Math.min(width, height), Math.max(width, height) * 9 / 16);
    return ([2160, 1440, 1080, 720].find((usual) => lines > usual * .9) || Math.round(lines)) + 'p';
}

// 'fre', 'fra' and 'fr-CA' are 'fr'
function short_language({ language }) {
    try { return Intl.getCanonicalLocales(language)[0].split('-')[0].replace(/^(und|zxx|mul|mis)$/, ''); } catch { return language; }
}

// [{ kind: 'sound', text: '🔊 E-AC-3 5.1', title: 'sound: E-AC-3 5.1' }, { kind: 'subtitles', text: '💬 FR', title: 'subtitles: FR' }…]
function film_tags(link, facts, mine = navigator.languages) {
    const first = mine.map((language) => language.split('-')[0]), said = { format: file_ext(link), ...facts };
    const in_order = (codes) => [...new Set([...first.filter((code) => codes.includes(code)), ...codes.sort()])].map((code) => code.toUpperCase());
    return Object.keys(TAG_KINDS).flatMap((kind) => {
        const [symbol, meaning] = TAG_KINDS[kind], all = [].concat(said[kind] || []);
        return (['languages', 'subtitles'].includes(kind) ? in_order(all) : all).map((one) => ({ kind, text: symbol + ' ' + one, title: meaning + ': ' + one }));
    });
}

/* Previews: a frame of each film and a small copy of each photo in place of their icons, made by the browser and kept in it */

var PREVIEW_WIDTH = 240;
var PREVIEW_TIMEOUT_MS = 20000;
var PREVIEW_KEY = 'ngxp preview ';
var PHOTO_SMALL_BYTES = 2e5; // read whole, the others never are
var PHOTO_START_BYTES = 66000; // the part with the small copy has 64 KB at most
var MKV_CLUSTER_START_BYTES = 65536; // enough to find its first key frame

// Asks the server as little as possible: once per file, only the ones on screen, one at a time, none while a film or a photo is open.
// jobs: [{ key, link, target, ask, show }], show() gets what ask() gives (a text, that is kept), when target is on screen
function work_on_screen(jobs) {
    const on_screen = new Set();
    let is_working = false;
    const work = async () => {
        if (is_working) { return; }
        is_working = true;
        for (const job of on_screen) { // also goes through the ones added meanwhile
            if (dom('.screen').length) { break; }
            on_screen.delete(job);
            observer.unobserve(job.target);
            await job.ask().then((answer) => { job.show(answer); keep(job.key, answer); }).catch(log_failure(job.link));
        }
        is_working = false;
    };
    for (const event of ['fullscreenchange', 'focusin']) { document.addEventListener(event, work); } // goes on once it is closed
    const job_of = new Map(jobs.map((job) => [job.target, job]));
    const observer = new IntersectionObserver((entries) => {
        for (const { target, isIntersecting } of entries) { on_screen[isIntersecting ? 'add' : 'delete'](job_of.get(target)); }
        work();
    });
    for (const { key, target, ask, show } of jobs) {
        const kept = localStorage.getItem(key);
        if (kept) { show(kept); } else if (ask) { observer.observe(target); }
    }
}

// another one when the file changes
function preview_key(row) {
    const [, size, date] = [...row.cells].map((cell) => cell.dataset.sort);
    return [document.location.pathname + link_of(row), size, date].join(' ');
}

function preview_jobs(rows) {
    const has_pixels = !is_hisense() || typeof VideoDecoder != 'undefined'; // else see setup_tile_film()
    return rows.flatMap((row) => {
        const link = link_of(row), size = row.cells[1].dataset.sort;
        if (!is_film(link) && !is_image(link)) { return []; }
        const icon = row.cells[0].querySelector('.fileicon');
        icon.classList.add('preview');
        const ask = is_film(link) ? has_pixels && (() => film_frame(link)) : () => photo_preview(link, size);
        return [{ key: PREVIEW_KEY + preview_key(row), link, target: icon, ask, show: (frame) => { icon.src = frame; } }];
    });
}

// these TVs give the pixels of a <video> to no page
function is_hisense() {
    return typeof Hisense != 'undefined';
}

async function photo_preview(link, size) {
    const is_small = size <= PHOTO_SMALL_BYTES;
    const start = await range_reader(link)(0, is_small ? size : PHOTO_START_BYTES);
    const { small, turns } = is_small ? { small: start } : exif_of(start);
    if (!small) { throw new Error('a big photo without a small one inside'); }
    const url = URL.createObjectURL(new Blob([small])), img = el('img', { src: url });
    try {
        await img.decode();
        const { naturalWidth: width, naturalHeight: height } = img;
        return small_picture(turns ? turned(img, width, height, turns) : img, turns % 2 ? width / height : height / width) || await Promise.reject(new Error('a blank photo'));
    } finally { URL.revokeObjectURL(url); }
}

// Cameras and phones put a small copy at the start of a .jpg, that is not turned like the photo is: { small, turns }, in quarters,
// and what they know of the photo: { photo, read_tags }, for photo_details()
// Format: https://www.media.mit.edu/pia/Research/deepview/exif.html
function exif_of(bytes) {
    const EXIF = 0xE1, HEADER = 10, ORIENTATION = 0x0112, SMALL_AT = 0x0201, SMALL_SIZE = 0x0202, TURNS = { 3: 2, 6: 1, 8: 3 };
    let at = 2; // from part to part: FF, type, size (2 bytes)
    while (bytes[at] == 0xFF && !(bytes[at + 1] == EXIF && utf8(bytes.subarray(at + 4, at + 8)) == 'Exif')) { at += 2 + number_at(bytes, at + 2, 2); }
    if (bytes[at] != 0xFF) { return {}; }

    const exif = bytes.subarray(at + HEADER), view = new DataView(exif.buffer, exif.byteOffset), is_little = exif[0] == 0x49; // I for Intel
    const u16 = (at) => view.getUint16(at, is_little), u32 = (at) => view.getUint32(at, is_little);
    const SIZES = { 3: 2, 4: 4, 5: 8 }, READ = { // by type
        2: (at, length) => utf8(exif.subarray(at, at + length)).trim(),
        3: u16,
        5: (at, length) => Array.from({ length }, (_, i) => u32(at + i * 8) / u32(at + i * 8 + 4)),
    };
    const read_tags = (at) => {
        const count = u16(at), tags = { next: u32(at + 2 + count * 12) };
        for (let i = 0, tag = at + 2; i < count; i++, tag += 12) {
            const type = u16(tag + 2), length = u32(tag + 4), size = length * (SIZES[type] || 1);
            const value = size > 4 ? u32(tag + 8) : tag + 8; // a long one is elsewhere
            if (value + size <= exif.length) { tags[u16(tag)] = (READ[type] || u32)(value, length); }
        }
        return tags;
    };
    const photo = read_tags(u32(4)), small = photo.next ? read_tags(photo.next) : {};
    return { small: small[SMALL_AT] && exif.subarray(small[SMALL_AT], small[SMALL_AT] + small[SMALL_SIZE]), turns: TURNS[photo[ORIENTATION]] || 0, photo, read_tags };
}

// { text: '2024-07-14 18:32   Pixel 7   1/125 s   f/1.8   ISO 100   26 mm', place: [48.8584, 2.2945] }, what there is of it
function photo_details({ photo, read_tags }) {
    if (!photo) { return { text: '' }; }
    const { 0x0110: camera, 0x8769: shot_at, 0x8825: gps_at } = photo;
    const { 0x9003: date = '', 0x829A: [seconds] = [], 0x829D: [aperture] = [], 0x8827: iso, 0x920A: [zoom] = [], 0xA405: zoom_35mm } = shot_at ? read_tags(shot_at) : {};
    const { 1: north, 2: latitude = [], 3: east, 4: longitude = [] } = gps_at ? read_tags(gps_at) : {};
    const degrees = ([degrees, minutes, seconds], is_negative) => Number(((degrees + minutes / 60 + seconds / 3600) * (is_negative ? -1 : 1)).toFixed(5));
    const place = [degrees(latitude, north == 'S'), degrees(longitude, east == 'W')];
    const [day] = date.match(/^[1-9]\d{3}:\d\d:\d\d \d\d:\d\d/) || ['']; // zeros or spaces when the camera did not know
    const text = [
        day.replace(':', '-').replace(':', '-'),
        camera,
        seconds > 0 && (seconds < .3 ? '1/' + Math.round(1 / seconds) : Math.round(seconds * 10) / 10) + ' s',
        aperture > 0 && 'f/' + Math.round(aperture * 10) / 10,
        iso && 'ISO ' + iso,
        (zoom_35mm || zoom > 0) && Math.round(zoom_35mm || zoom) + ' mm',
    ].filter(Boolean).join('   ');
    const is_real = Math.abs(place[0]) <= 90 && Math.abs(place[1]) <= 180 && place.some(Boolean); // 0, 0 when the phone did not know
    return is_real ? { text, place } : { text };
}

function turned(img, width, height, turns) {
    const canvas = el('canvas', turns % 2 ? { width: height, height: width } : { width, height }), context = canvas.getContext('2d');
    context.translate(canvas.width / 2, canvas.height / 2);
    context.rotate(turns * Math.PI / 2);
    context.drawImage(img, -width / 2, -height / 2);
    return canvas;
}

async function film_frame(link) {
    const format = FORMATS[file_ext(link)];
    if (!format) { throw new Error('no preview of this format'); }
    const film = await format.frame(range_reader(link));
    return await (is_hisense() ? decoded_picture(format.parts(film)) : played_picture(film)) || Promise.reject(new Error('a blank frame'));
}

async function played_picture(film) {
    const url = URL.createObjectURL(new Blob([film]));
    const video = el('video', { muted: true, preload: 'auto' });
    try {
        await new Promise((resolve, reject) => {
            setTimeout(() => reject(new Error('no answer')), PREVIEW_TIMEOUT_MS);
            video.addEventListener('loadeddata', resolve);
            video.addEventListener('error', () => reject(new Error('cannot be played here')));
            video.src = url;
        });
        const shape = video.videoHeight / video.videoWidth;
        return small_picture(video, shape) || small_picture(webgl_copy(video), shape);
    } finally {
        close_video(video);
        URL.revokeObjectURL(url);
    }
}

// stops the download and frees the decoder, a TV may have only one
function close_video(video) {
    video.removeAttribute('src');
    video.innerHTML = ''; // <source>
    video.load();
}

// Without <video>. Browsers have VideoDecoder on https pages only
// shortcut: no H.265, a Hisense TV refuses it here; the selected tile shows these films
async function decoded_picture({ codec, description, data }) {
    const config = /avc/i.test(codec)
        ? { codec: 'avc1.' + [...description.subarray(1, 4)].map((byte) => byte.toString(16).padStart(2, '0')).join(''), description }
        : { codec: CODEC_STRINGS[codec] || await Promise.reject(new Error('cannot decode ' + codec)) };
    const frame = await new Promise((resolve, reject) => {
        const decoder = new VideoDecoder({ output: resolve, error: reject });
        decoder.configure({ ...config, hardwareAcceleration: 'prefer-software' }); // the one that gives pixels
        decoder.decode(new EncodedVideoChunk({ type: 'key', timestamp: 0, data }));
        decoder.flush().then(() => { decoder.close(); reject(new Error('no frame')); }, reject);
    });
    try { return small_picture(frame, frame.displayHeight / frame.displayWidth); } finally { frame.close(); }
}

// <format>_parts(film) gives what a decoder needs from the film of one frame that <format>_frame() made
var CODEC_STRINGS = { V_VP8: 'vp8', V_VP9: 'vp09.00.51.08', vp09: 'vp09.00.51.08', V_AV1: 'av01.0.13M.08', av01: 'av01.0.13M.08' };

function mkv_parts(film) {
    const segment = mkv_child(film, 'segment'), track = mkv_child(segment, 'tracks', 'track');
    const block = [...mkv_elements(mkv_child(segment, 'cluster'))].find(({ id }) => id == MKV_ID.simple_block);
    return { codec: utf8(mkv_child(track, 'codec')), description: mkv_child(track, 'codec_private'), data: mkv_block(block).payload };
}

function mp4_parts(film) {
    const LIST_HEADER = 8, PICTURE_HEADER = 78;
    const [{ id, data }] = mp4_boxes(mp4_child(film, 'moov', 'trak', 'mdia', 'minf', 'stbl', 'stsd').subarray(LIST_HEADER));
    return { codec: id, description: mp4_child(data.subarray(PICTURE_HEADER), 'avcC'), data: mp4_child(film, 'mdat') };
}

// nothing when all of it has the same color
function small_picture(source, shape) {
    const width = PREVIEW_WIDTH, height = Math.round(width * shape);
    const canvas = el('canvas', { width, height }), context = canvas.getContext('2d');
    context.drawImage(source, 0, 0, width, height);
    const pixels = new Uint32Array(context.getImageData(0, 0, width, height).data.buffer);
    return pixels.some((pixel) => pixel != pixels[0]) ? canvas.toDataURL('image/jpeg', 0.6) : undefined;
}

// Firefox for Android draws films black on a canvas, but not here: https://bugzilla.mozilla.org/show_bug.cgi?id=1526207
function webgl_copy(video) {
    const { videoWidth: width, videoHeight: height } = video;
    const gl = el('canvas').getContext('webgl'), texture = gl.createTexture(), pixels = new Uint8Array(width * height * 4);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
    gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer());
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    const context = gl.getExtension('WEBGL_lose_context');
    if (context) { context.loseContext(); } // a page may only have a few
    // a DVD says it is wider than its picture: nothing was read there
    const is_read = (x, y) => pixels[(y * width + x) * 4 + 3] > 0, all = (length) => [...Array(length).keys()];
    return canvas_of(width, height, pixels, all(width).filter((x) => is_read(x, 0)).length, all(height).filter((y) => is_read(0, y)).length);
}

// <format>_frame(read) gives a film of one frame. Made of the index and one key frame of the film, all the server has to send.
// The frame is there 3 times: the decoder of a TV gives black for the first one.
var FRAME_TIMES = [0, 40, 80];

// the start is often black
function at_a_tenth(list) {
    return list[Math.floor(list.length / 10)];
}

async function mkv_frame(read) {
    const { head, start, info, tracks, cues } = await mkv_read_index(read) || {};
    const video = mkv_children(tracks, 'track').find((entry) => mkv_uint(entry, 'track_type') == MKV_VIDEO_TRACK);
    const number = mkv_uint(video, 'track_number');
    const place = at_a_tenth(mkv_children(cues, 'cue_point').flatMap((cue) => mkv_children(cue, 'cue_positions'))
        .filter((place) => mkv_uint(place, 'cue_track') == number));
    if (!place) { throw new Error('no index'); }
    const cluster_at = start + mkv_uint(place, 'cue_cluster');
    const [cluster] = mkv_elements(await read(cluster_at, MKV_CLUSTER_START_BYTES));
    let relative = mkv_uint(place, 'cue_relative');
    if (relative === undefined) { relative = [...mkv_elements(cluster.data)].find((element) => mkv_block(element).track == number).at; } // an old film
    const { payload } = mkv_block(await mkv_read_whole(read, cluster_at + cluster.start + relative));
    const KEY_FRAME = 0x80;
    return joined(head, mkv_write(MKV_ID.segment,
        mkv_write(MKV_ID.info, info),
        mkv_write(MKV_ID.tracks, mkv_write(MKV_ID.track, video)),
        mkv_write(MKV_ID.cluster, mkv_write(MKV_ID.timestamp, [0]),
            ...FRAME_TIMES.map((time) => mkv_write(MKV_ID.simple_block, [0x80 | number, 0, time, KEY_FRAME], payload)))));
}

function mkv_write(id, ...parts) {
    const data = joined(...parts);
    return joined(bytes_of_number(id).slice(Math.clz32(id) >> 3), bytes_of_number(0x10000000 | data.length), data); // 1: size on 4 bytes
}

async function mp4_frame(read) {
    const moov = await mp4_read_moov(read);
    const trak = mp4_children(moov, 'trak').find((trak) => mp4_type(trak) == 'vide');
    const mdia = mp4_child(trak, 'mdia'), minf = mp4_child(mdia, 'minf'), stbl = mp4_child(minf, 'stbl');
    const samples = stbl ? mp4_samples(stbl) : [];
    const key_frames = numbers(mp4_child(stbl, 'stss'), 8); // from 1; all of them when there is no list
    const frame = key_frames.length ? samples[at_a_tenth(key_frames) - 1] : at_a_tenth(samples);
    if (!frame) { throw new Error('no index'); }
    const copy = (from, ...ids) => joined(...ids.map((id) => mp4_write(id, mp4_child(from, id) || [])));
    const table = (id, ...values) => mp4_write(id, ...[0, ...values].map(bytes_of_number));
    const start = joined(mp4_write('ftyp', new TextEncoder().encode('isom\0\0\0\0isom')), mp4_write('mdat', await read(frame.at, frame.size)));
    return joined(start, mp4_write('moov', copy(moov, 'mvhd'), mp4_write('trak', copy(trak, 'tkhd'), mp4_write('mdia', copy(mdia, 'mdhd', 'hdlr'),
        mp4_write('minf', copy(minf, 'vmhd', 'dinf'), mp4_write('stbl', copy(stbl, 'stsd'),
            table('stts', 1, 3, frame.duration), table('stsc', 1, 1, 1, 1), table('stsz', frame.size, 3),
            table('stco', 3, ...FRAME_TIMES.map(() => start.length - frame.size))))))));
}

function mp4_write(id, ...parts) {
    const data = joined(new TextEncoder().encode(id), ...parts);
    return joined(bytes_of_number(data.length + 4), data);
}

function bytes_of_number(value) {
    return [24, 16, 8, 0].map((shift) => value >>> shift & 0xFF);
}

function joined(...parts) {
    const all = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
    parts.reduce((at, part) => { all.set(part, at); return at + part.length; }, 0);
    return all;
}

// shortcut: localStorage has room for some hundred previews, then starts again from none; IndexedDB has more
function keep(key, value) {
    try {
        localStorage.setItem(key, value);
    } catch {
        forget_previews();
        localStorage.setItem(key, value);
    }
}

function forget_previews() {
    Object.keys(localStorage).filter((key) => key.startsWith(PREVIEW_KEY)).forEach((key) => localStorage.removeItem(key));
}
