const KEY = Symbol.for('hakushi.collectionDirs');
const LISTENERS = Symbol.for('hakushi.collectionDirListeners');

function registry() {
	return globalThis[KEY] ??= new Map();
}

function listeners() {
	return globalThis[LISTENERS] ??= new Map();
}

/** Share loader paths with Markdown rendering, which runs later in the same process. */
export function registerCollectionDir(root, id, dir) {
	let dirs = registry().get(root);
	if (!dirs) registry().set(root, dirs = new Map());
	dirs.set(id, dir);
	for (const listener of listeners().get(root) ?? []) listener(dir);
}

export function loadedCollectionDirs(root) {
	return registry().get(root) ?? new Map();
}

/** Notify a dev server when a loader registers an external content folder. */
export function onCollectionDir(root, listener) {
	let callbacks = listeners().get(root);
	if (!callbacks) listeners().set(root, callbacks = new Set());
	callbacks.add(listener);
	for (const dir of loadedCollectionDirs(root).values()) listener(dir);
	return () => {
		callbacks.delete(listener);
		if (callbacks.size === 0) listeners().delete(root);
	};
}
