/** True for the static browser build (vite build --mode web) published on GitHub Pages. */
export const BROWSER_EDITION = import.meta.env.MODE === 'web';
