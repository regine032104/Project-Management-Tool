/** Applies the saved choice before the first paint, so the page never flashes the wrong colors. */
export const themeScript = `try{var t=JSON.parse(localStorage.getItem("cohivra.theme")||"{}"),d=document.documentElement;if(t.mode==="light"||t.mode==="dark")d.dataset.theme=t.mode;if(t.accent)d.dataset.accent=String(t.accent)}catch(e){}`;

