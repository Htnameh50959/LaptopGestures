import re, pathlib, sys
repo, out = map(pathlib.Path, sys.argv[1:]); out.mkdir(parents=True, exist_ok=True)
s = (repo / "prefs.js").read_text()
s = re.sub(r"import \{ExtensionPreferences\}.*\n", "class ExtensionPreferences { dir = Gio.File.new_for_path('" + str(repo.resolve()) + "'); getSettings() { return new Gio.Settings({schema_id: 'org.gnome.shell.extensions.laptop-gestures'}); } }\n", s)
s += """
const [page, dark, height] = ARGV; Adw.init();
Adw.StyleManager.get_default().color_scheme = dark === 'dark' ? Adw.ColorScheme.FORCE_DARK : Adw.ColorScheme.FORCE_LIGHT;
const loop = new GLib.MainLoop(null, false); const w = new Adw.PreferencesWindow({title: 'Laptop Gestures'});
new LaptopGesturesPreferences().fillPreferencesWindow(w); w.set_default_size(760, +height);
const find = (x, t, a = []) => { if (x instanceof t) a.push(x); for (let c = x.get_first_child(); c; c = c.get_next_sibling()) find(c, t, a); return a; };
w.present(); GLib.timeout_add(0, 700, () => { w.set_visible_page(find(w, Adw.PreferencesPage)[+page]); return false; }); loop.run();
"""
(out / "prefs.js").write_text(s); (out / "catalog.js").write_text((repo / "catalog.js").read_text())
