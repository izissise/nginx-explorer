/* The pages on a TV: tiles and a player, used with the arrows, OK and Back of a remote. The ▶️ of the other pages opens this player too.
Loaded after main.js and video.js */

var TV_KEY = 'ngxp tv'; // localStorage: 'yes' or 'no', once chosen with the 🛋️ button
var TV_LAST_TILE_KEY = 'ngxp tv last tile '; // sessionStorage, one for each directory
var TV_SPEEDS = [1, 1.25, 1.5, 2];
var TV_BAR_VISIBLE_MS = 3000;
var TV_SEEK_AFTER_MS = 400;

function is_tv({ userAgent, maxTouchPoints }, has_mouse) {
    if (userAgent.includes('TV')) { return true; }
    // Firefox on an Android TV says it is a phone, and a Hisense TV says it is a computer
    return !maxTouchPoints && (userAgent.includes('Android') || !has_mouse);
}

function has_mouse() {
    return matchMedia('(any-hover: hover)').matches;
}

function is_tv_page() {
    return (localStorage.getItem(TV_KEY) || (is_tv(navigator, has_mouse()) ? 'yes' : 'no')) == 'yes';
}

function toggle_tv() {
    localStorage.setItem(TV_KEY, document.documentElement.classList.contains('tv') ? 'no' : 'yes');
    reload_page();
}

function setup_tv() {
    // having no mouse is only a hint: the 🛋️ button stays, to leave these pages on a computer
    dom('#menu input[title="TV mode"]')[0].classList.toggle('hide', is_tv(navigator, true));
    add_play_buttons(is_tv_page());
    if (!is_tv_page()) { document.documentElement.classList.add('mouse'); return; } // or a finger

    const { pathname } = document.location;
    document.documentElement.classList.add('tv');
    if (is_hisense()) {
        document.documentElement.classList.add('hisense');
        setup_install();
        setup_tile_film();
    }
    document.body.prepend(el('nav', {}, path_links(pathname)));
    dom('#ftbody').forEach((list) => list.classList.toggle('posters', dom('.preview').length > 0));
    hide_subtitle_files([...dom('#ftbody tr')]);
    for (const tile of tiles().filter((tile) => !has_scripts(tile.dataset.link))) { tile.removeAttribute('download'); } // OK on a text file shows it

    document.addEventListener('keydown', on_remote_key);
    document.addEventListener('click', on_tile_click);
    if (is_tv(navigator, has_mouse())) { setup_cursor_remote(); } else { setup_mouse(); }

    const last_tile = sessionStorage.getItem(TV_LAST_TILE_KEY + pathname);
    focus_on(tiles().find((tile) => tile.dataset.link == last_tile) || tiles()[0] || focusable()[0]);
}

// '/films/2024/' gives 🗃️ › films › 2024, all links but the last one
function path_links(pathname) {
    const names = pathname.split('/').slice(1, -1);
    return ['', ...names].map((name, i) => el(i && i == names.length ? 'span' : 'a', {
        innerText: decodeURIComponent(name) || '🗃️',
        href: ['', ...names.slice(0, i), ''].join('/'),
    }));
}

// Opened from this site, these files could do all that the logged user can
function has_scripts(link) {
    return /\.(s?html?|xhtml|xml|svgz?)$/i.test(link);
}

// 'film.fr.srt' and 'Subs/' are of no use in the listing: the player finds them by itself
function hide_subtitle_files(rows) {
    const files = rows.map(link_of);
    const films = files.filter(is_film);
    const subtitles = films.flatMap((film) => srt_files_of(film, files).map(({ file }) => file));
    rows.forEach((tr, i) => tr.classList.toggle('hide', subtitles.includes(files[i]) || films.length > 0 && SUBTITLES_FOLDER.test(files[i])));
}

/* The keys of the remote */

// Many TVs give these keys no name, or one of their own
var KEY_OF_CODE = {
    461: 'GoBack', 10009: 'GoBack', // LG and Hisense, Samsung
    415: 'MediaPlay', 19: 'MediaPause', 463: 'MediaPlayPause', 412: 'MediaRewind', 417: 'MediaFastForward',
    413: 'MediaStop', 424: 'MediaTrackPrevious', 425: 'MediaTrackNext', 427: 'ChannelUp', 428: 'ChannelDown', 460: 'Subtitle',
    403: 'ColorF0Red', 404: 'ColorF1Green', 405: 'ColorF2Yellow', 406: 'ColorF3Blue',
};
// Remotes do not all have the same buttons, so an action can have several
var BUTTONS = {
    move: ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'],
    back: ['Escape', 'GoBack', 'BrowserBack', 'Backspace'],
    previous_image: ['ArrowLeft'],
    next_image: ['ArrowRight'],
    play_or_pause: ['Enter', 'MediaPlayPause', ' '],
    play: ['MediaPlay'],
    pause: ['MediaPause'],
    stop: ['MediaStop'],
    rewind: ['ArrowLeft'],
    forward: ['ArrowRight'],
    rewind_fast: ['MediaRewind'],
    forward_fast: ['MediaFastForward'],
    restart: ['ColorF0Red', '0'],
    vlc: ['1'],
    next_sound: ['2', 'MediaAudioTrack'],
    next_subtitles: ['ArrowUp', 'Subtitle'],
    previous_subtitles: ['ColorF1Green'],
    speed: ['ArrowDown'],
    previous_film: ['ColorF2Yellow', 'MediaTrackPrevious', 'ChannelDown', 'PageDown'],
    next_film: ['ColorF3Blue', 'MediaTrackNext', 'ChannelUp', 'PageUp'],
};
var LISTING_KEYS = keys_for({ move: move_focus, back: leave_directory, vlc: tile_to_vlc });
var remote_keys = LISTING_KEYS; // what each key does now, open_screen() changes it

// { action: function } gives { key: function }
function keys_for(actions) {
    const keys = {};
    for (const action in actions) {
        for (const key of BUTTONS[action]) { keys[key] = actions[action]; }
    }
    return keys;
}

function on_remote_key(event) {
    const { target } = event, key = KEY_OF_CODE[event.keyCode] || event.key;
    if (event.defaultPrevented) { return; } // the open screen did it
    if (event.altKey || event.ctrlKey || event.metaKey) { return; } // a shortcut of the browser
    const is_text = ['text', 'password'].includes(target.type);
    if (is_text && (key.length == 1 || ['ArrowLeft', 'ArrowRight', 'Backspace'].includes(key))) { return; } // for the text
    if (is_text && key == 'Enter' && [...target.form.elements].some(({ value }) => !value)) {
        event.preventDefault(); // the form is not filled yet, do not send it
        open_keyboard(target);
    } else if (remote_keys[key]) {
        event.preventDefault();
        remote_keys[key](event);
    } else if (key == 'Enter' && event.repeat) {
        event.preventDefault(); // the browser clicks on Enter, once is enough when OK is held
    }
}

// A TV shows its keyboard when a field gets the focus during a key press
function open_keyboard(field) {
    field.blur();
    field.focus();
}

function leave_directory() {
    if (document.location.pathname != '/') {
        document.location.href = '..';
    } else if (navigator.userAgent.includes('VIDAA')) {
        window.close(); // installed as an app on a Hisense TV: nothing else closes it
    }
}

function tiles() {
    return [...dom('#ftbody tr:not(.hide) a')];
}

function focusable() {
    return [...dom('a[href], input:not(:disabled)')].filter((element) => element.getClientRects().length); // the visible ones
}

function focus_on(element) {
    if (!element) { return; }
    element.focus({ preventScroll: true });
    element.scrollIntoView({ block: 'center' });
}

function move_focus({ key }) {
    const elements = focusable();
    const current = elements.indexOf(document.activeElement);
    if (current < 0) { focus_on(tiles()[0] || elements[0]); return; }
    const boxes = elements.map((element) => element.getBoundingClientRect());
    focus_on(elements[box_towards(key, boxes[current], boxes)]);
}

// Index of the closest box in the direction of the arrow, undefined when there is none
function box_towards(key, from, boxes) {
    const distance_to = {
        ArrowUp: (box) => from.top - box.bottom,
        ArrowDown: (box) => box.top - from.bottom,
        ArrowLeft: (box) => from.left - box.right,
        ArrowRight: (box) => box.left - from.right,
    }[key];
    const is_in_row = (box) => box.top < from.bottom && box.bottom > from.top;
    const is_allowed = ['ArrowLeft', 'ArrowRight'].includes(key) ? is_in_row : () => true;
    const [closest] = boxes
        .map((box, index) => ({ box, index, distance: Math.round(distance_to(box)), shift: Math.abs(box.left - from.left) }))
        .filter(({ box, distance }) => distance >= 0 && is_allowed(box))
        .sort((a, b) => a.distance - b.distance || a.shift - b.shift); // in the next row, the one most in line
    return closest && closest.index;
}

/* What OK opens: images, films and music. The browser opens the rest (directories, texts...) */

function on_tile_click(event) {
    const tile = event.target.closest('#ftbody a');
    if (!tile) { return; }
    const { link } = tile.dataset, open = is_image(link) ? open_image : is_playable(tile) && open_player;
    sessionStorage.setItem(TV_LAST_TILE_KEY + document.location.pathname, link);
    if (open) { event.preventDefault(); open(tile); }
}

function is_playable({ dataset }) {
    return [...FILM_EXTENSIONS, ...SOUND_EXTENSIONS].includes(file_ext(dataset.link));
}

// Shows an element over the whole page until Back. `keys` replaces what the remote does meanwhile,
// on_close() gives the tile to focus afterwards. Returns a function that closes it.
function open_screen(screen, keys, on_close) {
    const close = () => {
        if (!screen.isConnected) { return; } // already closed
        remote_keys = LISTING_KEYS;
        screen.remove(); // also leaves full screen
        focus_on(on_close());
    };
    remote_keys = { ...keys, ...keys_for({ back: close }) };
    screen.addEventListener('keydown', on_remote_key); // only a TV page listens to them all the time
    screen.classList.add('screen');
    screen.tabIndex = -1; // can have the focus, to get the keys
    document.body.append(screen);
    screen.focus();
    // in full screen the browser keeps the Back key for itself: it leaves full screen, and that is all the page sees
    screen.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) { close(); } });
    if (screen.requestFullscreen) { screen.requestFullscreen().catch(log_failure('full screen')); }
    return close;
}

// '48.8584° N, 2.2945° E', opens the map there. Nothing is sent to it before a click
function map_link([latitude, longitude]) {
    return el('a', {
        innerText: '{0}° {1}, {2}° {3}'.format(Math.abs(latitude), latitude < 0 ? 'S' : 'N', Math.abs(longitude), longitude < 0 ? 'W' : 'E'),
        href: 'https://www.openstreetmap.org/?mlat={0}&mlon={1}#map=15/{0}/{1}'.format(latitude, longitude),
        target: '_blank', rel: 'noopener noreferrer',
    });
}

function open_image(tile) {
    const images = tiles().filter(({ dataset }) => is_image(dataset.link));
    const img = el('img'), title = el('span'), keys = el('span'), bar = el('div', { className: 'tv_bar' }, [title, keys, el('i')]);
    const screen = el('div', {}, [img, bar]);
    let current = images.indexOf(tile);
    const show = (index) => {
        if (!images[index]) { return; } // before the first one or after the last one
        current = index;
        const { link } = images[index].dataset;
        const details = el('i'); // a new one for each photo: what is read too late goes nowhere
        bar.replaceChild(details, bar.querySelector('i'));
        range_reader(link)(0, PHOTO_START_BYTES).then((start) => {
            const { text, place } = photo_details(exif_of(start));
            details.append(text, ...(place ? ['   📍 ', map_link(place)] : []));
        }).catch(log_failure(link));
        img.src = encodeURIComponent(link);
        title.innerText = link;
        keys.innerText = '{0} / {1}   ◀ ▶'.format(index + 1, images.length);
    };
    show(current);
    hide_bar_when_idle(screen);
    open_screen(screen, keys_for({
        previous_image: () => show(current - 1),
        next_image: () => show(current + 1),
    }), () => images[current]);
}

/* The player */

function film_player(link) {
    return el('div', { className: 'player' }, [
        el('video', { preload: 'none', playsInline: true }, [ // else an iPhone opens its own player, without this one's bar
            el('source', { src: encodeURIComponent(link) }) // no type: browsers that say no to mkv or avi may still play them
        ]),
    ], { 'data-film': link });
}

function open_player(tile) {
    const { link } = tile.dataset;
    const player = film_player(link), video = player.querySelector('video');
    const bar = film_bar(link);
    const sound_note = sound_note_of(video, link);
    const draw = () => draw_film_bar(bar, video, seeker.time(), loader, sound_note);
    const seeker = seeker_of(video, draw);

    const play = () => video.play().catch(log_failure(link));
    const loader = film_loader(video, tile.closest('tr').cells[1].dataset.sort, play);
    const pause = () => { loader.cancel(); video.pause(); };
    const play_or_pause = () => { if (video.paused) { play(); } else { pause(); } };
    const next_speed = () => { const speeds = tv_speeds(); video.playbackRate = speeds[(speeds.indexOf(video.playbackRate) + 1) % speeds.length]; };
    const to_vlc = () => { if (has_vlc()) { pause(); play_in_vlc(link); } };
    const restart = () => { video.currentTime = 0; play(); };
    const once = (action) => ({ repeat }) => { if (!repeat) { action(); } }; // not again while the key is held

    player.append(bar.element);
    hide_bar_when_idle(player);
    for (const event of ['timeupdate', 'play', 'pause', 'waiting', 'canplay', 'loadedmetadata', 'ratechange']) { video.addEventListener(event, draw); }
    player.addEventListener('error', () => { bar.title.innerText = '⚠️ This browser cannot play {0}'.format(link); draw(); }, true);

    // on a computer, the mouse
    video.addEventListener('click', play_or_pause);
    bar.speed.addEventListener('click', next_speed);
    bar.sound.addEventListener('click', () => sound.next());
    bar.subtitles.addEventListener('click', () => film.next(1));
    if (bar.vlc) { bar.vlc.addEventListener('click', to_vlc); }
    if (bar.close) { bar.close.addEventListener('click', () => close()); }
    bar.progress.addEventListener('click', ({ offsetX }) => { video.currentTime = offsetX / bar.progress.offsetWidth * video.duration; });

    let tile_after = tile;
    const open_other = (step) => once(() => {
        const films = tiles().filter(is_playable), other = films[films.indexOf(tile) + step];
        if (!other) { return; } // this is the first one or the last one
        close();
        on_tile_click({ target: other, preventDefault() {} });
    });
    const close = open_screen(player, keys_for({
        play_or_pause: once(play_or_pause),
        play,
        pause,
        stop: () => close(),
        rewind: seeker.move(-10),
        forward: seeker.move(10),
        rewind_fast: seeker.move(-60),
        forward_fast: seeker.move(60),
        restart: once(restart),
        vlc: once(to_vlc),
        next_sound: once(() => sound.next()),
        next_subtitles: once(() => film.next(1)),
        previous_subtitles: once(() => film.next(-1)),
        speed: once(next_speed),
        previous_film: open_other(-1),
        next_film: open_other(1),
    }), () => {
        clearInterval(timer);
        video.pause();
        close_video(video);
        return tile_after;
    });
    video.addEventListener('ended', () => {
        if (seeker.time() < video.currentTime) { // ◀ was pressed just before the end: goes on from there
            video.addEventListener('seeked', play, { once: true });
            return;
        }
        const all = tiles();
        tile_after = all[all.indexOf(tile) + 1] || tile;
        close();
    });

    const film = open_film(player, (name) => { bar.subtitles.value = '💬 ' + name; });
    const sound = sound_choice(video, link, (name) => { // there is a choice
        if (!bar.sound.value) { bar.keys.append('   2 🗣️'); }
        bar.sound.value = '🗣️ ' + name;
        bar.sound.classList.remove('hide');
    });
    const timer = setInterval(() => { loader.check(); draw(); }, LOAD_CHECK_MS);
    video.preload = 'auto';
    if (is_film(link)) { loader.fill(); } else { play(); }
    draw();
}

function is_pointed() {
    return document.documentElement.classList.contains('mouse');
}

// Android TVs may have it, and computers. The other TVs do not
function has_vlc() {
    return navigator.userAgent.includes('Android') || has_mouse() && !is_tv(navigator, true);
}

function vlc_button(onclick = null) {
    return el('input', { type: 'button', value: '🎞️', title: 'play in VLC', onclick });
}

// On a TV page OK plays, and only the selected tile shows the one of VLC, in the tile: the arrows do not stop on it
function add_play_buttons(is_tv_page) {
    for (const tile of tiles().filter(is_playable)) {
        if (!is_tv_page) { tile.parentNode.prepend(el('input', { type: 'button', value: '▶️', title: 'play here', onclick: () => open_player(tile) })); }
        if (!has_vlc()) { continue; }
        const onclick = (event) => {
            event.preventDefault();
            event.stopPropagation(); // else the tile opens too
            play_in_vlc(tile.dataset.link);
        };
        if (is_tv_page) { tile.append(el('b', { innerText: '1 🎞️', title: 'play in VLC', onclick })); } else { tile.parentNode.prepend(vlc_button(onclick)); }
    }
}

function tile_to_vlc({ repeat }) {
    const button = document.activeElement.querySelector('b');
    if (button && !repeat) { button.click(); }
}

// shortcut: a Hisense TV plays files at 2x whatever is asked above 1x; it has all speeds with MediaSource, for films rewritten as fragmented mp4
function tv_speeds() {
    return is_hisense() ? [1, 2] : TV_SPEEDS;
}

function film_bar(link) {
    const colors = { red: '⏹', limegreen: '‹ 💬', gold: '⏮', dodgerblue: '⏭' };
    const has_colors = 'VK_RED' in window; // a TV with these buttons on its remote
    const button = (title, more) => el('input', { type: 'button', title, ...more });
    const buttons = {
        speed: button('speed'),
        sound: button('sound', { className: 'hide' }),
        subtitles: button('subtitles'),
        ...(is_pointed() && has_vlc() ? { vlc: vlc_button() } : {}),
        ...(is_pointed() ? { close: button('close', { value: '✖️' }) } : {}),
    };
    const parts = {
        title: el('span', { innerText: link }),
        buttons: el('div', {}, Object.values(buttons)),
        time: el('span'),
        progress: el('progress'),
        keys: el('span', { innerText: '◀ ▶ 10 s   ▲ 💬   ▼ ⏩   OK ⏯' + (has_colors ? '' : '   0 ⏹') + (has_vlc() ? '   1 🎞️' : '') },
            Object.keys(has_colors ? colors : {}).map((color) => el('b', { innerText: colors[color], style: 'border-color: ' + color }))),
        note: el('i'),
    };
    return { element: el('div', { className: 'tv_bar' }, Object.values(parts)), ...parts, ...buttons };
}

function draw_film_bar({ time, progress, speed, note }, video, at, loader, sound_note) {
    const duration = Number.isFinite(video.duration) ? video.duration : 0; // not known at first
    const is_waiting = loader.is_filling() || !video.paused && video.readyState < 3; // HAVE_FUTURE_DATA
    const state = is_waiting ? '⏳' : video.paused ? '⏸' : '▶';
    time.innerText = '{0} {1} / {2}'.format(state, format_time(at), format_time(duration));
    progress.max = duration || 1;
    progress.value = at;
    speed.value = '⏩ {0}x'.format(video.playbackRate);
    note.innerText = loader.note() || sound_note();
    const is_music = !video.videoWidth;
    video.parentNode.classList.toggle('awake', video.paused || is_music || video.error); // the bar stays
}

// Browsers play a film without its sound when they cannot read it (AC-3, E-AC-3, DTS), and do not say so.
// Only Firefox has mozHasAudio; Chrome counts what it decoded, so after a second of film.
// Where the pictures are not counted either (Safari, players of TVs), nothing is known
function is_silent({ mozHasAudio, webkitAudioDecodedByteCount, webkitVideoDecodedByteCount, played }) {
    const last = played.length - 1;
    return last >= 0 && played.end(last) - played.start(last) > 1
        && (mozHasAudio === false || webkitAudioDecodedByteCount === 0 && webkitVideoDecodedByteCount > 0);
}

// Gives what to say of a film that is silent. Its tracks are only read then, to know if it has a sound
function sound_note_of(video, link) {
    const cannot_play = (names) => '🔇 this browser cannot play the sound of this film' + names + (has_vlc() ? ', try 🎞️' : '');
    const format = FORMATS[file_ext(link)];
    let note;
    return () => {
        if (!is_silent(video)) { return ''; }
        if (!note) {
            note = cannot_play('');
            if (format) {
                format.tracks(range_reader(link)).then((tracks) => {
                    const names = new Set((tracks || []).filter(({ type }) => type == 'sound').map(({ codec }) => CODEC_NAMES[codec] || codec));
                    if (tracks) { note = names.size ? cannot_play(' (' + [...names].join(', ') + ')') : '🔇 this film has no sound'; }
                }).catch(log_failure(link));
            }
        }
        return note;
    };
}

function hide_bar_when_idle(screen) {
    let timer;
    const wake = () => {
        screen.classList.remove('idle');
        clearTimeout(timer);
        timer = setTimeout(() => screen.classList.add('idle'), TV_BAR_VISIBLE_MS);
    };
    for (const event of ['mousemove', 'click', 'keydown', 'touchstart']) { screen.addEventListener(event, wake); }
    wake();
}

// Each time the film moves, the server has to send another part of it. So presses only move the time
// that is shown, 3 times faster when the key is held, and the film goes there after the last one.
function seeker_of(video, draw) {
    let target, timer; // target: undefined when no key was pressed lately
    const time = () => target === undefined ? video.currentTime : target;
    const go = () => {
        video.currentTime = target;
        target = undefined;
    };
    const move = (seconds) => ({ repeat }) => {
        target = Math.min(Math.max(time() + seconds * (repeat ? 3 : 1), 0), video.duration || 0);
        clearTimeout(timer);
        timer = setTimeout(go, TV_SEEK_AFTER_MS);
        draw();
    };
    return { time, move };
}

function format_time(seconds) {
    return new Date(seconds * 1000).toISOString().slice(11, 19);
}

function short_time(seconds) {
    return format_time(seconds).replace(/^00:0?/, '');
}

/* Films too big for the network

What arrives is measured all the time. When it is not enough to play until the end, the film waits until enough is loaded,
or all that the browser keeps: about 40 MB on a Hisense TV. */

var LOAD_CHECK_MS = 500;
var LOAD_WINDOW_SECONDS = 10; // the speed is the one of the last seconds
var LOAD_FULL_SECONDS = 5; // nothing more for that long: the browser keeps no more
var LOAD_ROOM_KEY = 'ngxp room'; // localStorage: how many bytes that was, at most
var LOAD_MARGIN = .9; // the network is not steady
var FASTEST_NETWORK = 125e6; // bytes per second

// In seconds of film: `ahead` is loaded, `left` is to play, `room` can be kept, `speed` arrive each second and `rate` are played.
// wait: before it starts, lasts: until it has to stop again
function loading_plan({ ahead, left, room, speed, rate }) {
    const lost = Math.max(rate - speed, 0); // each second
    const needed = (left - 1) * lost / rate;
    return {
        is_enough: ahead >= needed,
        wait: Math.max(Math.min(needed, room) - ahead, 0) / speed,
        lasts: needed > room ? room / lost : Infinity,
    };
}

function film_loader(video, size, play) {
    const seconds = () => performance.now() / 1000;
    const opened = seconds();
    let samples = [{ now: opened, has: 0, until: 0 }], is_filling = false, has_jumped = false, grew = opened, note = '';
    const ahead = () => {
        const { buffered, currentTime } = video;
        for (let i = 0; i < buffered.length; i++) {
            if (currentTime <= buffered.end(i)) { return buffered.end(i) - currentTime; }
        }
        return 0;
    };
    const fill = (now = seconds()) => {
        is_filling = true;
        grew = now;
        video.pause();
    };
    const start = (message) => {
        is_filling = false;
        note = message;
        samples = [];
        play();
    };
    const check = (now = seconds()) => {
        const { currentTime, duration, playbackRate: rate, seeking } = video, left = duration - currentTime;
        const has = ahead(), until = currentTime + has, bytes = size / duration; // of a second of film
        if (!duration || seeking || has_jumped) { samples = [{ now, has: 0, until: currentTime }]; has_jumped = false; } // all may be there at the next check
        else if (until * bytes > (now - opened) * FASTEST_NETWORK) { return; } // a Hisense TV first says that all of it is there
        else if (!samples.length || until > samples[samples.length - 1].until) { samples.push({ now: grew = now, has, until }); }
        while (samples.length > 2 && now - samples[1].now > LOAD_WINDOW_SECONDS) { samples.shift(); }

        const [first = { now, has, until }] = samples, grown = until - first.until, lasted = grew - first.now;
        const speed = lasted > 0 ? grown / lasted : 0, is_measured = lasted > LOAD_WINDOW_SECONDS / 2;
        const mbits = (speed) => Math.round(speed * bytes * 8 / 1e6);
        if (is_filling) {
            const is_stuck = now - grew > LOAD_FULL_SECONDS, is_full = is_stuck && has > 2;
            const kept = Number(localStorage.getItem(LOAD_ROOM_KEY)), most = is_full ? Math.max(kept, has * bytes) : kept;
            if (most > kept) { keep(LOAD_ROOM_KEY, most); }
            const room = (is_full ? has : most / bytes) || Infinity;
            const { is_enough, wait, lasts } = loading_plan({ ahead: has, left, room, speed: speed * LOAD_MARGIN, rate });
            const is_sure = is_measured || grown - 1 > 2 * lasted * rate || left - has < 1; // -1: a TV counts in whole seconds
            const how_long = lasts < Infinity ? 'for {0}: the film needs {1} Mbit/s, the network gives {2}'.format(short_time(lasts), mbits(rate), mbits(speed)) : 'without a stop';
            note = is_stuck ? 'waits for the network' : is_measured ? 'plays in {0}, {1} (OK: now)'.format(short_time(wait), how_long) : '';
            if (is_enough && is_sure) { start(''); }
            else if (is_full) { start('plays ' + how_long); }
            else if (is_stuck && !video.played.length) { start(''); } // some browsers load nothing before
        } else if (is_measured) {
            const falls = (first.has - has) / (now - first.now), lasts = has / falls;
            const is_slow = falls > .15 && video.networkState == 2; // NETWORK_LOADING: the browser did not choose to stop
            note = is_slow && lasts < left / rate ? 'stops in {0} to load more'.format(short_time(lasts)) : '';
        }
    };
    video.addEventListener('play', () => { is_filling = false; }); // OK was pressed
    video.addEventListener('seeking', () => { has_jumped = true; }); // may be over at the next check
    video.addEventListener('waiting', () => { if (!video.seeking && ahead() < 2) { fill(); } });
    return { fill, check, is_filling: () => is_filling, note: () => note, cancel: () => { is_filling = false; } };
}

/* The selected tile shows its film, stopped on an image, when it has no preview: a Hisense TV gives the pixels of a video to no
page (see decoded_picture() for the films it can decode without), and shows one video at a time */

var TILE_FILM_AFTER_MS = 700;

function setup_tile_film() {
    let video, timer;
    document.addEventListener('focusin', ({ target }) => {
        clearTimeout(timer);
        if (video) { close_video(video); video.remove(); }
        const icon = is_film(target.dataset.link || '') && target.querySelector('.preview');
        timer = icon && setTimeout(() => {
            if (!icon.src.startsWith('data:')) { video = tile_film(target.dataset.link, icon); }
        }, TILE_FILM_AFTER_MS);
    });
}

function tile_film(link, icon) {
    const video = el('video', { muted: true, preload: 'auto', className: 'fileicon', src: encodeURIComponent(link) });
    let from; // the start is often black
    video.onloadedmetadata = () => {
        const { seekable } = video;
        from = seekable.length ? seekable.end(0) / 10 : 3;
        if (seekable.length) { video.currentTime = from; } // not in a film without index
        video.play().catch(log_failure(link));
    };
    video.ontimeupdate = () => {
        if (video.seeking || video.currentTime <= from) { return; }
        video.ontimeupdate = null;
        video.pause();
        icon.before(video);
    };
    return video;
}

/* An app of a Hisense TV: this site without the cursor of the browser. How: https://github.com/carteakey/alvidaa */

var HISENSE_APPS = { path: 'websdk/Appinfo.json', mode: 6 };

function setup_install() {
    const is_app = navigator.userAgent.includes('VIDAA');
    if (is_app || !('HiUtils_createRequest' in window)) { return; }
    dom('#menu')[0].prepend(el('input', { type: 'button', value: '🪤', title: 'install on this TV', onclick: ({ target }) => {
        target.value = install_on_tv(document.location.origin, app_icon()) ? 'Installed: unplug the TV for 10 seconds, then look at the end of its apps' : 'This TV refuses';
    } }));
}

// The folder of logo.svg. The home screen of these TVs shows no SVG, so it is drawn as a .png
function app_icon() {
    const canvas = el('canvas', { width: 240, height: 240 }), context = canvas.getContext('2d');
    const fill = (color, shape) => { context.fillStyle = color; context.fill(new Path2D(shape)); };
    context.scale(2.4, 2.4);
    fill('white', 'M0,0 H100 V100 H0 Z');
    context.translate(10, 15); // in the middle
    fill('#00b347', 'M6,22 C6,15 11,10 17,10 L36,10 L42,4 C44,1 47,0 51,0 L64,0 C70,0 74,5 74,11 L74,22 Z');
    fill('#009639', 'M6,22 L74,22 L74,60 C74,66 70,70 64,70 L16,70 C10,70 6,66 6,60 Z');
    Object.assign(context, { fillStyle: 'white', textAlign: 'center', font: "900 30px 'Arial Black', Arial, sans-serif" });
    context.fillText('N', 40, 57);
    return canvas.toDataURL();
}

function install_on_tv(site, icon) {
    const { ret, msg } = HiUtils_createRequest('fileRead', HISENSE_APPS);
    if (!ret) { return false; } // writing would remove the other apps
    const Id = 'nginx-explorer', url = site + '/';
    const app = {
        Id, AppName: Id, Title: Id, URL: url, StartCommand: url, IconURL: icon, Icon_96: icon, Image: icon, Thumb: icon,
        Type: 'Browser', StoreType: 'custom', InstallTime: new Date().toISOString().slice(0, 10), RunTimes: 0, PreInstall: false,
    };
    const list = JSON.parse(msg);
    list.AppInfo = [...list.AppInfo.filter((other) => other.Id != Id), app];
    return HiUtils_createRequest('fileWrite', { ...HISENSE_APPS, writedata: JSON.stringify(list) }).ret;
}

/* Remotes that move a cursor

In the browser of a Hisense TV (VIDAA), the arrows move a cursor and the page does not get their keys. Here every move
of the cursor becomes a press of that arrow, and a click becomes OK, wherever the cursor is.

At an edge of the screen the cursor is stuck, but the page still sees that an arrow is pressed, in two ways:
- The TV scrolls the page. For that, html.cursor makes it 3 screens wide and high (the content is fixed, it does not
  move). It is always put back in the middle, so that the next press can scroll it again.
- The cursor "moves" by 0. In a corner this could be one arrow or another, only the scrolling tells which one.
*/

var CURSOR_EDGE_PX = 10; // the cursor stops 8 pixels before the right and the bottom of the screen
var CURSOR_RELEASED_MS = 150; // no move for that long: the key was released
var CURSOR_REPEAT_MS = 250; // a held key is a press each time

function setup_cursor_remote() {
    const html = document.documentElement;
    const press_arrow = arrow_presser();
    const scroll_to_middle = () => { if (html.classList.contains('cursor')) { html.scrollTo(innerWidth, innerHeight); } };
    let diagonal_moves = 0;

    const listeners = {
        mousemove(event) {
            if (event.movementX && event.movementY) { // arrows cannot do that, a remote one points with can (LG)
                diagonal_moves++;
                if (diagonal_moves == 3) {
                    for_each_listener('removeEventListener');
                    setup_mouse();
                }
                return;
            }
            if (!html.classList.contains('cursor')) {
                html.classList.add('cursor');
                scroll_to_middle();
                focus_on(document.activeElement);
            }
            press_arrow(arrow_of_move(event, innerWidth, innerHeight), event.timeStamp);
        },
        scroll(event) {
            if (event.target != document || !html.classList.contains('cursor')) { return; } // the page itself scrolls to a tile
            press_arrow(arrow_towards(html.scrollLeft - innerWidth, html.scrollTop - innerHeight), event.timeStamp);
            scroll_to_middle();
        },
        mousedown(event) {
            event.preventDefault(); // would focus what is under the cursor
        },
        click(event) {
            if (event.detail == 0) { return; } // not from the cursor: press() did it, or a form was sent with a key
            event.preventDefault();
            event.stopPropagation();
            press('Enter');
        },
    };
    const for_each_listener = (action) => {
        for (const type in listeners) { document[action](type, listeners[type], true); }
    };
    for_each_listener('addEventListener');
    window.addEventListener('resize', scroll_to_middle);
}

// The cursor moves many times during one press of an arrow
function arrow_presser() {
    let moved_at = -Infinity, pressed_at = -Infinity;
    return (arrow, now) => {
        if (!arrow) { return; }
        const is_held = now - moved_at < CURSOR_RELEASED_MS;
        moved_at = now;
        if (is_held && now - pressed_at < CURSOR_REPEAT_MS) { return; }
        pressed_at = now;
        press(arrow, is_held);
    };
}

function arrow_of_move({ movementX, movementY, clientX, clientY }, width, height) {
    if (movementX || movementY) { return arrow_towards(movementX, movementY); }
    const edge = (at, length) => at <= 0 ? -1 : at >= length - CURSOR_EDGE_PX ? 1 : 0;
    const x = edge(clientX, width), y = edge(clientY, height);
    const is_corner = x && y;
    return is_corner ? undefined : arrow_towards(x, y);
}

function arrow_towards(x, y) {
    if (Math.abs(x) >= 1) { return x > 0 ? 'ArrowRight' : 'ArrowLeft'; } // less than 1: a rounding of the browser
    if (Math.abs(y) >= 1) { return y > 0 ? 'ArrowDown' : 'ArrowUp'; }
}

// Same as the key of a normal remote
function press(key, repeat = false) {
    const target = document.activeElement;
    const is_default = target.dispatchEvent(new KeyboardEvent('keydown', { key, repeat, bubbles: true, cancelable: true }));
    if (is_default && key == 'Enter') { target.click(); } // the browser only does it for a real key
}

// With a mouse, the tile under the cursor gets the focus
function setup_mouse() {
    document.documentElement.classList.remove('cursor');
    document.documentElement.classList.add('mouse');
    document.addEventListener('mousemove', ({ target, movementX, movementY }) => {
        const tile = target.closest('#ftbody a');
        const has_moved = movementX || movementY; // or the page scrolled under it
        if (tile && has_moved) { tile.focus({ preventScroll: true }); }
    });
}
