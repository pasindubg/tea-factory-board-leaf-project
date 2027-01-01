import test from "node:test";
import assert from "node:assert/strict";
import { parse } from "parse5";
import { readHistory, shiftStart } from "../dist/gltea-history.js";
import { collectKumudu } from "../dist/gltea-http.js";
import { productionConnection } from "../dist/automation.js";

const now = Date.parse("2027-01-02T00:05:00+05:30");
const heading = "<h1>Kumudu Tea Factory</h1><h2>Hygrometers History Data : 2027-01-01 18:00 to 2027-01-02 18:00</h2>";
const labels = ["Time","Wet","Dry","Difference","Dryer1","Dryer2"];
const sensors = ["01","02","03","04","05","06"];
function fixture(render) {
  return heading + sensors.map(id => {
    const rows = [labels,["23:55:00",70,74,4,null,125],["00:04:00",null,null,null,null,131],
      ["00:04:00",79,81,2,null,131]];
    return render(id,rows);
  }).join("");
}
const charts = fixture((id,rows)=>'<script>function draw'+id+'(){ arrayToDataTable('+JSON.stringify(rows)+'); var title="Hygrometer '+id+'";}</script>');
const html = fixture((id,rows)=>'<table><caption>Hygrometer '+id+'</caption>'+rows.map(row=>"<tr>"+row.map(v=>"<td>"+(v??"")+"</td>").join("")+"</tr>").join("")+"</table>");

test("uses the Colombo shift, newest aligned readings and one dryer",()=>{
  assert.equal(shiftStart(now),"2027-01-01");
  assert.equal(shiftStart(Date.parse("2027-01-02T18:00:00+05:30")),"2027-01-02");
  const result = readHistory(parse(charts),now);
  assert.deepEqual(result,readHistory(parse(html),now));
  assert.equal(result.sourceAt,"2027-01-01T18:34:00.000Z");
  assert.equal(result.stove.temperature,131);
  assert.equal(result.troughs.length,6);
  assert.equal(result.troughs[0].difference,2);
  assert.ok(!JSON.stringify(result).includes("23:55"));
});

test("validates the shared GLTea chart arrays and Fahrenheit units",()=>{
  const row = {Time:"00:04:00",Date:"2027-01-02",Dtemp1:"0",Dtemp2:"131"};
  for(const key of "ABCDEF") Object.assign(row,{[key+"Wet"]:"790",[key+"Dry"]:"810"});
  const raw = JSON.stringify([row]);
  const blocks = sensors.map((id,i)=>{
    const k = "ABCDEF"[i];
    return "function drawChart"+k+"(){"+labels.map(c=>"data.addColumn('number','"+c+"');").join("")+
      "var label='Hygrometer "+id+"'; var w=r['"+k+"Wet']; var d=r['"+k+"Dry']; if(w<=60||d<=60){} var a=w/10;var b=d/10;var c=(d-w)/10;var e=w/10; var d1=r['Dtemp1'];var d2=r['Dtemp2']; chart.draw(data);}";
  }).join("");
  const page = heading+"<script>var my_2d = "+raw+"; var books = JSON.parse('"+raw+"');"+blocks+"</script>";
  assert.deepEqual(readHistory(parse(page),now),readHistory(parse(charts),now));
  assert.throws(()=>readHistory(parse(page.replace("131","132")),now));
});

test("rejects a foreign factory, missing sensor, future time and conflicting values",()=>{
  for(const page of [charts.replace("Kumudu","Other"),charts.replace("Hygrometer 06","Hygrometer 05"),
    charts.replace("00:04:00","00:06:00"),charts.replace("131","132"),charts.replace("79,81,2","79,81,6"),
    charts.replace("79,81,2","79,81,2+0"),charts.replace("2027-01-01","2026-12-31")]) {
    assert.throws(()=>readHistory(parse(page),now));
  }
});

test("follows the approved login forms with a new memory-only cookie jar",async()=>{
  const calls = [];
  const request = async (url,options)=>{
    const path = new URL(url).pathname;
    calls.push(path);
    assert.equal(new URL(url).origin,"https://www.gltea.lk");
    assert.equal(options.redirect,"manual");
    const headers = {"content-type":"text/html"};
    if(path === "/") return new Response('<iframe src="login.php"></iframe>',{headers:{...headers,"set-cookie":"sid=test; Secure; Path=/" }});
    assert.equal(options.headers.get("Cookie"),"sid=test");
    if(path === "/login.php") return new Response('<form id="log" action="welcome.php" method="post"><input name="username"><input name="password" type="password"></form>',{headers});
    if(path === "/welcome.php") {
      assert.equal(options.body.get("password"),"test-only");
      return new Response(null,{status:302,headers:{location:"home.php"}});
    }
    assert.ok(!options.body?.has("password"));
    if(path === "/home.php") return new Response('<h1>Kumudu Tea Factory</h1><form name="kumudu" method="post" action="kumudu.php"></form>',{headers});
    if(path === "/kumudu.php") return new Response('Kumudu Tea Factory Dryer 2 : 140 <sup>o</sup>F <form name="summary" method="post" action="qviewallktf.php"></form>',{headers});
    if(!options.body.has("fdate")) return new Response('<form name="hsty" method="post"><input type="date" name="fdate"></form>',{headers});
    assert.equal(options.body.get("fdate"),"2027-01-01");
    return new Response(charts,{headers});
  };
  const result = await collectKumudu({username:"fixture",password:"test-only"},now,AbortSignal.timeout(1000),request);
  assert.equal(result.stove.temperature,131);
  assert.deepEqual(calls,["/","/login.php","/welcome.php","/home.php","/kumudu.php","/qviewallktf.php","/qviewallktf.php"]);
});

test("does not follow redirects outside GLTea or accept a generic Neon connection",async()=>{
  let calls = 0;
  await assert.rejects(collectKumudu({username:"fixture",password:"test-only"},now,AbortSignal.timeout(1000),async()=>{
    calls++;
    return new Response(null,{status:302,headers:{location:"https://example.invalid/home.php"}});
  }));
  assert.equal(calls,1);
  const host = "ep-sweet-river-azg84cej.c-3.ap-southeast-1.aws.neon.tech";
  const url = "postgres://blm_run_"+("a".repeat(32))+"_gltea:fixture@"+host+"/neondb";
  assert.equal(productionConnection(url+"?sslmode=require"),url);
  for(const candidate of [url.replace("blm_run_","owner_"),url.replace("sweet-river","patient-silence"),url+"?sslmode=disable"]) {
    assert.throws(()=>productionConnection(candidate));
  }
});
