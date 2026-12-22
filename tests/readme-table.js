// Rewrites the tables in README.md from catalog.js:   gjs -m tests/readme-table.js
import Gio from 'gi://Gio';
import {ACTIONS, GROUPS} from '../catalog.js';

const names = new Map(ACTIONS);
const name = a => a === 'move-window' ? 'Move the window' : a === 'key:Print' ? 'Screenshot'
    : a.startsWith('app:org.gnome.Nautilus') ? 'Open Files' : names.get(a);
const tables = GROUPS.map(g => [`### ${g.title}`, '', ...g.about ? [g.about, ''] : [],
    '| ID | Event | What it does | Notes |', '|---|---|---|---|',
    ...g.rows.map(r => {
        const native = r.how === 'native';
        const does = native ? r.def : r.def === 'off' ? `**Off**${r.hint ? ` (suggested: ${name(r.hint)})` : ''}` : name(r.def);
        return `| ${r.id} | ${r.event} | ${does} | ${native ? 'Built into GNOME or the app' : r.note} |`;
    }), ''].join('\n')).join('\n');
const file = Gio.File.new_for_path('README.md');
const text = new TextDecoder().decode(file.load_contents(null)[1]);
const [a, b] = ['<!-- table -->\n', '<!-- /table -->'];
const out = text.slice(0, text.indexOf(a) + a.length) + tables + text.slice(text.indexOf(b));
file.replace_contents(new TextEncoder().encode(out), null, false, 0, null);
