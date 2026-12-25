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
console.log(fails?`${fails} FAILED`:"ALL PASS"); process.exit(fails?1:0);
