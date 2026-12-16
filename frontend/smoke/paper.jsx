/* What the printed bill says, and whether the screen notices when it is out
 * of date.
 *
 *   - the order of a room's recurring fees, set with ↑ ↓ on ห้อง, is the order
 *     the paper prints them in;
 *   - a saved bill whose figures are the same but whose working is not — a
 *     minimum charge switched off and on again at a rate where both come to
 *     the same baht — is reported as changed, and so is one whose fees have
 *     been reordered since.
 *
 *   npm run smoke:paper
 */
import { API } from './api-base.mjs';
import './seed.mjs';
import { $, $$, body, byText, check, click, done, nav, remount, section, settle, type } from './harness.jsx';

const api = async (m, p, b) => {
  const r = await fetch(API + p,
    { method: m, headers: {'Content-Type':'application/json'}, body: b ? JSON.stringify(b) : undefined });
  return { status: r.status, data: r.status === 204 ? null : await r.json() };
};
const period = new Date().toISOString().slice(0,7);
const u101 = (await api('GET','/units')).data.find(u => u.unit_number === '101');
const leaseId = u101.lease_id;

const feesOf = async () => (await api('GET', `/fees/lease/${leaseId}`)).data;
const names = fs => fs.map(f => f.name).join(' | ');
const recurringOnPaper = items => items.filter(i => i.detail === 'รายเดือน Monthly').map(i => i.label).join(' | ');
const feeCard = () => $$('.card').find(c => c.querySelector('h2')
  && c.querySelector('h2').textContent.includes('ค่าธรรมเนียมประจำ'));
const openRoom = async () => { await nav('ห้องพัก'); await click(byText('.room', '101'), 300); };
const billRow = () => $$('tbody tr', $$('.setcard').find(c =>
  c.querySelector('h2').textContent.trim() === 'บิลเดือนนี้')).find(r => r.textContent.includes('101'));
const openBill = async () => { await remount(); await nav('บิล'); await click(billRow(), 600); };
const freshBill = async () => {
  for(const b of (await api('GET', `/bills?period=${period}`)).data.filter(b => b.lease_id === leaseId))
    await api('DELETE', `/bills/${b.id}`);
  return (await api('POST', '/bills', { lease_id: leaseId, period })).data;
};

section('the order of recurring fees, set on ห้อง');
const before = await feesOf();
check('room 101 starts with two fees, in name order',
  names(before) === 'ค่าส่วนกลาง Facility fee | ที่จอดมอเตอร์ไซค์ Motorcycle parking', names(before));

await openRoom();
const arrows = label => $$('.linkbtn', feeCard()).filter(b => b.textContent === label);
check('each fee has ↑ and ↓', arrows('↑').length === 2 && arrows('↓').length === 2,
  feeCard().textContent.replace(/\s+/g,' '));
check('↑ is off on the top one and ↓ on the bottom one',
  arrows('↑')[0].disabled && !arrows('↑')[1].disabled && !arrows('↓')[0].disabled && arrows('↓')[1].disabled);

await click(arrows('↓')[0], 400);
const moved = await feesOf();
check('↓ moves the top fee down', names(moved) === 'ที่จอดมอเตอร์ไซค์ Motorcycle parking | ค่าส่วนกลาง Facility fee',
  names(moved));
check('the room page shows the new order',
  feeCard().textContent.indexOf('ที่จอดมอเตอร์ไซค์') < feeCard().textContent.indexOf('ค่าส่วนกลาง'),
  feeCard().textContent.replace(/\s+/g,' '));
const pv = (await api('GET', `/bills/preview/${leaseId}/${period}`)).data;
check('and the bill prints in that order', recurringOnPaper(pv.items) === names(moved), recurringOnPaper(pv.items));
check('with this month\'s one-time charge after them',
  pv.items.findIndex(i => i.label === 'ซ่อมก๊อกน้ำ Tap repair')
    > pv.items.findIndex(i => i.label === 'ค่าส่วนกลาง Facility fee'),
  pv.items.map(i => i.label).join(' | '));

await click(arrows('↑')[1], 400);
check('↑ moves it back', names(await feesOf()) === names(before), names(await feesOf()));

section('a new fee goes to the bottom, a share keeps below the one-time charges');
const share = (await api('POST','/fees/types',{name:'ค่าบริการ Service share', percent_of:'electricity', percent:10})).data;
await api('POST','/fees/lease',{lease_id:leaseId, fee_type_id:share.id});
const three = await feesOf();
check('the new fee is last', three[2].name === 'ค่าบริการ Service share', names(three));
let items = (await api('GET', `/bills/preview/${leaseId}/${period}`)).data.items;
check('a share left at the bottom prints after the one-time charge, as it always did',
  items[items.length-1].label === 'ค่าบริการ Service share', items.map(i => i.label).join(' | '));

await api('PUT','/fees/lease/order',{lease_id:leaseId, ids:[three[2].id, three[0].id, three[1].id]});
items = (await api('GET', `/bills/preview/${leaseId}/${period}`)).data.items;
check('a share moved to the top prints at the top of the fees',
  recurringOnPaper(items) === 'ค่าบริการ Service share | ค่าส่วนกลาง Facility fee | ที่จอดมอเตอร์ไซค์ Motorcycle parking',
  recurringOnPaper(items));
check('and the one-time charge is then last',
  items[items.length-1].label === 'ซ่อมก๊อกน้ำ Tap repair', items.map(i => i.label).join(' | '));
const pvShare = (await api('GET', `/bills/preview/${leaseId}/${period}`)).data;
check('moving a share does not change what it comes to',
  pvShare.items.find(i => i.label === 'ค่าบริการ Service share').amount
    === Math.round(pvShare.elec_amount * 10 / 100 * 100) / 100,
  JSON.stringify(pvShare.items.find(i => i.label === 'ค่าบริการ Service share')));

section('an order the server cannot trust is refused');
const ids = (await feesOf()).map(f => f.id);
const missing = await api('PUT','/fees/lease/order',{lease_id:leaseId, ids:ids.slice(0,2)});
check('a list missing a fee is refused', missing.status === 400 && /เปลี่ยนไปแล้ว/.test(missing.data.error),
  JSON.stringify(missing));
const other = (await api('GET','/fees/lease')).data.find(f => f.lease_id !== leaseId);
const foreign = await api('PUT','/fees/lease/order',{lease_id:leaseId, ids:[ids[0], ids[1], other.id]});
check('a fee from another room is refused', foreign.status === 400, JSON.stringify(foreign));
const dup = await api('PUT','/fees/lease/order',{lease_id:leaseId, ids:[ids[0], ids[0], ids[1]]});
check('a fee listed twice is refused', dup.status === 400, JSON.stringify(dup));
check('and none of them changed anything', (await feesOf()).map(f => f.id).join() === ids.join());

// Back to two fixed fees, so the bill below is about the minimum alone.
await api('DELETE', `/fees/lease/${three[2].id}`);
await api('PUT','/fees/lease/order',{lease_id:leaseId, ids:before.map(f => f.id)});

section('a saved bill notices its fees were reordered');
await freshBill();
await openBill();
check('a bill that matches has no banner', !$('.stale'), $('.stale') && $('.stale').textContent);
await api('PUT','/fees/lease/order',{lease_id:leaseId, ids:[before[1].id, before[0].id]});
await openBill();
check('after reordering, the banner names the order',
  !!$('.stale') && $('.stale').textContent.includes('ลำดับค่าธรรมเนียมประจำ'),
  $('.stale') ? $('.stale').textContent : body().slice(0,150));
await click(byText('.stale .btn', 'ออกบิลใหม่'), 900);
check('ออกบิลใหม่ clears it', !$('.stale'), $('.stale') && $('.stale').textContent);
const paperText = $('.paper').textContent;
check('and the paper prints the new order',
  paperText.indexOf('ที่จอดมอเตอร์ไซค์') < paperText.indexOf('ค่าส่วนกลาง'));
await api('PUT','/fees/lease/order',{lease_id:leaseId, ids:before.map(f => f.id)});

section('a meter corrected without changing the baht');
// Under the seed's minimum — 100 baht covers the first 5 units at 9 a unit —
// moving both readings up by one leaves the amount exactly the same, but the
// paper prints ก่อนหน้า / ปัจจุบัน, and those are now wrong.
await freshBill();
const reading = (await api('GET', `/readings?period=${period}`)).data.find(r => r.unit_id === u101.id);
const shifted = await api('PUT', `/readings/${reading.reading_id}`, { water_prev: reading.water_prev + 1, water_curr: reading.water_curr + 1 });
await openBill();
check('the banner appears though the water amount is the same',
  !!$('.stale') && $('.stale').textContent.includes('ยอดเท่าเดิม รายละเอียดเปลี่ยน'),
  $('.stale') ? $('.stale').textContent : 'no banner ' + JSON.stringify(shifted));
await click(byText('.stale .btn', 'ออกบิลใหม่'), 900);
check('and the reissued paper prints the corrected readings',
  !$('.stale') && $('.paper').textContent.includes(`ก่อนหน้า${reading.water_prev + 1}`),
  $('.paper').textContent.replace(/\s+/g,' ').slice(0,300));
await api('PUT', `/readings/${reading.reading_id}`, { water_prev: reading.water_prev, water_curr: reading.water_curr });

section('a minimum switched off and on again, at a rate where the baht come out the same');
// Room 101 used 12 units of water this month. At 18 a unit, "18 baht covers
// the first unit" and "no minimum" both come to 216 — only the working stored
// on the bill differs.
const waterDetail = async () => {
  const b = (await api('GET', `/bills?period=${period}`)).data.find(b => b.lease_id === leaseId);
  return (await api('GET', `/bills/${b.id}`)).data.items.find(i => i.label === 'ค่าน้ำ Water');
};
await api('PUT','/settings',{water_rate:18, water_min_units:1, water_min_amount:18});
await freshBill();
await openBill();
check('a bill that matches has no banner', !$('.stale'), $('.stale') && $('.stale').textContent);
let w = await waterDetail();
check('the bill records the minimum', w.amount === 216 && w.detail.includes('18 บาท สำหรับ 1 หน่วยแรก'),
  JSON.stringify(w));

await api('PUT','/settings',{water_min_units:0, water_min_amount:0});
await openBill();
check('minimum off: the banner appears though the amount is the same',
  !!$('.stale') && $('.stale').textContent.includes('ยอดเท่าเดิม รายละเอียดเปลี่ยน'),
  $('.stale') ? $('.stale').textContent : 'no banner');
await click(byText('.stale .btn', 'ออกบิลใหม่'), 900);
check('ออกบิลใหม่ clears it', !$('.stale'));

await api('PUT','/settings',{water_min_units:1, water_min_amount:18});
await openBill();
check('minimum back on: the banner appears again (the reported bug)',
  !!$('.stale') && $('.stale').textContent.includes('ค่าน้ำ'),
  $('.stale') ? $('.stale').textContent : 'no banner');
await click(byText('.stale .btn', 'ออกบิลใหม่'), 900);
w = await waterDetail();
check('and the reissued bill carries the minimum again',
  !$('.stale') && w.amount === 216 && w.detail.includes('18 บาท สำหรับ 1 หน่วยแรก'), JSON.stringify(w));

section('a figure typed on ตั้งค่า and left straight away is still saved');
await api('PUT','/settings',{water_rate:18, water_min_units:0, water_min_amount:18});
await remount();
await nav('ตั้งค่า');
const waterCard = $$('.setcard').find(c => c.querySelector('h2') && c.querySelector('h2').textContent.trim() === 'ค่าน้ำ');
await type($('input.num', waterCard), '1', 30);   // well inside the 0.4 s wait
await nav('บิล');
await settle(300);
const saved = (await api('GET','/settings')).data;
check('the minimum units reached the server', Number(saved.water_min_units) === 1,
  JSON.stringify(saved.water_min_units));

section("a room that used 0 units, with the month's minimum switch on and off");
const r0 = (await api('GET', `/readings?period=${period}`)).data.find(r => r.unit_id === u101.id);
await api('PUT', `/readings/${r0.reading_id}`, { water_curr: r0.water_prev });
let pv0 = (await api('GET', `/bills/preview/${leaseId}/${period}`)).data;
check('switch on: 0 units comes to the 18-baht minimum', pv0.water_amount === 18, JSON.stringify(pv0.water_amount));
await api('PUT', `/settings/period/${period}`, { apply_minimum: false });
pv0 = (await api('GET', `/bills/preview/${leaseId}/${period}`)).data;
check('switch off: 0 units comes to 0, whatever ตั้งค่า says', pv0.water_amount === 0, JSON.stringify(pv0.water_amount));
await api('PUT', `/settings/period/${period}`, { apply_minimum: true });
await api('PUT', `/readings/${r0.reading_id}`, { water_curr: r0.water_curr });

done();
