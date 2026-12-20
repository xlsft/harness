/** Browser defaults for the standalone Harness pages, independent of the desktop profile. */
export const PAGE_THEME = `
:root{
 color-scheme:light dark;
 --font-sans:'Cascadia Mono','Cascadia Code','JetBrains Mono',ui-monospace,monospace;
 --color-ground:light-dark(#ffffff,#000000);
 --color-surface:light-dark(#fafafa,#0a0a0a);
 --color-hover:light-dark(#f2f2f2,#131313);
 --color-raised:light-dark(#ebebeb,#1c1c1c);
 --color-line:light-dark(#e3e3e3,#2b2b2b);
 --color-line-strong:light-dark(#c7c7c7,#454545);
 --color-text:light-dark(#2b2b2b,#d4d4d4);
 --color-strong:light-dark(#000000,#ffffff);
 --color-muted:light-dark(#6b6b6b,#8f8f8f);
 --color-accent:light-dark(#1f6feb,#2b7fff);
 --color-on-accent:#ffffff;
 --color-ok:light-dark(#00965f,#00bc7d);
 --color-bad:light-dark(#e0003f,#ff2056);
 --radius-control:0px;--radius-box:0px;--radius-panel:0px;
 font:13px var(--font-sans);accent-color:var(--color-accent)
}
:focus-visible{outline:2px solid var(--color-accent);outline-offset:1px}
`;

/** Shared vector paths for the standalone symbol and full wordmark. */
export const SYMBOL_PATHS = `<path d="M38.6667 155L116.001 77.5L38.6682 0H0.00151042V38.75L38.6682 77.5L0 116.25V155H38.6667Z" fill="var(--color-accent)"/><path d="M232 116.25L193.333 155L77.3331 155L154.666 77.4999L232 77.5V116.25Z" fill="var(--color-accent)"/><path d="M116 38.75L154.667 6.77526e-06L232 2.03258e-05L154.666 77.4999L116 77.5L116 38.75Z" fill="var(--color-accent)"/>`;

/** Compact Harness symbol for surfaces with a limited HTML budget. */
export const SYMBOL_SVG = `<svg viewBox="0 0 232 155" aria-hidden="true">${SYMBOL_PATHS}</svg>`;
