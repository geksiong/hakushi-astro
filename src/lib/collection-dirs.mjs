const KEY = Symbol.for('hakushi.collectionDirs');

function registry() {
	return globalThis[KEY] ??= new Map();
}

/** Share loader paths with Markdown rendering, which runs later in the same process. */
export function registerCollectionDir(root, id, dir) {
	let dirs = registry().get(root);
	if (!dirs) registry().set(root, dirs = new Map());
	dirs.set(id, dir);
}

export function loadedCollectionDirs(root) {
	return registry().get(root) ?? new Map();
}
