const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export function consentPage(p: { id: string; agent: string; app: string; connection: string; scopes: string[]; host: string }) {
  const boxes = p.scopes.map((s) => `<label><input type="checkbox" name="scope" value="${esc(s)}" checked> <code>${esc(s)}</code></label>`).join("");
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Authorize ${esc(p.app)} · Agentflare</title>
<style>body{font:15px/1.5 system-ui,sans-serif;background:#f4f5f7;color:#1d1f23;margin:0;display:grid;place-items:center;min-height:100vh}
.card{background:#fff;border:1px solid #dcdfe4;border-radius:8px;max-width:440px;width:100%;padding:28px}h1{font-size:18px;margin:0 0 4px}
.muted{color:#5f6672;font-size:13px}label{display:block;margin:6px 0}code{background:#f0f1f3;padding:1px 5px;border-radius:4px;font-size:13px}
button{margin-top:18px;width:100%;padding:10px;border:0;border-radius:6px;background:#1d1f23;color:#fff;font-weight:600;cursor:pointer}button:disabled{opacity:.5}
#log{margin-top:14px;font-size:13px;white-space:pre-wrap}.err{color:#b42318}</style></head><body><div class="card">
<div class="muted">${esc(p.host)}</div><h1>Authorize ${esc(p.app)} to act as ${esc(p.agent)}</h1>
<p class="muted">Signing writes these permissions to ENS at <code>${esc(p.connection)}</code>. Revoke them any time from the console.</p>
<form id="f">${boxes}<button id="go" type="submit">Connect wallet &amp; authorize</button></form><div id="log"></div></div>
<script>
const id=${JSON.stringify(p.id)},log=(m,e)=>{const d=document.getElementById('log');d.className=e?'err':'';d.textContent=m};
const post=async(step,body)=>{const r=await fetch('/authorize/'+step,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({id,...body})});const j=await r.json();if(!r.ok)throw new Error(j.error_description||j.error);return j};
document.getElementById('f').onsubmit=async(ev)=>{ev.preventDefault();const btn=document.getElementById('go');btn.disabled=true;
try{const eth=window.ethereum;if(!eth)throw new Error('No browser wallet found (install MetaMask or similar).');
const [address]=await eth.request({method:'eth_requestAccounts'});
try{await eth.request({method:'wallet_switchEthereumChain',params:[{chainId:'0xaa36a7'}]})}catch(e){}
const scopes=[...document.querySelectorAll('input[name=scope]:checked')].map(x=>x.value);
const {message}=await post('start',{address,scopes});log('Sign in with your wallet…');
const hex='0x'+[...new TextEncoder().encode(message)].map(b=>b.toString(16).padStart(2,'0')).join('');
const signature=await eth.request({method:'personal_sign',params:[hex,address]});
const {tx,connection}=await post('siwe',{signature});log('Confirm the ENS transaction for '+connection+'…');
const tx_hash=await eth.request({method:'eth_sendTransaction',params:[tx]});
const {redirect}=await post('complete',{tx_hash});log('Authorized. Returning to the app…');location.href=redirect;
}catch(e){log(e.message||String(e),true);btn.disabled=false}};
</script></body></html>`;
}
