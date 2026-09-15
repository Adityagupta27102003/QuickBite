import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach } from 'vitest';
import { cleanup } from '@testing-library/react';

/**
 * Both stores persist through localStorage, so without clearing it between
 * tests a cart left behind by one test would leak into the next.
 */
beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  cleanup();
});
