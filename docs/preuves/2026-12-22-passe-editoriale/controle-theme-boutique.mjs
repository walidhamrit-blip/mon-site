/** Thème par défaut, choix par le menu et conservation ; accès, langue et pages de la boutique. */
// Prérequis : ceux de `controle-pages.mjs`.
import {launch} from "/home/user/tools/browser.mjs"; const b=await launch(); const B="http://127.0.0.1:3100"; let bad=0; const ok=(c,m)=>{console.log(c?"OK ":"KO ",m); if(!c)bad++};
const theme=p=>p.evaluate(()=>document.documentElement.getAttribute("data-theme"));
// défaut + sélection par l'interface
{const c=await b.newContext({viewport:{width:1440,height:900}}); const p=await c.newPage(); await p.goto(B+"/?lang=en",{waitUntil:"networkidle"}); ok(await theme(p)==="cyber-violet","thème par défaut : "+await theme(p));
 const btn=await p.$$eval("header button",x=>x.map(e=>e.getAttribute("aria-label")||e.textContent.trim())); console.log("   boutons d'en-tête :",btn.join(" | "));
 const t=p.getByRole('button',{name:'Gaming palettes'}).first(); await t.click(); await p.waitForTimeout(500);
 const opts=await p.$$eval('button,[role=radio],[role=menuitemradio],[role=option]',x=>x.filter(e=>e.checkVisibility()).map(e=>(e.getAttribute("aria-label")||e.textContent).trim()).filter(s=>/black|white|violet|blue|lime|rose|orange|cyan|gold/i.test(s))); console.log("   palettes proposées :",opts.join(" | "));
 await p.getByRole("button",{name:/black/i}).or(p.getByRole("radio",{name:/black/i})).or(p.getByRole("menuitemradio",{name:/black/i})).first().click(); await p.waitForTimeout(400); ok(await theme(p)==="black-white","sélection Noir & Blanc par le menu : "+await theme(p));
 for(const r of ["/services","/creation-sites","/codes","/compare","/"]){await p.goto(B+r,{waitUntil:"networkidle"}); ok(await theme(p)==="black-white","thème conservé sur "+r)}
 await c.close();}
// boutique
for(const l of ["ar","en"]){const c=await b.newContext({viewport:{width:1440,height:900}}); const p=await c.newPage(); const errs=[]; p.on("pageerror",e=>errs.push(e.message)); p.on("console",m=>m.type()==="error"&&errs.push(m.text()));
 await p.goto(`${B}/?lang=${l}`,{waitUntil:"networkidle"}); const links=await p.$$eval("#shop a",a=>a.map(x=>new URL(x.href).pathname)); ok(links.includes("/codes")&&links.includes("/codes/category/gift_card"),`${l} liens du bloc boutique : ${[...new Set(links)]}`);
 ok(await p.locator('header a[href^="/codes"], header button:has-text("shop"), header button:has-text("المتجر")').count()>0,`${l} boutique dans le menu`);
 const offers=await p.locator("#offers, #shop").allInnerTexts(); const s=offers.join(" "); ok(l==="ar"?/[\u0600-\u06ff]/.test(s)&&!/\b(Offers|Shop|Explore|Quick)\b/.test(s):!/[\u0600-\u06ff]/.test(s),`${l} onglets et boutique dans la bonne langue`);
 const tab=await p.locator("#offers [role=tab]").allInnerTexts(); console.log("   onglets",l,":",tab.map(t=>t.replace(/\s+/g," ")).join(" | "));
 await p.locator('#shop a[href^="/codes"]').first().click(); await p.waitForURL(/\/codes/); await p.waitForLoadState("networkidle"); ok(true,`${l} clic boutique → ${new URL(p.url()).pathname}`);
 const prods=await p.$$eval('a[href*="/codes/"]',a=>[...new Set(a.map(x=>new URL(x.href).pathname))].filter(x=>!/category|commande|panier/.test(x))); console.log("   fiches liées :",prods.length);
 for(const r of ["/codes/category/gift_card","/codes/commande",prods[0]].filter(Boolean)){const x=await p.goto(`${B}${r}?lang=${l}`,{waitUntil:"networkidle"}); ok(x.status()===200,`${l} ${r} : ${x.status()}`)}
 ok(errs.length===0,`${l} erreurs JS boutique : ${errs.length} ${errs.slice(0,2)}`); await c.close();}
await b.close(); console.log(bad?`${bad} ÉCHEC(S)`:"aucun échec"); process.exit(bad?1:0);
