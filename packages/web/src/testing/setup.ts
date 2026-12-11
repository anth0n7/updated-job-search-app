import { configure } from "@testing-library/react";
// Runs before every component test file.

// jsdom has no matchMedia, which the theme reads to follow the system. Set directly rather than with
// vi.stubGlobal, so that a test's vi.unstubAllGlobals leaves it in place.
window.matchMedia = () =>
  ({ matches: false, addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList;

// A busy machine can take over the default second to render; a passing test never waits this long.
configure({ asyncUtilTimeout: 4000 });
