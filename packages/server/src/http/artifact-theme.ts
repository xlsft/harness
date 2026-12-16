/** Browser defaults for the standalone artifact pages, independent of the desktop profile. */
export const ARTIFACT_THEME = `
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
 --color-bad:light-dark(#e0003f,#ff2056);
 --radius-control:0px;--radius-box:0px;--radius-panel:0px;
 font:13px var(--font-sans);accent-color:var(--color-accent)
}
:focus-visible{outline:2px solid var(--color-accent);outline-offset:1px}
`;
