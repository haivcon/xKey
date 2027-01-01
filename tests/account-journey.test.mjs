import assert from 'node:assert/strict';
import { ZeroAddress } from 'ethers';
import { fingerprint, schemes } from '../src/features/pq/protocol.ts';
import { predict, mainnetFactory } from '../src/features/pq/v2.ts';
import { encodeLink, inspectLink } from '../src/features/pq/accountLink.ts';
const id = { scheme: schemes[1], publicKey: '0x' + '12'.repeat(32) };
const keyHash = fingerprint(id);
const now = Math.floor(Date.now()/1000);
const status = { type:'xkey-sync-v1',chainId:196,account:predict(mainnetFactory,196,1,keyHash),relay:ZeroAddress,
  scheme:1,keyHash,epoch:'0',nonce:'0',messageNonce:'0',cached:false,balance:'42',deployed:true,
  deadline:String(now+900),action:{kind:'status'} };
const raw = encodeLink(status);
const inspect = (s) => inspectLink(JSON.stringify(s),id,now);
const parsed = JSON.parse(raw);
assert.equal(inspect(parsed).account,status.account);
for (const delta of [{chainId:1952},{account:mainnetFactory},{scheme:0},{keyHash:'0x'+'33'.repeat(32)},
  {deployed:false},{epoch:'1'},{action:{kind:'message'}},{secret:'no'},{deadline:String(now+905)}]) {
  assert.throws(()=>inspect({...parsed,status:{...status,...delta}}));
}
for (const delta of [{factory:ZeroAddress},{type:'v3'},{extra:true}]) assert.throws(()=>inspect({...parsed,...delta}));
assert.throws(()=>inspectLink(raw,id,now+900));
assert.throws(()=>inspectLink(' '.repeat(4096)+raw,id,now));
assert.throws(()=>inspectLink(raw,{...id,publicKey:'0x'+'13'.repeat(32)},now));
console.log('Account return: identity, derivation, version, rotation, expiry and closed schema OK');

const { recordActivity, loadActivity, remaining, okbError } = await import('../src/companion/history.ts');
const store = new Map();
const storage = { getItem: k=>store.get(k) ?? null, setItem:(k,v)=>store.set(k,v) };
const item = { sender:'0x'+'11'.repeat(20), account:status.account, target:mainnetFactory,
  inputHash:keyHash, hash:'0x'+'ab'.repeat(32), state:'submitted' };
assert.equal(recordActivity({...item,packet:'not-stored'},storage),true);
assert.deepEqual(loadActivity(item.sender,storage),[item]);
assert.deepEqual(loadActivity(status.account,storage),[]);
assert.equal(recordActivity({...item,state:'success'},storage),true);
assert.deepEqual(loadActivity(item.sender,storage),[{...item,state:'success'}]);
assert.equal(recordActivity({...item,target:item.sender},storage),false);
assert.equal(recordActivity(item,{getItem(){throw Error()}}),false);
assert.equal(loadActivity(item.sender,{getItem(){throw Error()}}),null);
assert.equal(remaining(status,now+899),1);
assert.equal(remaining(status,now+900),0);
assert.equal(okbError(ZeroAddress,'1'),'journey.invalidRecipient');
for(const amount of ['0','-1','1e4','1.1234567890123456789','']) assert.equal(okbError(item.sender,amount),'journey.invalidAmount');
assert.equal(okbError(item.sender,'0.000000000000000001'),'');
console.log('History reload, scope, storage denial, request expiry and OKB input OK');
const { checkManagerSend } = await import('../src/features/pq/accountLink.ts');
const transfer = {...status, relay:item.sender, action:{kind:'execute',calls:[{target:item.sender,value:'1',data:'0x'}]}};
checkManagerSend(transfer,status.account,raw,id);
for (const delta of [{account:item.sender},{nonce:'1'},{epoch:'1'},{deadline:String(now)},{action:status.action}])
  assert.throws(()=>checkManagerSend({...transfer,...delta},status.account,raw,id));
assert.throws(()=>checkManagerSend(transfer,item.sender,raw,id));
const transferRow = {...item, target:status.account, hash:'0x'+'dd'.repeat(32)};
assert.ok(recordActivity(transferRow, storage));
assert.deepEqual(loadActivity(item.sender, storage)[0],transferRow);
assert.equal(recordActivity(item,{getItem:()=>null,setItem(){throw Error()}}),false);
console.log('Account-bound send and transfer history OK');
const { fromState } = await import('../src/companion/network.ts');
const other = { ...id, publicKey:'0x'+'35'.repeat(32) };
const otherAccount = predict(mainnetFactory,196,1,fingerprint(other));
const otherRow = {...transferRow,account:otherAccount,target:otherAccount,hash:'0x'+'ef'.repeat(32)};
assert.ok(recordActivity(otherRow,storage));
const snapshot = new Map(store);
const reload = {getItem:k=>snapshot.get(k) ?? null};
assert.deepEqual(loadActivity(otherAccount,reload),[]);
const history = loadActivity(item.sender,reload);
assert.deepEqual(history.map(row=>row.account),[otherAccount,status.account,status.account]);
const selected = history.find(row=>row.hash===transferRow.hash);
const regenerated = fromState(selected.account,transfer.action,1,keyHash,{...status,nonce:'2'},otherAccount);
assert.equal(regenerated.relay,otherAccount);
assert.equal(regenerated.nonce,'2');
assert.throws(()=>checkManagerSend(regenerated,selected.account,raw,id));
assert.throws(()=>inspectLink(raw,other,now));
assert.ok(recordActivity(transferRow,storage));
const { lookupReceipt } = await import('../src/companion/receipt.ts');
const { keccak256 } = await import('ethers');
const input = '0x1234';
assert.ok(recordActivity({...transferRow,inputHash:keccak256(input)},storage));
const [restored] = loadActivity(item.sender,storage);
const mined = {from:item.sender,to:status.account,blockHash:keyHash,blockNumber:'0x2'};
const originalFetch = globalThis.fetch;
let minedStatus = null;
globalThis.fetch = async (_, {body})=>{
  const {method,id} = JSON.parse(body);
  const replies = {eth_chainId:'0xc4',eth_getTransactionReceipt:minedStatus && {...mined,status:minedStatus,
    transactionHash:restored.hash, gasUsed:'0x1', effectiveGasPrice:'0x2',logs:[]},
    eth_getTransactionByHash:{...mined,hash:restored.hash,chainId:'0xc4',value:'0x0',input}};
  assert.ok(Object.hasOwn(replies,method));
  return Response.json({id,result:replies[method]});
};
try {
  assert.equal(await lookupReceipt(restored.hash,restored),null);
  minedStatus = '0x1';
  assert.equal((await lookupReceipt(restored.hash,restored)).success,true);
  await assert.rejects(lookupReceipt(restored.hash,{...restored,sender:status.account}));
  minedStatus = '0x0';
  assert.equal((await lookupReceipt(restored.hash,restored)).success,false);
} finally { globalThis.fetch = originalFetch; }
console.log('Restored submission: pending, confirmed, sender mismatch and reverted OK');
const labels = 'singleDevice rotation guidance activity storage retry timeout regenerate gasMismatch feeUnknown signed submitted recover invalidAmount invalidRecipient remaining'.split(' ');
for (const lang of 'ar de en es fr hi id ja ko pt ru th tr vi zh'.split(' ')) {
  const {default: dict} = await import(`../src/locales/${lang}.ts`);
  for (const label of labels) assert.ok(dict.journey[label]?.trim(),`${lang}: journey.${label}`);
}
console.log('Journey labels present in all 15 locales');
