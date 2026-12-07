// jshaw.dev paper: sends the Markdown notes in chosen folders of this vault to
// the jsh4w.dev backend (POST /api/obsidian/notes), so the morning paper's
// course section can follow what you are learning. Uses Obsidian's Vault API:
// on start-up it sends whatever changed since the last send, then each note a
// few seconds after you edit, rename or delete it. Nothing else leaves the vault.
//
// Plain JavaScript, no build step: copy this folder to
// <vault>/.obsidian/plugins/jshaw-paper/ and turn it on under Community plugins.

const { Plugin, PluginSettingTab, Setting, Notice, TFile, requestUrl, normalizePath } = require("obsidian");

const DEFAULTS = {
  url: "",            // e.g. https://jshaw-dev-backend.<account>.workers.dev
  token: "",          // the OBSIDIAN_PUSH_TOKEN secret set on the Worker
  folders: "Learning",
  lastSent: 0         // newest mtime already sent, in ms
};

const DEBOUNCE_MS = 10000;
const BATCH = 50;

module.exports = class PaperPlugin extends Plugin {
  async onload() {
    this.settings = Object.assign({}, DEFAULTS, await this.loadData());
    this.pending = new Map();   // path -> TFile to send
    this.deleted = new Set();   // paths to remove
    this.timer = null;

    this.addSettingTab(new PaperSettings(this.app, this));
    this.addCommand({ id: "send-changed", name: "Send changed learning notes now", callback: () => this.sendChanged(true) });
    this.addCommand({ id: "send-all", name: "Resend all learning notes (replaces what the paper has)", callback: () => this.sendAll() });

    const watch = (file, oldPath) => {
      if (oldPath && this.inFolders(oldPath)) this.deleted.add(oldPath);
      if (file instanceof TFile && file.extension === "md" && this.inFolders(file.path)) {
        this.deleted.delete(file.path);
        this.pending.set(file.path, file);
      }
      this.schedule();
    };
    this.registerEvent(this.app.vault.on("modify", (file) => watch(file)));
    this.registerEvent(this.app.vault.on("create", (file) => watch(file)));
    this.registerEvent(this.app.vault.on("rename", (file, oldPath) => watch(file, oldPath)));
    this.registerEvent(this.app.vault.on("delete", (file) => {
      if (this.inFolders(file.path)) {
        this.pending.delete(file.path);
        this.deleted.add(file.path);
        this.schedule();
      }
    }));

    // Catch up on anything edited while Obsidian was closed or on another device.
    this.app.workspace.onLayoutReady(() => this.sendChanged(false));
  }

  onunload() {
    if (this.timer) window.clearTimeout(this.timer);
  }

  folders() {
    return this.settings.folders.split(",").map((f) => normalizePath(f.trim())).filter((f) => f && f !== "/");
  }

  inFolders(path) {
    return this.folders().some((folder) => path === folder || path.startsWith(folder + "/"));
  }

  notesInFolders() {
    return this.app.vault.getMarkdownFiles().filter((file) => this.inFolders(file.path));
  }

  schedule() {
    if (this.timer) window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.flush(), DEBOUNCE_MS);
  }

  async flush() {
    this.timer = null;
    const files = [...this.pending.values()];
    const deleted = [...this.deleted];
    this.pending.clear();
    this.deleted.clear();
    if (files.length || deleted.length) await this.send(files, deleted, false, false);
  }

  async sendChanged(loud) {
    const files = this.notesInFolders().filter((file) => file.stat.mtime > this.settings.lastSent);
    if (!files.length) {
      if (loud) new Notice("Paper: nothing new to send.");
      return;
    }
    await this.send(files, [], false, loud);
  }

  async sendAll() {
    await this.send(this.notesInFolders(), [], true, true);
  }

  // Sends notes in batches. With replace, the first batch lists every path to
  // keep and the server drops the rest; later batches add the remaining notes.
  async send(files, deleted, replace, loud) {
    const { url, token } = this.settings;
    if (!url || !token) {
      if (loud) new Notice("Paper: set the backend address and token in the plugin's settings first.");
      return;
    }
    try {
      let stored = 0;
      const batches = Math.max(1, Math.ceil(files.length / BATCH));
      for (let i = 0; i < batches; i++) {
        const chunk = files.slice(i * BATCH, (i + 1) * BATCH);
        const notes = await Promise.all(chunk.map(async (file) => ({
          path: file.path, content: await this.app.vault.cachedRead(file), mtime: file.stat.mtime
        })));
        const response = await requestUrl({
          url: url.replace(/\/+$/, "") + "/api/obsidian/notes",
          method: "POST",
          contentType: "application/json",
          headers: { Authorization: `Bearer ${token}` },
          body: JSON.stringify(replace && i === 0
            ? { notes, deleted, replace: true, keep: files.map((f) => f.path) }
            : { notes, deleted: i === 0 ? deleted : [] }),
          throw: false
        });
        if (response.status !== 200) throw new Error(response.json?.error || `HTTP ${response.status}`);
        stored = response.json.stored;
      }
      const newest = Math.max(this.settings.lastSent, ...files.map((f) => f.stat.mtime));
      if (newest !== this.settings.lastSent) {
        this.settings.lastSent = newest;
        await this.saveData(this.settings);
      }
      if (loud) new Notice(`Paper: sent ${files.length} note${files.length === 1 ? "" : "s"}; it now has ${stored}.`);
    } catch (error) {
      new Notice(`Paper: could not send notes (${error.message}).`);
    }
  }
};

class PaperSettings extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    const { containerEl } = this;
    containerEl.empty();
    const save = async () => this.plugin.saveData(this.plugin.settings);

    new Setting(containerEl).setName("Backend address")
      .setDesc("Your jsh4w.dev backend, e.g. https://jshaw-dev-backend.<account>.workers.dev")
      .addText((text) => text.setValue(this.plugin.settings.url).onChange(async (value) => {
        this.plugin.settings.url = value.trim();
        await save();
      }));
    new Setting(containerEl).setName("Token")
      .setDesc("The same value as the Worker's OBSIDIAN_PUSH_TOKEN secret.")
      .addText((text) => {
        text.inputEl.type = "password";
        text.setValue(this.plugin.settings.token).onChange(async (value) => {
          this.plugin.settings.token = value.trim();
          await save();
        });
      });
    new Setting(containerEl).setName("Folders")
      .setDesc("Comma-separated folders whose notes the paper may read. Nothing outside them is sent.")
      .addText((text) => text.setValue(this.plugin.settings.folders).onChange(async (value) => {
        this.plugin.settings.folders = value;
        this.plugin.settings.lastSent = 0; // send the new folders' notes next time
        await save();
      }));
    new Setting(containerEl).setName("Send now")
      .setDesc("Resends every note in the folders and removes ones that are no longer there.")
      .addButton((button) => button.setButtonText("Resend all").onClick(() => this.plugin.sendAll()));
  }
}
