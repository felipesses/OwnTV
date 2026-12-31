// Add-on manifest URLs may contain an opaque configuration token; keep them
// in a profile-local store, not Firestore, existing playlist caches or history.
export function addonStorageKey(scope:string):string { return 'nexustv.addons.v1:'+scope; }
