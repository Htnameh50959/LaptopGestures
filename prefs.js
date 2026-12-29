import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {SettingsPages} from './settingsui.js';

export default class LaptopGesturesPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        new SettingsPages(this.getSettings(), this.dir).addTo(window);
    }
}
