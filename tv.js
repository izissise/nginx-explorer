/* The pages on a TV: tiles and a player for the arrows, OK and Back of a remote. Loaded after main.js and video.js */

var TV_KEY = 'ngxp tv'; // in localStorage: the TV pages, on something else than a TV
var TV_PLACE_KEY = 'ngxp tv place ';
var TV_SOUNDS = ['mp3', 'wav', 'ogg', 'aac', 'flac'];
var TV_IMAGES = ['gif', 'png', 'jpeg', 'jpg', 'bmp', 'webp'];
var TV_SPEEDS = [1, 1.25, 1.5, 2];
var CURSOR_HELD_MS = 150; // a key held down moves the cursor again before that
var CURSOR_STEP_MS = 250;
var CURSOR_EDGE_PX = 10; // a Hisense TV stops it 8 before the right and the bottom
var SEEK_AFTER_MS = 400; // the film moves once the key is released: each move asks the server

// Some say they are a phone or a computer, but there is nothing to touch and no mouse
function is_tv({ userAgent, maxTouchPoints }, has_mouse) {
    return userAgent.includes('TV') || (!maxTouchPoints && (userAgent.includes('Android') || !has_mouse));
}

function toggle_tv() {
    localStorage.setItem(TV_KEY, document.documentElement.classList.contains('tv') ? 'no' : 'yes');
    reload_page();
}

function setup_tv() {
    const is_real_tv = is_tv(navigator, matchMedia('(any-hover: hover)').matches);
    dom('#menu input[title="TV mode"]')[0].classList.toggle('hide', is_tv(navigator, true)); // could be a computer without a mouse
    if ((localStorage.getItem(TV_KEY) ?? (is_real_tv ? 'yes' : 'no')) == 'no') { return; }
    document.documentElement.classList.add('tv');
    document.documentElement.classList.toggle('hisense', 'Hisense' in window);
    document.body.prepend(el('nav', {}, path_links(document.location.pathname)));
    dom('#ftbody')[0]?.classList.toggle('posters', dom('.preview').length > 0);
    hide_subtitle_files([...dom('#ftbody tr')]);
    for (const tile of tiles()) { tile.removeAttribute('download'); } // texts are shown, instead of a question
    document.addEventListener('keydown', on_remote_key);
    document.addEventListener('click', on_tile_click);
    if (is_real_tv) { setup_cursor_remote(); } else { setup_mouse(); }
    const place = sessionStorage.getItem(TV_PLACE_KEY + document.location.pathname);
    focus_on(tiles().find((tile) => tile.dataset.link == place) ?? tiles()[0] ?? reachable()[0]);
}

// '/films/2024/': 🗃️ and films are links, 2024 is where we are
function path_links(pathname) {
    const names = pathname.split('/').slice(1, -1);
    return ['', ...names].map((name, i) => el(i && i == names.length ? 'span' : 'a', {
        innerText: decodeURIComponent(name) || '🗃️',
        href: ['', ...names.slice(0, i), ''].join('/'),
    }));
}

// the player finds the ones of its film
function hide_subtitle_files(rows) {
    const files = rows.map((tr) => tr.cells[0].dataset.sort);
    const subtitles = new Set(files.filter((file) => FILM_EXTENSIONS.includes(file_ext(file)))
        .flatMap((film) => srt_files_of(film, files).map(({ file }) => file)));
    rows.forEach((tr, i) => tr.classList.toggle('hide', subtitles.has(files[i])));
}

/* The remote */

var LIST_KEYS = { ArrowUp: move_focus, ArrowDown: move_focus, ArrowLeft: move_focus, ArrowRight: move_focus }; // OK clicks by itself
var remote_keys = LIST_KEYS; // key -> what it does now

function on_remote_key(event) {
    const { key, target, repeat, altKey, ctrlKey, metaKey } = event;
    const is_text = ['text', 'password'].includes(target.type);
    if (altKey || ctrlKey || metaKey || (is_text && ['ArrowLeft', 'ArrowRight'].includes(key))) { return; }
    if (is_text && key == 'Enter' && [...target.form.elements].some(({ value }) => !value)) { // would send the form
        event.preventDefault();
        target.blur();
        target.focus(); // opens the keyboard, during a key press only
        return;
    }
    if (repeat && key == 'Enter') { event.preventDefault(); return; } // held a bit long: not a second OK
    if (!remote_keys[key]) { return; }
    event.preventDefault();
    remote_keys[key](event);
}

// Some remotes move a cursor, and the page never sees their keys: each of its moves is taken as an arrow, and a click as OK.
// At the edges the cursor stays there but the TV scrolls the page: html.cursor has room for that, and is put back in the middle.
function setup_cursor_remote() {
    const page = document.documentElement;
    let moved_at = -Infinity, pressed_at = -Infinity, sideways = 0;
    const on_arrow = (key, { timeStamp }) => {
        if (!key) { return; }
        const repeat = timeStamp - moved_at < CURSOR_HELD_MS;
        moved_at = timeStamp;
        if (repeat && timeStamp - pressed_at < CURSOR_STEP_MS) { return; }
        pressed_at = timeStamp;
        press(key, repeat);
    };
    const to_middle = () => page.scrollTo(innerWidth, innerHeight);
    const listeners = {
        mousemove: (event) => {
            if (event.movementX && event.movementY) { // no arrow does that: one points with this remote
                if (++sideways < 3) { return; }
                for (const type in listeners) { document.removeEventListener(type, listeners[type], true); }
                setup_mouse();
                return;
            }
            if (!page.classList.contains('cursor')) {
                page.classList.add('cursor');
                to_middle();
                focus_on(document.activeElement);
            }
            on_arrow(arrow_of_cursor(event, innerWidth, innerHeight), event);
        },
        scroll: (event) => {
            if (event.target != document) { return; }
            on_arrow(arrow_of(page.scrollLeft - innerWidth, page.scrollTop - innerHeight), event);
            to_middle();
        },
        mousedown: (event) => event.preventDefault(), // would select what is under the cursor
        click: (event) => {
            if (!event.detail) { return; } // from press(), or a form sent with a key
            event.preventDefault();
            event.stopPropagation();
            press('Enter');
        },
    };
    for (const type in listeners) { document.addEventListener(type, listeners[type], true); }
}

function arrow_of(x, y) {
    if (Math.abs(x) >= 1) { return x > 0 ? 'ArrowRight' : 'ArrowLeft'; }
    if (Math.abs(y) >= 1) { return y > 0 ? 'ArrowDown' : 'ArrowUp'; }
}

// A move of 0 is one against an edge. Nothing in a corner, where it can be one or the other
function arrow_of_cursor({ movementX, movementY, clientX, clientY }, width, height) {
    if (movementX || movementY) { return arrow_of(movementX, movementY); }
    const edge = (at, length) => at <= 0 ? -1 : at >= length - CURSOR_EDGE_PX ? 1 : 0;
    const x = edge(clientX, width), y = edge(clientY, height);
    return x && y ? undefined : arrow_of(x, y);
}

// The cursor is shown, what it is on is selected
function setup_mouse() {
    document.documentElement.classList.remove('cursor');
    document.documentElement.classList.add('mouse');
    document.addEventListener('mousemove', ({ target, movementX, movementY }) => {
        if (movementX || movementY) { target.closest('#ftbody a')?.focus({ preventScroll: true }); } // not when the page scrolls under it
    });
}

function press(key, repeat = false) {
    const target = document.activeElement;
    const is_unused = target.dispatchEvent(new KeyboardEvent('keydown', { key, repeat, bubbles: true, cancelable: true }));
    if (is_unused && key == 'Enter') { target.click(); }
}

function tiles() {
    return [...dom('#ftbody tr:not(.hide) a')];
}

function reachable() {
    return [...dom('a[href], input:not(:disabled)')].filter((e) => e.getClientRects().length);
}

function focus_on(element) {
    element?.focus({ preventScroll: true });
    element?.scrollIntoView({ block: 'center' });
}

function move_focus({ key }) {
    const all = reachable(), at = all.indexOf(document.activeElement);
    const boxes = all.map((e) => e.getBoundingClientRect());
    focus_on(at < 0 ? tiles()[0] ?? all[0] : all[box_towards(key, boxes[at], boxes)]);
}

// Index of the closest box: in the same row for left and right, in the closest row for up and down
function box_towards(key, from, boxes) {
    const is_sideways = ['ArrowLeft', 'ArrowRight'].includes(key);
    const ahead = {
        ArrowUp: (box) => from.top - box.bottom, ArrowDown: (box) => box.top - from.bottom,
        ArrowLeft: (box) => from.left - box.right, ArrowRight: (box) => box.left - from.right,
    }[key];
    const found = boxes.map((box, index) => ({ index, box, ahead: Math.round(ahead(box)), aside: Math.abs(box.left - from.left) }))
        .filter(({ box, ahead }) => ahead >= 0 && (!is_sideways || (box.top < from.bottom && box.bottom > from.top)));
    return found.sort((a, b) => a.ahead - b.ahead || a.aside - b.aside)[0]?.index;
}

/* What OK opens */

function on_tile_click(event) {
    const tile = event.target.closest('#ftbody a');
    if (!tile) { return; }
    const { link } = tile.dataset, ext = file_ext(link);
    sessionStorage.setItem(TV_PLACE_KEY + document.location.pathname, link); // to be there again after Back
    const open = [...FILM_EXTENSIONS, ...TV_SOUNDS].includes(ext) ? open_film_on_tv : TV_IMAGES.includes(ext) ? open_image_on_tv : null;
    if (!open) { return; } // a directory, or a download
    event.preventDefault();
    open(tile);
}

// Shows `screen` over the page until Back, `keys` are for the remote meanwhile. on_close gives the tile to go back to
function open_screen(screen, keys, on_close) {
    const close = () => {
        if (!screen.isConnected) { return; }
        remote_keys = LIST_KEYS;
        screen.remove(); // also leaves full screen
        focus_on(on_close());
    };
    remote_keys = { ...keys, Escape: close, GoBack: close, BrowserBack: close };
    screen.classList.add('screen');
    screen.tabIndex = -1;
    document.body.append(screen);
    screen.focus();
    // Back leaves full screen, and the page does not see the key
    screen.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) { close(); } });
    screen.requestFullscreen?.().catch(log_failure('full screen'));
    return close;
}

function open_image_on_tv(tile) {
    const images = tiles().filter(({ dataset }) => TV_IMAGES.includes(file_ext(dataset.link)));
    const img = el('img');
    let at = images.indexOf(tile);
    const show = (step) => () => {
        at = Math.min(Math.max(at + step, 0), images.length - 1);
        img.src = encodeURIComponent(images[at].dataset.link);
    };
    show(0)();
    open_screen(el('div', {}, [img]), { ArrowLeft: show(-1), ArrowRight: show(1) }, () => images[at]);
}

function open_film_on_tv(tile) {
    const { link } = tile.dataset;
    const player = film_player(link);
    const [video, source, subtitles] = ['video', 'source', 'input[title="subtitles"]'].map((select) => player.querySelector(select));
    const title = el('span', { innerText: link }), time = el('span'), progress = el('progress');
    const speed = el('input', { type: 'button', title: 'speed' });
    const hints = el('span', { innerText: '◀ ▶ 10 s   ▲ 💬   ▼ ⏩   OK ⏯' });
    const draw = () => {
        const length = Number.isFinite(video.duration) ? video.duration : 0, at = seeker.time();
        Object.assign(progress, { max: length || 1, value: at });
        time.innerText = '{0} {1} / {2}'.format(video.paused ? '⏸' : video.readyState < 3 ? '⏳' : '▶', format_time(at), format_time(length));
        speed.value = '⏩ {0}x'.format(video.playbackRate);
        player.classList.toggle('awake', video.paused || !video.videoWidth || video.error); // music has nothing else to show
    };
    const seeker = seeker_of(video, draw);
    const pause = () => video.paused ? video.play().catch(log_failure(link)) : video.pause();
    const next_subtitles = ({ repeat }) => repeat || subtitles.click();
    const next_speed = ({ repeat }) => { if (!repeat) { video.playbackRate = TV_SPEEDS[(TV_SPEEDS.indexOf(video.playbackRate) + 1) % TV_SPEEDS.length]; } };

    player.classList.remove('hide');
    player.append(el('div', {}, [title, speed, subtitles, time, progress, hints], { 'class': 'tv_bar' }));
    video.controls = false;
    video.addEventListener('click', pause);
    speed.addEventListener('click', next_speed);
    progress.addEventListener('click', ({ offsetX }) => { video.currentTime = offsetX / progress.offsetWidth * video.duration; });
    for (const event of ['timeupdate', 'play', 'pause', 'waiting', 'canplay', 'loadedmetadata', 'ratechange']) { video.addEventListener(event, draw); }
    player.addEventListener('error', () => { title.innerText = '⚠️ This browser cannot play {0}'.format(link); draw(); }, true);

    let next = tile;
    const close = open_screen(player, {
        Enter: pause, ' ': pause, MediaPlayPause: pause, MediaPlay: () => video.play(), MediaPause: () => video.pause(),
        ArrowLeft: seeker.move(-10), ArrowRight: seeker.move(10), MediaRewind: seeker.move(-60), MediaFastForward: seeker.move(60),
        ArrowUp: next_subtitles, ArrowDown: next_speed,
    }, () => {
        video.pause();
        source.remove();
        video.load(); // stops the download and frees the decoder, a TV may have only one
        return next;
    });
    video.addEventListener('ended', () => {
        if (seeker.time() < video.currentTime) { video.addEventListener('seeked', () => video.play(), { once: true }); return; } // was going back
        const all = tiles();
        next = all[all.indexOf(tile) + 1] ?? tile;
        close();
    });
    open_film(player);
    video.play().catch(log_failure(link));
    draw();
}

// Adds up the presses, faster when the key is held, then moves the film once
function seeker_of(video, draw) {
    let target, timer;
    return {
        time: () => target ?? video.currentTime,
        move: (seconds) => ({ repeat }) => {
            target = Math.min(Math.max((target ?? video.currentTime) + seconds * (repeat ? 3 : 1), 0), video.duration || 0);
            clearTimeout(timer);
            timer = setTimeout(() => { video.currentTime = target; target = undefined; }, SEEK_AFTER_MS);
            draw();
        },
    };
}

function format_time(seconds) {
    return new Date(seconds * 1000).toISOString().slice(11, 19);
}
