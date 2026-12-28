// Run from repo root: node invoice-safety.test.js
const assert=require('node:assert/strict');
const fs=require('node:fs');
const S=require('./invoice-safety.js');
const raw={type:'expense',date:'28/12/2026',supplier:'Synthetic vendor',invoice_number:'INV-1',description:'Sample',category:'Other',currency:'EUR',total:118,amount_before_vat:100,vat:18,kind:'invoice',taxJurisdiction:'foreign',taxStatus:'exempt'};
const rate={rate:3.9,date:'28/12/2026',source:'BOI'};
const r=S.prepare(raw,2026,rate);r.id='fake-id';
const url='https://drive.google.com/file/d/synth';
const canonical=S.encode(r,url);
assert.equal(canonical.length,14);assert.equal(canonical[13],'fake-id');assert.equal(canonical[5],'הוצאה');
assert.equal(r.total,460.2);assert.equal(r.vat,70.2);assert.equal(r.meta.sourceTax,18);assert.equal(r.meta.taxCreditClaimed,false);
assert.equal(S.decode(canonical,'הוצאות',2026,2).reviewRequired,false);
assert.throws(()=>S.prepare(raw,2026,null),/שער/);
assert.throws(()=>S.prepare({...raw,vat:19},2026,rate),/אינו תואם/);
assert.throws(()=>S.prepare({...raw,date:'31/02/2026'},2026,rate),/תאריך/);
assert.throws(()=>S.prepare({...raw,date:'28/12/2025'},2026,rate),/שנת המס/);
assert.throws(()=>S.prepare({...raw,kind:'refund',total:-118,amount_before_vat:-100,vat:-18},2026,rate),/אסמכתת/);
assert.equal(S.prepare({...raw,kind:'refund',total:-118,amount_before_vat:-100,vat:-18,relatedInvoice:'ORIGINAL'},2026,rate).total,-460.2);
assert.equal(S.exactDuplicate(raw,{...raw,total:99}),true);
assert.equal(S.sameRecord(raw,{...raw,invoice_number:'receipt-2',kind:'receipt'}),true);
const legacy=['01/02/2026','A','X','desc','cat',100,0,100,100,'ILS','','','12','הוצאה','סריקה'];
assert.equal(S.decode(legacy,'הוצאות',2026,6).reviewRequired,true);
assert.throws(()=>S.summarize([S.decode(legacy,'הוצאות',2026,6)]),/שורות/);
const script=fs.readFileSync('invoice-app.html','utf8').match(/<script>([\s\S]*?)<\/script>/)[1];
new Function(script); // Syntax check of actual app, no browser or credentials.
const inline=script.split('// ─── BOOT')[0];
let calls=[];
const b=new Function('window','localStorage','document','setTimeout','fetch','confirm',inline+`\nreturn {A,readBook,ensureSheet,appendSheet,extractB64,setMock:f=>{gf=f;ensureToken=async()=>{};toast=()=>{};}};`)({InvoiceSafety:S},{},{getElementById:()=>({}),querySelectorAll:()=>[]},()=>0,async()=>{throw Error('unexpected network')},()=>false);
Object.assign(b.A,{email:'fake@example.test',name:'Fake User',taxYear:2026,tok:'synthetic'});
const tables={'הוצאות':[S.HEADER,legacy],'הכנסות':[S.HEADER],'מסמכים לדוח שנתי':[S.HEADER]};
let ambiguous=false;
b.setMock(async (u,opt={})=>{
 calls.push([u,opt.method||'GET']);
 if(u.startsWith('https://www.googleapis.com/drive/v3/files?')){
  const q=decodeURIComponent(u.split('?q=')[1].split('&')[0]);assert.ok(q.includes("'me' in owners")&&q.includes('in parents'));
  const name=q.match(/name='([^']+)'/)?.[1];
  const names={'ספר תקבולים של Fake User':'rootfolder','שנת מס 2026':'year','צילומי חשבוניות הוצאות':'exp','צילומי חשבוניות הכנסות':'inc','טפסים נלווים להגשת הדוח':'doc','ספר תקבולים 2026 — Fake User':'book'};
  return {files:names[name]?(ambiguous?[{id:'1'},{id:'2'}]:[{id:names[name],name}]):[]};
 }
 if(u.includes(':batchUpdate'))return {};
 if(u.includes('?fields=sheets'))return {sheets:[{properties:{sheetId:1,title:'סיכום מאומת — טיוטה'}}]};
 const part=decodeURIComponent(u.split('/values/')[1]?.split('?')[0]||'');
 if(part==='סיכום מאומת — טיוטה!A1:A1')return {values:[]};
 if(part==='סיכום מאומת — טיוטה!A1:B10'){assert.equal(opt.method,'PUT');return {}}
 if(part.includes(':append')){assert.ok(u.includes('valueInputOption=RAW'));tables[part.split(':')[0]].push(JSON.parse(opt.body).values[0]);return {}}
 if(tables[part.split('!')[0]])return {values:part.includes('!')?[tables[part.split('!')[0]][0]]:tables[part]};
 throw Error('Unexpected mock '+u);
});
(async()=>{
 assert.equal(await b.ensureSheet(),'book');
 assert.equal((await b.readBook('book'))[0].legacy,true);
 assert.equal(await b.appendSheet(r,url),true);
 assert.equal(tables['הוצאות'].length,3);assert.equal(tables['הוצאות'][2][13],'fake-id');
 await assert.rejects(()=>b.appendSheet(r,url),/אסמכתא/);
 await assert.rejects(()=>b.extractB64('FAKE','application/pdf'),/לא אושר/);
 assert.ok(!calls.some(([u,m])=>m!=='GET'&&decodeURIComponent(u).includes('/values/סיכום?')));
 ambiguous=true;await assert.rejects(()=>b.ensureSheet(),/מספר יעדים/);
 console.log('Safety + mocked app workflow checks passed; no network or real data.');
})().catch(e=>{console.error(e);process.exitCode=1});