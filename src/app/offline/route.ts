// The offline screen is rendered by the app itself (not stored as a standalone .html file).
// Why: a stray public/offline.html is the only HTML file in the project, and static page hosts
// (BrewPage, GitHub Pages, Netlify Drop...) publish it as the whole website — showing "offline" forever.
// This page never trusts "offline" blindly: it keeps probing /api/health and returns to the app by itself.
export const dynamic = "force-static";

const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>SUMNEXORA</title>
<style>
html,body{margin:0;height:100%;background:#04050d;color:#ece9ff;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
body{display:grid;place-items:center;background:radial-gradient(600px 400px at 30% 10%,rgba(168,85,247,.25),transparent),radial-gradient(500px 400px at 80% 90%,rgba(34,211,238,.15),transparent),#04050d}
.c{text-align:center;padding:24px;max-width:420px}
.logo{width:88px;height:88px;border-radius:24px;margin:0 auto;display:grid;place-items:center;background:linear-gradient(135deg,#2a0f5e,#10082e 55%,#061b33);box-shadow:0 0 50px -10px #a855f7;animation:f 3s ease-in-out infinite}
.logo svg{width:52px;height:52px}
h1{margin:22px 0 6px;font-size:22px;letter-spacing:.14em}
p{margin:0 0 22px;color:#a3a1cf;font-size:14px;line-height:1.5}
.s{display:inline-flex;align-items:center;gap:8px;font-size:12px;color:#a3a1cf;margin-bottom:18px}
.d{width:9px;height:9px;border-radius:50%;background:#f59e0b;animation:p 1.2s ease-in-out infinite}
.d.ok{background:#10b981;animation:none}
button{border:0;border-radius:14px;padding:13px 26px;font-weight:700;font-size:15px;color:#fff;cursor:pointer;background:linear-gradient(120deg,#a855f7,#6366f1,#22d3ee);box-shadow:0 12px 30px -10px #a855f7}
@keyframes f{50%{transform:translateY(-8px)}}@keyframes p{50%{opacity:.25}}
</style></head>
<body><div class="c">
<div class="logo"><svg viewBox="20 12 56 70" aria-hidden="true"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f3e8ff"/><stop offset=".45" stop-color="#c084fc"/><stop offset="1" stop-color="#22d3ee"/></linearGradient></defs><path d="M28 22l8 7 6-10 6 10 6-10 6 10 8-7-3 13H31z" fill="url(#g)"/><path d="M66 44c-4-4-10-6-17-6-10 0-17 4.6-17 11.6 0 6.4 5.6 8.8 15.4 10.2 6.8 1 9.2 2 9.2 4.4 0 2.6-3.2 4-9.4 4-5.8 0-11-1.6-15-5.2l-5.6 7c5 4.4 12.4 7 20.8 7 11.6 0 19.6-4.8 19.6-12.4 0-7-5.6-9.6-15.4-11-6.6-1-9-1.8-9-4 0-2 2.8-3.4 7.4-3.4 5 0 9.2 1.4 12.4 4.2z" fill="url(#g)"/></svg></div>
<h1>SUMNEXORA</h1>
<p id="m">Checking your connection…</p>
<div class="s"><span class="d" id="d"></span><span id="s">Reconnecting automatically</span></div><br>
<button id="b" type="button">Try again</button>
</div>
<script>
(function(){
  var m=document.getElementById("m"),s=document.getElementById("s"),d=document.getElementById("d"),b=document.getElementById("b");
  var busy=false,timer=null,wait=2500,KEY="snx-off-log";
  function say(msg,st,ok){m.textContent=msg;s.textContent=st;d.className="d"+(ok?" ok":"")}
  function loopGuard(){ // never bounce between the app and this page endlessly
    try{var now=Date.now(),a=JSON.parse(sessionStorage.getItem(KEY)||"[]").filter(function(t){return now-t<30000});a.push(now);sessionStorage.setItem(KEY,JSON.stringify(a));return a.length>3}catch(e){return false}
  }
  function schedule(){clearTimeout(timer);timer=setTimeout(probe,wait);wait=Math.min(wait*1.6,15000)}
  function probe(){
    if(busy)return;busy=true;
    var c=typeof AbortController==="function"?new AbortController():null,t=setTimeout(function(){c&&c.abort()},8000);
    fetch("/api/health?t="+Date.now(),{cache:"no-store",signal:c?c.signal:undefined}).then(function(r){
      clearTimeout(t);busy=false;
      if(r.ok){
        if(loopGuard()){say("The server is reachable, but the app page could not be loaded. Tap Try again.","Server reachable",true);return}
        say("Back online. Opening the panel…","Connected",true);location.replace("/");return;
      }
      say("The server is reachable but still starting up (database not ready). Retrying automatically…","Server starting");schedule();
    }).catch(function(){
      clearTimeout(t);busy=false;
      if(navigator.onLine===false)say("You are offline. This page reconnects by itself when your internet is back.","No internet");
      else say("Your internet works, but the SUMNEXORA server is not answering (it may be waking up). Retrying automatically…","Server unreachable");
      schedule();
    });
  }
  b.addEventListener("click",function(){wait=2500;probe()});
  window.addEventListener("online",function(){wait=2500;probe()});
  probe();
})();
</script></body></html>`;

export function GET() {
  return new Response(PAGE, { status: 200, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" } });
}
