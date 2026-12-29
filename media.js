// Asks media players directly: a single video in a browser has no other track to skip to,
// and a tap on the touchpad also clicks the video, which pauses or plays it.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const PREFIX = 'org.mpris.MediaPlayer2.';
const PATH = '/org/mpris/MediaPlayer2';
const PLAYER = 'org.mpris.MediaPlayer2.Player';
const JUMP = 10 * 1000000;      // microseconds

function call(name, path, iface, method, args = null) {
    return new Promise((resolve, reject) => {
        Gio.DBus.session.call(name, path, iface, method, args, null,
            Gio.DBusCallFlags.NO_AUTO_START, 500, null, (bus, result) => {
                try {
                    resolve(bus.call_finish(result).recursiveUnpack());
                } catch (error) {
                    reject(error);
                }
            });
    });
}

/** Every player that answers: {name, state}. */
async function allPlayers() {
    const [names] = await call('org.freedesktop.DBus', '/org/freedesktop/DBus',
        'org.freedesktop.DBus', 'ListNames');
    const asked = await Promise.allSettled(names.filter(n => n.startsWith(PREFIX)).map(async name => {
        const [state] = await call(name, PATH, 'org.freedesktop.DBus.Properties', 'GetAll',
            new GLib.Variant('(s)', [PLAYER]));
        return {name, state};
    }));
    return asked.filter(a => a.status === 'fulfilled').map(a => a.value);
}

const isPlaying = p => p.state.PlaybackStatus === 'Playing';

/** Asks for a 10-second jump (some sites use their own step, like 5) when what's playing can't change track. False when the media key should do it. */
export async function jumpInstead(forward) {
    let players = await allPlayers();
    const playing = players.filter(isPlaying);
    if (playing.length)
        players = playing;
    if (players.some(p => p.state[forward ? 'CanGoNext' : 'CanGoPrevious']))
        return false;
    const player = players.find(p => p.state.CanSeek);
    if (!player)
        return false;
    await call(player.name, PATH, PLAYER, 'Seek', new GLib.Variant('(x)', [forward ? JUMP : -JUMP]));
    return true;
}

/**
 * For a tap, which also clicks whatever the pointer is on. Call it at once; the function it
 * gives, called when that click has landed, puts right what the click did:
 * `toggle` ends in the opposite of how it was, otherwise it ends as it was.
 * Null when there's no single player to tell.
 */
export async function afterClick(toggle) {
    const players = await allPlayers();
    const playing = players.filter(isPlaying);
    const paused = players.filter(p => p.state.PlaybackStatus === 'Paused');
    const player = playing.length ? playing[0] : paused.length === 1 ? paused[0] : null;
    if (!player || playing.length > 1)
        return null;
    const wanted = isPlaying(player) !== toggle;
    return async () => {
        const now = (await allPlayers()).find(p => p.name === player.name);
        if (now && isPlaying(now) !== wanted)
            await call(player.name, PATH, PLAYER, wanted ? 'Play' : 'Pause');
    };
}

/** Next, Previous or PlayPause on the player that is playing, or the first one there is. For desktops where there is no media key to press. */
export async function press(method) {
    const players = await allPlayers();
    const player = players.find(isPlaying) ?? players[0];
    if (player)
        await call(player.name, PATH, PLAYER, method);
}
