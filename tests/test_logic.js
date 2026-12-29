// gjs -m tests/test_logic.js
import {Engine} from '../engine.js';
import {ACTIONS, GROUPS, ROWS, actionFor} from '../catalog.js';
import {Shake, Swipe, WORKSPACE_STRIDE, cornerAt, cornerId} from '../recognise.js';
import System from 'system';

let failed = 0;
const is = (what, got, want) => {
    if (JSON.stringify(got) === JSON.stringify(want))
        return;
    failed++;
    print(`FAIL ${what}: got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`);
};
const swipe = (moves, time = 200) => {
    const s = new Swipe(40);
    s.begin(0);
    moves.forEach(m => s.update(...m));
    return s.end(time);
};

is('events', ROWS.length, 90);
is('IDs are unique', new Set(ROWS.map(r => r.id)).size, 90);
const known = new Set(ACTIONS.map(a => a[0]));
for (const r of ROWS.filter(x => x.how !== 'native')) {
    const name = r.def.replace(/^(key|app|cmd):.*/, '$1:');
    is(`${r.id} has a real action`, known.has(name) || name === 'move-window', true);
    is(`${r.id} has a real hint`, !r.hint || known.has(r.hint), true);
}
for (const g of GROUPS.filter(x => x.sides)) {
    const ids = g.sides.flatMap(([, list]) => list);
    const yours = g.rows.filter(r => r.how !== 'native').map(r => r.id);
    is(`${g.title}: no row on two sides`, new Set(ids).size, ids.length);
    is(`${g.title}: sides hold its own rows`, ids.filter(id => !yours.includes(id)), []);
    is(`${g.title}: leftovers have a heading`, ids.length === yours.length || !!g.rest, true);
}
is('default', actionFor('E01'), 'back');
is('chosen', actionFor('E01', {E01: 'off'}), 'off');
is('native', actionFor('G01'), 'off');
is('unknown', actionFor('X1'), 'off');

is('left', swipe([[-30, 2], [-30, 2]]), 'left');
is('up', swipe([[3, -50]]), 'up');
is('too short', swipe([[20, 0]]), null);
is('cancelled by going back', swipe([[80, 0], [-75, 0]]), null);
is('reversed', swipe([[50, 0], [-120, 0]]), 'left');
is('timed out', swipe([[80, 0]], 2500), null);

const s = new Swipe(40);
s.begin(0);
const steps = [30, 20, 100, 50, -4, 4, -200, -90].map(dx => {
    s.update(dx, 0);
    return s.steps(150);
});
is('steps, and back again', steps, [0, 1, 0, 1, 0, 0, -2, -1]);
for (const [far, want] of [[300, 1], [400, 1], [-400, -1], [900, 3]]) {
    const w = new Swipe(40);
    w.begin(0);
    let sum = 0;
    for (let i = 0; i < 20; i++) {
        w.update(far / 20, 0);
        sum += w.steps(WORKSPACE_STRIDE);
    }
    is(`a ${far} swipe`, sum, want);
}
const v = new Swipe(40);
v.begin(0);
v.update(50, 90);
is('vertical takes no steps', v.steps(150), 0);

const shake = new Shake();
let hits = 0;
for (let i = 0, t = 0; i < 6; i++) {
    for (let k = 0; k <= 5; k++, t += 20)
        hits += shake.move(i % 2 ? 300 - k * 60 : k * 60, t) ? 1 : 0;
}
is('shake', hits, 1);
hits = 0;
for (let i = 0; i < 300; i++)
    hits += shake.move(500 + 400 * Math.sin(i / 25), i * 20) ? 1 : 0;
is('slow back and forth is no shake', hits, 0);
hits = 0;
for (let i = 0; i < 100; i++)
    hits += shake.move(500 + (i % 2) * 10, i * 20) ? 1 : 0;
is('trembling is no shake', hits, 0);

const m = {x: 0, y: 0, width: 1920, height: 1080};
is('corner', cornerAt(m, 1919, 1079), 'bottom-right');
is('edge is no corner', cornerAt(m, 0, 500), null);
is('T03', cornerId('bottom-left'), 'T03');
is('T08', cornerId('bottom-right', {ctrl: true}), 'T08');
is('T09', cornerId('top-left', {shift: true}), 'T09');
is('T10', cornerId('top-left', {alt: true}), 'T10');

// Other desktops: from what the helper says to actions
{
    const ran = [], moved = [];
    let waiting = null;
    const engine = new Engine({
        run: action => action !== 'off' && ran.push(action), runTap: action => ran.push(`tap ${action}`),
        keysHeld: () => ({ctrl: true}), grab: () => true, moveBy: (x, y) => moved.push([x, y]), drop: () => moved.push('drop'),
    }, (_ms, fn) => {
        waiting = fn;
        return () => (waiting = null);
    });
    const after = (...events) => {
        ran.length = moved.length = 0;
        events.forEach(e => engine.on(...e));
        return ran.join();
    };
    const multi = (kind, fingers, phase, time, dx = 0, dy = 0, scale = 1) => ['multi', {kind, fingers, phase, time, dx, dy, scale}];
    const swipe = (n, dx, dy, parts = 1) => [multi('swipe', n, 'begin', 1000),
        ...Array(parts).fill(multi('swipe', n, 'update', 1100, dx / parts, dy / parts)), multi('swipe', n, 'end', 1200)];
    is('G12', after(...swipe(3, 5, -90)), 'overview');
    is('G14', after(...swipe(3, -90, 5)), 'workspace-prev');
    is('G22 once', after(...swipe(4, 90, 0)), 'workspace-next');
    is('G22 keeps going', after(...swipe(4, 700, 0, 20)), 'workspace-next,workspace-next');
    is('too short', after(...swipe(3, 10, 0)), '');
    is('G17', after(multi('pinch', 4, 'begin', 0), multi('pinch', 4, 'update', 9, 0, 0, 0.5), multi('pinch', 4, 'end', 9)), 'app-grid');
    is('five are not four', after(multi('pinch', 4, 'begin', 0), multi('pinch', 4, 'update', 9, 0, 0, 0.5), ['five'], multi('pinch', 4, 'cancel', 9)), '');
    is('A10', after(multi('hold', 3, 'begin', 0), multi('hold', 3, 'end', 800)), 'task-manager');
    is('a short hold', after(multi('hold', 3, 'begin', 0), multi('hold', 3, 'end', 300)), '');
    is('rest, then move, drags', after(multi('hold', 3, 'begin', 500), multi('hold', 3, 'cancel', 1000), ...swipe(3, -90, 5)), '');
    is('the window', moved, [[-90, 5], 'drop']);
    is('Ctrl and a corner', after(['T03', 'bottom-left']), 'lock');
    is('tap', after(['S10']), 'tap media-play');
    engine.bindings = {E13: 'lock'};
    is('double swipe', after(['E01', 'left'], ['E01', 'left']), 'lock');
    after(['E01', 'left']);
    is('a single one waits', ran, []);
    waiting();
    is('and then comes', ran, ['back']);
    engine.fingersTaken = true;
    is('left to the desktop', after(...swipe(3, 5, -90)), '');
    is('but not holds', after(multi('hold', 3, 'begin', 0), multi('hold', 3, 'end', 800)), 'task-manager');
}

print(failed ? `${failed} failed` : 'all passed');
System.exit(failed ? 1 : 0);
