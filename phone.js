// Gestures made on the phone (PhoneLink's touchpad). It sends only which gesture it saw;
// what that does is decided here, by the same settings as the laptop's touchpad.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const PATH = '/org/gnome/Shell/Extensions/LaptopGestures';
const XML = `<node><interface name="org.gnome.Shell.Extensions.LaptopGestures">
  <method name="Active"><arg type="as" direction="out" name="ids"/></method>
  <method name="Gesture">
    <arg type="s" direction="in" name="id"/><arg type="s" direction="in" name="detail"/>
    <arg type="s" direction="out" name="action"/>
  </method>
  <method name="DragWindow">
    <arg type="s" direction="in" name="phase"/>
    <arg type="d" direction="in" name="dx"/><arg type="d" direction="in" name="dy"/>
  </method>
</interface></node>`;

export class PhoneGestures {
    constructor(gestures) {
        this._gestures = gestures;
        this._object = Gio.DBusExportedObject.wrapJSObject(XML, this);
        this._object.export(Gio.DBus.session, PATH);
    }

    destroy() {
        this._object.unexport();
        this._object = this._gestures = null;
    }

    /** The gestures that do something now. The phone keeps its usual clicks for the rest. */
    Active() {
        return this._gestures.activeIds();
    }

    /** Returns the action it ran, or '' for none. */
    GestureAsync([id, detail], invocation) {
        if (!this._gestures.activeIds().includes(id)) {
            invocation.return_value(new GLib.Variant('(s)', ['']));
            return;
        }
        invocation.return_value(new GLib.Variant('(s)', [this._gestures.actionOf(id)]));
        this._gestures.onPhone(id, detail || null);
    }

    DragWindow(phase, dx, dy) {
        this._gestures.onPhoneDrag(phase, dx, dy);
    }
}
