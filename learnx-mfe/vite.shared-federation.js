// Shared by all three vite.*.config.js files. Marking these as `singleton:
// true` tells Module Federation "there must only ever be one copy of this
// package loaded on the page" - without it, a version mismatch between the
// host and a remote could load two copies of React and throw "Invalid hook
// call" errors. `requiredVersion: false` skips version negotiation, which
// is fine here since all three apps are built from this one repo and
// always share the same package.json.
export const federatedDependencies = {
  react: { singleton: true, requiredVersion: false },
  'react-dom': { singleton: true, requiredVersion: false },
  'react-router-dom': { singleton: true, requiredVersion: false },
  'react-redux': { singleton: true, requiredVersion: false },
};
