/* The pages on a TV: tiles and a player, used with the arrows, OK and Back of a remote. Loaded after main.js and video.js */

var TV_KEY = 'ngxp tv'; // localStorage: 'yes' or 'no', once chosen with the 📺 button
var TV_LAST_TILE_KEY = 'ngxp tv last tile '; // sessionStorage, one for each directory
var TV_SOUNDS = ['mp3', 'wav', 'ogg', 'aac', 'flac'];
var TV_IMAGES = ['gif', 'png', 'jpeg', 'jpg', 'bmp', 'webp'];
var TV_SPEEDS = [1, 1.25, 1.5, 2];
var TV_BAR_VISIBLE_MS = 3000;
var TV_HOLD_MS = 1000;
var TV_SEEK_AFTER_MS = 400;
var TV_RUNS_DRY_MS = 60000; // two stops within that: the network is too slow for the film
var TV_RESERVE_CHECK_MS = 5000; // a TV loads in bursts

function is_tv({ userAgent, maxTouchPoints }, has_mouse) {
    if (userAgent.includes('TV')) { return true; }
    // Firefox on an Android TV says it is a phone, and a Hisense TV says it is a computer
    return !maxTouchPoints && (userAgent.includes('Android') || !has_mouse);
}

function toggle_tv() {
    localStorage.setItem(TV_KEY, document.documentElement.classList.contains('tv') ? 'no' : 'yes');
    reload_page();
}

function setup_tv() {
    const is_real_tv = is_tv(navigator, matchMedia('(any-hover: hover)').matches);
    // having no mouse is only a hint: the 📺 button stays, to leave these pages on a computer
    dom('#menu input[title="TV mode"]')[0].classList.toggle('hide', is_tv(navigator, true));
    const is_wanted = localStorage.getItem(TV_KEY) || (is_real_tv ? 'yes' : 'no');
    if (is_wanted == 'no') { return; }

    const { pathname } = document.location;
    document.documentElement.classList.add('tv');
    document.documentElement.classList.toggle('hisense', 'Hisense' in window);
    document.body.prepend(el('nav', {}, path_links(pathname)));
    dom('#ftbody').forEach((list) => list.classList.toggle('posters', dom('.preview').length > 0));
    hide_subtitle_files([...dom('#ftbody tr')]);
    for (const tile of tiles()) { tile.removeAttribute('download'); } // OK on a text file shows it

    document.addEventListener('keydown', on_remote_key);
    document.addEventListener('click', on_tile_click);
    if (is_real_tv) { setup_cursor_remote(); } else { setup_mouse(); }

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

// 'film.fr.srt' is of no use in the listing: the player finds it by itself
function hide_subtitle_files(rows) {
    const files = rows.map((tr) => tr.cells[0].dataset.sort);
    const films = files.filter((file) => FILM_EXTENSIONS.includes(file_ext(file)));
    const subtitles = films.flatMap((film) => srt_files_of(film, files).map(({ file }) => file));
    rows.forEach((tr, i) => tr.classList.toggle('hide', subtitles.includes(files[i])));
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
    ok: ['Enter'],
    play_or_pause: ['MediaPlayPause', ' '],
    play: ['MediaPlay'],
    pause: ['MediaPause'],
    stop: ['MediaStop'],
    rewind: ['ArrowLeft'],
    forward: ['ArrowRight'],
    rewind_fast: ['MediaRewind'],
    forward_fast: ['MediaFastForward'],
    restart: ['ColorF0Red', '0'],
    subtitles: ['ArrowUp', 'ColorF1Green', 'Subtitle'],
    speed: ['ArrowDown'],
    previous_film: ['ColorF2Yellow', 'MediaTrackPrevious', 'ChannelDown', 'PageDown'],
    next_film: ['ColorF3Blue', 'MediaTrackNext', 'ChannelUp', 'PageUp'],
};
var LISTING_KEYS = keys_for({ move: move_focus, back: leave_directory });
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
    if (event.altKey || event.ctrlKey || event.metaKey) { return; } // a shortcut of the browser
    const is_text = ['text', 'password'].includes(target.type);
    if (is_text && ['ArrowLeft', 'ArrowRight', 'Backspace'].includes(key)) { return; } // for the text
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
    const { link } = tile.dataset, ext = file_ext(link);
    sessionStorage.setItem(TV_LAST_TILE_KEY + document.location.pathname, link);
    if (TV_IMAGES.includes(ext)) {
        event.preventDefault();
        open_image_on_tv(tile);
    } else if (is_playable(tile)) {
        event.preventDefault();
        open_film_on_tv(tile);
    }
}

function is_playable({ dataset }) {
    return [...FILM_EXTENSIONS, ...TV_SOUNDS].includes(file_ext(dataset.link));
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
    screen.classList.add('screen');
    screen.tabIndex = -1; // can have the focus, to get the keys
    document.body.append(screen);
    screen.focus();
    // in full screen the browser keeps the Back key for itself: it leaves full screen, and that is all the page sees
    screen.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) { close(); } });
    if (screen.requestFullscreen) { screen.requestFullscreen().catch(log_failure('full screen')); }
    return close;
}

function open_image_on_tv(tile) {
    const images = tiles().filter(({ dataset }) => TV_IMAGES.includes(file_ext(dataset.link)));
    const img = el('img');
    let current = images.indexOf(tile);
    const show = (index) => {
        if (!images[index]) { return; } // before the first one or after the last one
        current = index;
        img.src = encodeURIComponent(images[index].dataset.link);
    };
    show(current);
    open_screen(el('div', {}, [img]), keys_for({
        previous_image: () => show(current - 1),
        next_image: () => show(current + 1),
    }), () => images[current]);
}

/* The player */

function open_film_on_tv(tile) {
    const { link } = tile.dataset;
    const player = film_player(link), video = player.querySelector('video');
    const bar = film_bar(link);
    const draw = () => draw_film_bar(bar, video, seeker.time(), reserve.is_filling());
    const seeker = seeker_of(video, draw);

    const play = () => video.play().catch(log_failure(link));
    const reserve = reserve_of(video, play);
    const play_or_pause = () => { if (video.paused) { play(); } else { video.pause(); } };
    const next_subtitles = () => film.next();
    const next_speed = () => { const speeds = tv_speeds(); video.playbackRate = speeds[(speeds.indexOf(video.playbackRate) + 1) % speeds.length]; };
    const to_vlc = () => { if (has_vlc()) { video.pause(); play_in_vlc(link); } };
    const restart = () => { video.currentTime = 0; play(); };
    const once = (action) => ({ repeat }) => { if (!repeat) { action(); } }; // not again while the key is held

    player.append(el('div', {}, Object.values(bar), { 'class': 'tv_bar' }));
    player.classList.remove('hide');
    hide_bar_when_idle(player);
    video.controls = false;
    for (const event of ['timeupdate', 'play', 'pause', 'waiting', 'canplay', 'loadedmetadata', 'ratechange']) { video.addEventListener(event, draw); }
    player.addEventListener('error', () => { bar.title.innerText = '⚠️ This browser cannot play {0}'.format(link); draw(); }, true);

    // on a computer, the mouse
    video.addEventListener('click', play_or_pause);
    bar.speed.addEventListener('click', next_speed);
    bar.subtitles.addEventListener('click', next_subtitles);
    bar.progress.addEventListener('click', ({ offsetX }) => { video.currentTime = offsetX / bar.progress.offsetWidth * video.duration; });

    let tile_after = tile;
    const open_other = (step) => once(() => {
        const films = tiles().filter(is_playable), other = films[films.indexOf(tile) + step];
        if (!other) { return; } // this is the first one or the last one
        close();
        other.click();
    });
    const close = open_screen(player, keys_for({
        ok: press_or_hold(play_or_pause, to_vlc),
        play_or_pause: once(play_or_pause),
        play,
        pause: () => video.pause(),
        stop: () => close(),
        rewind: seeker.move(-10),
        forward: seeker.move(10),
        rewind_fast: seeker.move(-60),
        forward_fast: seeker.move(60),
        restart: once(restart),
        subtitles: once(next_subtitles),
        speed: once(next_speed),
        previous_film: open_other(-1),
        next_film: open_other(1),
    }), () => {
        video.pause();
        player.querySelector('source').remove();
        video.load(); // without a source: stops the download and frees the decoder, a TV may have only one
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
    play();
    draw();
}

// Android TVs may have it, and computers. The other TVs do not
function has_vlc() {
    return navigator.userAgent.includes('Android') || document.documentElement.classList.contains('mouse');
}

// shortcut: a Hisense TV plays files at 2x whatever is asked above 1x; it has all speeds with MediaSource, for films rewritten as fragmented mp4
function tv_speeds() {
    return document.documentElement.classList.contains('hisense') ? [1, 2] : TV_SPEEDS;
}

function film_bar(link) {
    const colors = { red: 'start', limegreen: '💬', gold: '⏮', dodgerblue: '⏭' };
    const has_colors = 'VK_RED' in window; // a TV with these buttons on its remote
    return {
        title: el('span', { innerText: link }),
        speed: el('input', { type: 'button', title: 'speed' }),
        subtitles: el('input', { type: 'button', title: 'subtitles' }),
        time: el('span'),
        progress: el('progress'),
        keys: el('span', { innerText: '◀ ▶ 10 s   ▲ 💬   ▼ ⏩   OK ⏯' + (has_vlc() ? '   hold OK: VLC' : '') + (has_colors ? '' : '   0: start') },
            Object.keys(has_colors ? colors : {}).map((color) => el('b', { innerText: colors[color], style: 'border-color: ' + color }))),
    };
}

function draw_film_bar({ time, progress, speed }, video, at, is_filling) {
    const duration = Number.isFinite(video.duration) ? video.duration : 0; // not known at first
    const is_waiting = is_filling || !video.paused && video.readyState < 3; // HAVE_FUTURE_DATA
    const state = is_waiting ? '⏳' : video.paused ? '⏸' : '▶';
    time.innerText = '{0} {1} / {2}'.format(state, format_time(at), format_time(duration));
    progress.max = duration || 1;
    progress.value = at;
    speed.value = '⏩ {0}x'.format(video.playbackRate);
    const is_music = !video.videoWidth;
    video.parentNode.classList.toggle('awake', video.paused || is_music || video.error); // the bar stays
}

function hide_bar_when_idle(player) {
    let timer;
    const wake = () => {
        player.classList.remove('idle');
        clearTimeout(timer);
        timer = setTimeout(() => player.classList.add('idle'), TV_BAR_VISIBLE_MS);
    };
    for (const event of ['mousemove', 'click', 'keydown', 'touchstart']) { player.addEventListener(event, wake); }
    wake();
}

// For a key: press() at once, then hold() if it is still down after a while
function press_or_hold(press, hold) {
    let pressed_at; // undefined: hold() is done, or the key was already down when the film opened
    return ({ repeat, timeStamp }) => {
        if (!repeat) {
            pressed_at = timeStamp;
            press();
        } else if (timeStamp - pressed_at > TV_HOLD_MS) {
            pressed_at = undefined;
            hold();
        }
    };
}

// When the network is too slow for a film, the browser stops, goes on as soon as it can and stops again, every few seconds.
// Here it waits until the browser cannot load more: 12 seconds of a 4K film on a Hisense TV, then it lasts longer.
function reserve_of(video, play) {
    let ran_dry_at = -Infinity, from = 0, timer;
    const loaded_until = () => {
        const { buffered, currentTime } = video;
        for (let i = 0; i < buffered.length; i++) {
            if (currentTime <= buffered.end(i)) { return buffered.end(i); }
        }
        return 0;
    };
    const stop = () => {
        clearInterval(timer);
        timer = undefined;
    };
    const fill = () => {
        let last = -1;
        timer = setInterval(() => {
            const now = loaded_until();
            if (now > last) { last = now; return; }
            stop();
            play();
        }, TV_RESERVE_CHECK_MS);
        video.pause();
    };
    video.addEventListener('seeked', () => { from = video.currentTime; });
    video.addEventListener('waiting', ({ timeStamp }) => {
        if (video.seeking || video.currentTime - from < 2) { return; } // only starts
        const is_again = timeStamp - ran_dry_at < TV_RUNS_DRY_MS;
        ran_dry_at = timeStamp;
        if (is_again) { fill(); }
    });
    video.addEventListener('play', stop); // OK was pressed
    video.addEventListener('emptied', stop); // the film is closed
    return { is_filling: () => timer !== undefined };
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
            if (event.target != document) { return; }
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
