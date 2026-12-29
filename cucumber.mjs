export default {
  import: ['features/support/**/*.ts', 'features/steps/**/*.ts'],
  paths: ['features/**/*.feature'],
  format: ['progress'],
};
// NOTE: Cucumber unions configured `paths` with CLI feature arguments, so
// `npm run test:bdd -- features/x.feature` runs ALL features under features/,
// not just the requested one. To run a single feature in isolation, use the
// `bdd` script directly with a single path, or pass only the desired feature
// and accept that the configured `paths` are added to the selection.
