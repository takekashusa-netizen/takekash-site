// Run: HUB_NO_LISTEN=1 bun test.ts   (uses a dummy token; no real keys)
process.env.HUB_NO_LISTEN="1"; process.env.HUB_TOKEN="dummy_test_value_abcdefghij";
const { handle } = await import("./lib/hub.ts");
const T = "dummy_test_value_abcdefghij";
const rpc = (path:string, body:any, h:any={}) => handle(new Request("http://x"+path,{method:"POST",headers:{"content-type":"application/json",...h},body:JSON.stringify(body)}));
let fails=0; const ok=(c:boolean,m:string)=>{console.log((c?"PASS ":"FAIL ")+m); if(!c) fails++;};
let r = await handle(new Request("http://x/health")); ok(r.status===200,"health public");
r = await rpc("/mcp",{jsonrpc:"2.0",id:1,method:"initialize",params:{}}); ok(r.status===401,"no token -> 401");
r = await rpc("/mcp/wrong_value_xxxxxxxxxxxxxx",{jsonrpc:"2.0",id:1,method:"initialize"}); ok(r.status===401,"wrong token -> 401");
r = await rpc("/mcp/"+T,{jsonrpc:"2.0",id:1,method:"initialize",params:{protocolVersion:"2025-06-18"}}); let j:any=await r.json(); ok(j.result?.serverInfo?.name==="takekash-hub","initialize via path token");
r = await rpc("/mcp",{jsonrpc:"2.0",id:2,method:"tools/list"},{authorization:"Bearer "+T}); j=await r.json(); ok(j.result.tools.length>=20,"tools/list via bearer: "+j.result.tools.length);
r = await rpc("/mcp/"+T,{jsonrpc:"2.0",method:"notifications/initialized"}); ok(r.status===202,"notification -> 202");
r = await rpc("/mcp/"+T,{jsonrpc:"2.0",id:3,method:"tools/call",params:{name:"stripe_get",arguments:{path:"/v1/balance"}}}); j=await r.json(); ok(j.result.isError && /not set up/.test(j.result.content[0].text),"missing key -> friendly error");
r = await rpc("/mcp/"+T,{jsonrpc:"2.0",id:4,method:"tools/call",params:{name:"railway_query",arguments:{query:"mutation { x }"}}}); j=await r.json(); ok(j.result.isError && /not allowed/.test(j.result.content[0].text),"railway mutation refused");
r = await rpc("/mcp/"+T,{jsonrpc:"2.0",id:5,method:"tools/call",params:{name:"hub_health",arguments:{}}}); j=await r.json(); ok(/NOT SET UP/.test(j.result.content[0].text),"hub_health reports not set up");
r = await rpc("/mcp/"+T,[{jsonrpc:"2.0",id:6,method:"ping"},{jsonrpc:"2.0",method:"notifications/x"}]); j=await r.json(); ok(Array.isArray(j)&&j.length===1,"batch");
r = await handle(new Request("http://x/oauth/google/start?key=bad")); ok(r.status===404,"oauth start needs key");
r = await handle(new Request("http://x/oauth/google/callback?state=1.bad&code=x")); ok(r.status===400,"callback rejects bad state");

// GitHub merge gate and Google token save, with the outside services faked.
const real = globalThis.fetch;
const reply = (b:any, status=200) => new Response(JSON.stringify(b),{status,headers:{"content-type":"application/json"}});
let seen:{url:string,method:string,body:string}[]=[]; let runs:any[]=[]; let statuses:any[]=[]; let actionsStatus=200; let vercelStatus=200;
globalThis.fetch = (async (u:any, init:any={}) => {
  const url=String(u), method=init.method||"GET"; seen.push({url,method,body:String(init.body||"")});
  if (url.includes("/actions/runs")) return reply(actionsStatus===200?{workflow_runs:runs}:{message:"Resource not accessible"},actionsStatus);
  if (url.includes("/status?")) return reply({statuses});
  if (url.endsWith("/merge")) return reply({merged:true,sha:"m1"});
  if (url.includes("/pulls/")) return reply({state:"open",head:{sha:"abc123"}});
  if (url.includes("oauth2.googleapis.com/token")) return reply({refresh_token:"fake-refresh-value"});
  if (url.includes("api.vercel.com")) return reply(vercelStatus===200?{created:{}}:{error:{message:"no"}},vercelStatus);
  return reply({},404);
}) as any;
process.env.GITHUB_TOKEN="dummy_github";
const merge = async () => { seen=[]; const x:any = await (await rpc("/mcp/"+T,{jsonrpc:"2.0",id:7,method:"tools/call",params:{name:"github_merge_pr",arguments:{repo:"o/r",number:1}}})).json(); return { error: !!x.result.isError, merged: seen.some(s=>s.url.endsWith("/merge")) }; };
runs=[{name:"test",status:"completed",conclusion:"success"}]; statuses=[{context:"deploy",state:"success"}];
let m = await merge(); ok(!m.error && m.merged && seen.some(s=>s.url.endsWith("/merge") && s.body.includes("abc123")),"merges the checked commit when all pass");
ok(!seen.some(s=>s.url.includes("check-runs")),"never calls the Checks API");
runs=[{name:"test",status:"completed",conclusion:"failure"}]; m = await merge(); ok(m.error && !m.merged,"failed run blocks merge");
runs=[]; statuses=[{context:"deploy",state:"pending"}]; m = await merge(); ok(m.error && !m.merged,"pending status blocks merge");
statuses=[]; actionsStatus=403; m = await merge(); ok(m.error && !m.merged,"unreadable results block merge");
process.env.GOOGLE_CLIENT_ID="id"; process.env.GOOGLE_CLIENT_SECRET="sec"; process.env.PUBLIC_URL="http://x"; process.env.VERCEL_TOKEN="dummy_vercel";
const signIn = async () => { const s = await handle(new Request("http://x/oauth/google/start?key="+T)); const state = new URL(s.headers.get("location")!).searchParams.get("state")!; seen=[]; return (await handle(new Request("http://x/oauth/google/callback?code=c&state="+encodeURIComponent(state)))).text(); };
let page = await signIn(); ok(page.includes("Saved to the hub") && !page.includes("fake-refresh-value") && seen.some(s=>s.url.includes("/projects/takekash-hub/env")),"Google token saved, not shown");
vercelStatus=403; page = await signIn(); ok(page.includes("fake-refresh-value"),"falls back to showing it if the save fails");
globalThis.fetch = real;
console.log(fails?`${fails} FAILED`:"ALL PASS"); process.exit(fails?1:0);
