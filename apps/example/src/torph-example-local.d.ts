// Resolved by metro.config.js: apps/example/local/index.tsx when present, else an empty module.
declare module 'torph-example-local' {
  const extras: { default?: import('./local').LocalExtras };
  export = extras;
}
