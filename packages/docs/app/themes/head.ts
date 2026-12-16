import { THEME_KEY, THEME_TOKENS } from './index'

/** Apply the initial theme before hydration even when storage is unavailable. */
export const THEME_SCRIPT = `(function(){
var d=${JSON.stringify(THEME_TOKENS)},k;
try{k=localStorage.getItem('${THEME_KEY}')}catch(e){}
if(k!=='dark'&&k!=='light')k=matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';
var r=document.documentElement,t=d[k];
for(var n in t)r.style.setProperty('--color-'+n,t[n]);
r.classList.remove('light','dark');r.classList.add(k);r.dataset.theme=k;
})()`
