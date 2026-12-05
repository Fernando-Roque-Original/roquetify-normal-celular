// JavaScript ES2022/browser — camada independente de compatibilidade com a API pública do Spicetify.
export function createSpicetifyCompatibility(adapter) {
  const events = new EventTarget();
  const storagePrefix = "roquetify:extension:";

  const Player = {
    addEventListener: (...args) => events.addEventListener(...args),
    removeEventListener: (...args) => events.removeEventListener(...args),
    next: () => adapter.next(),
    back: () => adapter.previous(),
    play: () => adapter.play(),
    pause: () => adapter.pause(),
    togglePlay: () => adapter.togglePlay(),
    seek: (milliseconds) => adapter.seek(Number(milliseconds) / 1000),
    getProgress: () => Math.round(adapter.progress() * 1000),
    getProgressPercent: () => adapter.duration() > 0 ? adapter.progress() / adapter.duration() : 0,
    getDuration: () => Math.round(adapter.duration() * 1000),
    isPlaying: () => adapter.isPlaying(),
    getVolume: () => adapter.volume(),
    setVolume: (value) => adapter.setVolume(Math.max(0, Math.min(1, Number(value)))),
    toggleHeart: () => adapter.toggleFavorite(),
    playUri: (uri) => adapter.playUri(uri)
  };
  Object.defineProperty(Player, "data", { get: () => adapter.currentTrack() });

  const LocalStorage = {
    get: (key) => localStorage.getItem(storagePrefix + key),
    set: (key, value) => localStorage.setItem(storagePrefix + key, String(value)),
    remove: (key) => localStorage.removeItem(storagePrefix + key)
  };

  const History = {
    push: (path) => adapter.navigate(path),
    replace: (path) => adapter.navigate(path, true),
    goBack: () => history.back(),
    goForward: () => history.forward()
  };
  Object.defineProperty(History, "location", {
    get: () => ({ pathname: location.hash.replace(/^#/, "") || "/home" })
  });

  const LibraryAPI = {
    contains: async (...uris) => {
      const flat = uris.flat();
      return flat.map((uri) => adapter.isFavoriteUri(uri));
    },
    add: async ({ uris = [] }) => adapter.addFavorites(uris),
    remove: async ({ uris = [] }) => adapter.removeFavorites(uris)
  };

  class TopbarButton {
    constructor(label, icon, onClick) {
      this.label = label;
      this.onClick = onClick;
      this.element = document.createElement("button");
      this.element.type = "button";
      this.element.title = label;
      this.element.textContent = typeof icon === "string" && !icon.includes("<") ? icon : label;
      this.element.addEventListener("click", () => this.onClick?.(this));
    }
    register() { document.querySelector("#extension-actions")?.append(this.element); return this; }
    deregister() { this.element.remove(); return this; }
  }

  const api = {
    Player,
    LocalStorage,
    Platform: { History, LibraryAPI, version: "roquetify-3.0.0" },
    Topbar: { Button: TopbarButton },
    SVGIcons: {
      play: '<path d="M4 2.5v11l9-5.5z"></path>',
      pause: '<path d="M3 2h4v12H3zm6 0h4v12H9z"></path>',
      heart: '<path d="M8 14S1 10 1 5.5A3.5 3.5 0 0 1 8 4a3.5 3.5 0 0 1 7 1.5C15 10 8 14 8 14z"></path>',
      queue: '<path d="M1 3h10v2H1zm0 4h10v2H1zm0 4h7v2H1zm10 0 4 2-4 2z"></path>'
    },
    addToQueue: (uri) => adapter.addToQueue(uri),
    removeFromQueue: (uri) => adapter.removeFromQueue(uri),
    showNotification: (message, isError = false) => adapter.notify(message, isError)
  };
  Object.defineProperty(api, "Queue", { get: () => adapter.queueSnapshot() });

  function emit(name, data) {
    const event = new Event(name);
    event.data = data;
    events.dispatchEvent(event);
  }

  window.Spicetify = api;
  return { api, emit };
}
