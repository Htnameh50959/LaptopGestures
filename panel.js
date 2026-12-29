// The quick-access panel: favourite apps and a few buttons at the side of the screen.
import Clutter from 'gi://Clutter';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as AppFavorites from 'resource:///org/gnome/shell/ui/appFavorites.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const BUTTONS = [
    ['camera-photo-symbolic', 'Screenshot', 'key:Print'],
    ['view-app-grid-symbolic', 'All apps', 'app-grid'],
    ['document-edit-symbolic', 'Quick note', 'quick-note'],
    ['utilities-system-monitor-symbolic', 'System monitor', 'task-manager'],
    ['preferences-system-symbolic', 'Settings', 'app:org.gnome.Settings.desktop'],
    ['system-lock-screen-symbolic', 'Lock', 'lock'],
];

export class QuickPanel {
    constructor(run) {
        this._run = run;
    }

    toggle(side = 'left') {
        if (this._shade)
            this.close();
        else
            this._open(side);
    }

    _button(icon, text, clicked) {
        const box = new St.BoxLayout({style_class: 'laptop-gestures-item',
            x_expand: true, x_align: Clutter.ActorAlign.START});
        box.add_child(icon);
        box.add_child(new St.Label({text, y_align: Clutter.ActorAlign.CENTER}));
        const button = new St.Button({child: box, can_focus: true, x_expand: true,
            style_class: 'laptop-gestures-button', accessible_name: text});
        button.connect('clicked', () => {
            this.close();
            clicked();
        });
        return button;
    }

    _open(side) {
        const monitor = Main.layoutManager.currentMonitor;
        const area = Main.layoutManager.getWorkAreaForMonitor(monitor.index);
        this._shade = new St.Widget({reactive: true, x: monitor.x, y: monitor.y,
            width: monitor.width, height: monitor.height});
        const panel = new St.BoxLayout({vertical: true, reactive: true,
            style_class: 'laptop-gestures-panel'});
        const list = new St.BoxLayout({vertical: true});
        for (const app of AppFavorites.getAppFavorites().getFavorites().slice(0, 12)) {
            list.add_child(this._button(app.create_icon_texture(24), app.get_name(),
                () => app.activate()));
        }
        const scroll = new St.ScrollView({child: list, x_expand: true,
            hscrollbar_policy: St.PolicyType.NEVER});
        panel.add_child(scroll);
        panel.add_child(new St.Widget({style_class: 'laptop-gestures-line', x_expand: true}));
        for (const [icon, text, action] of BUTTONS) {
            panel.add_child(this._button(new St.Icon({icon_name: icon, icon_size: 20}), text,
                () => this._run(action)));
        }
        this._shade.add_child(panel);
        Main.layoutManager.addTopChrome(this._shade);

        const width = 260;
        panel.set_width(width);
        const height = Math.min(panel.get_preferred_height(width)[1], area.height - 24);
        panel.set_height(height);
        const x = side === 'right' ? area.x + area.width - width - 12 : area.x + 12;
        panel.set_position(x - monitor.x, area.y - monitor.y + (area.height - height) / 2);

        this._shade.connect('button-press-event', (_a, event) => {
            if (!panel.contains(global.stage.get_event_actor(event)))
                this.close();
            return Clutter.EVENT_PROPAGATE;
        });
        this._shade.connect('key-press-event', (_a, event) => {
            if (event.get_key_symbol() !== Clutter.KEY_Escape)
                return Clutter.EVENT_PROPAGATE;
            this.close();
            return Clutter.EVENT_STOP;
        });
        this._grab = Main.pushModal(this._shade, {actionMode: Shell.ActionMode.POPUP});
        panel.navigate_focus(null, St.DirectionType.TAB_FORWARD, false);

        panel.opacity = 0;
        panel.translation_x = side === 'right' ? 40 : -40;
        panel.ease({opacity: 255, translation_x: 0, duration: 180,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD});
    }

    close() {
        if (!this._shade)
            return;
        Main.popModal(this._grab);
        this._grab = null;
        Main.layoutManager.removeChrome(this._shade);
        this._shade.destroy();
        this._shade = null;
    }
}
