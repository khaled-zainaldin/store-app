import { useEffect, useState } from 'react'
import { supabase } from './lib/supabase'
import { fmt, weekStart, addDays } from './lib/dates'

const NEXT = { undefined: 'present', present: 'absent', absent: null }
const MARK = { present: '✔', absent: '✖' }
const m2 = v => Number(v || 0).toFixed(2)

export default function Workers() {
  const [start, setStart] = useState(weekStart(new Date()))
  const [workers, setWorkers] = useState([])
  const [att, setAtt] = useState([])
  const [adv, setAdv] = useState([])
  const [bon, setBon] = useState([])
  const [notes, setNotes] = useState([])
  const [hist, setHist] = useState([])
  const [newSal, setNewSal] = useState({})
  const [effSel, setEffSel] = useState({})
  const [salNote, setSalNote] = useState({})
  const [setupErr, setSetupErr] = useState(false)
  const [msg, setMsg] = useState({ type: '', text: '' })
  const [showStopped, setShowStopped] = useState(false)
  const [nw, setNw] = useState({ name: '', weekly_salary: '', phone: '' })
  const [amt, setAmt] = useState({})
  const [bamt, setBamt] = useState({})
  const [phones, setPhones] = useState({})
  const [nnote, setNnote] = useState({})

  const days = [0, 1, 2, 3, 4, 5].map(i => addDays(start, i)) // السبت إلى الخميس
  const from = fmt(days[0]), to = fmt(days[5])
  const weekDone = fmt(new Date()) > to // انتهى الأسبوع (من يوم الجمعة)

  async function load() {
    const [w, a, d, b, n, h] = await Promise.all([
      supabase.from('workers').select('*').order('name'),
      supabase.from('attendance').select('*').gte('day', from).lte('day', to),
      supabase.from('advances').select('*').gte('day', from).lte('day', to).order('day'),
      supabase.from('worker_bonuses').select('*').gte('day', from).lte('day', to).order('day'),
      supabase.from('worker_notes').select('*').order('created_at', { ascending: false }).limit(300),
      supabase.from('worker_salary_history').select('*').order('effective_from', { ascending: false })
    ])
    setWorkers(w.data || []); setAtt(a.data || []); setAdv(d.data || [])
    setBon(b.data || []); setNotes(n.data || []); setHist(h.data || [])
    setSetupErr(!!(w.error || b.error || n.error || h.error))
  }
  useEffect(() => { load() }, [from])

  const say = (type, text) => { setMsg({ type, text }); setTimeout(() => setMsg({ type: '', text: '' }), 6000) }

  // العامل الموقوف (المؤرشف) لا يُحتسب راتبه: لا في هذا الأسبوع ولا بعده.
  // ويبقى محسوباً فقط الأسابيع التي انتهت قبل تاريخ إيقافه.
  const counts = w => w.active !== false || (w.stopped_at && to < w.stopped_at)
  const visible = workers.filter(w => counts(w) || showStopped)

  // الراتب الساري في الأسبوع المعروض (حسب سجل التعديلات)، وإلا الراتب الحالي
  const salaryOf = w => {
    const r = hist.filter(h => h.worker_id === w.id && h.effective_from <= from)
      .sort((a, b) => b.effective_from.localeCompare(a.effective_from))[0]
    return Number(r ? r.weekly_salary : w.weekly_salary)
  }

  const calc = w => {
    const absent = att.filter(a => a.worker_id === w.id && a.status === 'absent').length
    const present = att.filter(a => a.worker_id === w.id && a.status === 'present').length
    const salary = salaryOf(w)
    const daily = salary / 6
    const advTotal = adv.filter(a => a.worker_id === w.id).reduce((s, a) => s + Number(a.amount), 0)
    const bonTotal = bon.filter(b => b.worker_id === w.id).reduce((s, b) => s + Number(b.amount), 0)
    const ded = absent * daily
    const earned = salary - ded + bonTotal // المستحق: هو الذي يُخصم من الأرباح
    return { absent, present, ded, advTotal, bonTotal, earned, net: earned - advTotal }
  }
  const weekEarned = visible.filter(counts).reduce((s, w) => s + calc(w).earned, 0)
  const weekAdv = visible.filter(counts).reduce((s, w) => s + calc(w).advTotal, 0)
  const weekNet = visible.filter(counts).reduce((s, w) => s + calc(w).net, 0)

  async function addWorker(e) {
    e.preventDefault()
    const { error } = await supabase.from('workers').insert({
      name: nw.name.trim(), weekly_salary: Number(nw.weekly_salary), phone: nw.phone.trim() || null, started_on: fmt(new Date())
    })
    if (error) return say('error', `تعذر إضافة العامل: ${error.message || ''} (تأكد من تشغيل ملف store_full_setup.sql)`)
    setNw({ name: '', weekly_salary: '', phone: '' }); load()
  }
  async function toggle(w, day) {
    const cur = att.find(a => a.worker_id === w.id && a.day === day)?.status
    const next = NEXT[cur]
    if (next) await supabase.from('attendance').upsert({ worker_id: w.id, day, status: next }, { onConflict: 'worker_id,day' })
    else await supabase.from('attendance').delete().eq('worker_id', w.id).eq('day', day)
    load()
  }
  async function addAdvance(w) {
    const a = Number(amt[w.id])
    if (!a) return
    const { error } = await supabase.from('advances').insert({ worker_id: w.id, amount: a, day: fmt(new Date()) })
    if (error) return say('error', 'تعذر تسجيل السلفة.')
    setAmt({ ...amt, [w.id]: '' }); load()
  }
  const delAdv = async id => { await supabase.from('advances').delete().eq('id', id); load() }
  async function addBonus(w) {
    const a = Number(bamt[w.id])
    if (!(a > 0)) return
    const { error } = await supabase.from('worker_bonuses').insert({ worker_id: w.id, amount: a, day: fmt(new Date()) })
    if (error) return say('error', `تعذر إضافة البونص: ${error.message || ''} (شغّل ملف store_full_setup.sql)`)
    setBamt({ ...bamt, [w.id]: '' }); load()
  }
  const delBonus = async id => { await supabase.from('worker_bonuses').delete().eq('id', id); load() }

  async function savePhone(w) {
    const { error } = await supabase.from('workers').update({ phone: (phones[w.id] ?? w.phone ?? '').trim() || null }).eq('id', w.id)
    if (error) return say('error', 'تعذر حفظ الرقم.')
    say('ok', 'تم حفظ رقم العامل'); load()
  }
  async function addNote(w) {
    const t = (nnote[w.id] || '').trim()
    if (!t) return
    const { error } = await supabase.from('worker_notes').insert({ worker_id: w.id, note: t, day: fmt(new Date()) })
    if (error) return say('error', 'تعذر حفظ الملاحظة. تأكد من تشغيل ملف store_full_setup.sql.')
    setNnote({ ...nnote, [w.id]: '' }); load()
  }
  async function delNote(id) {
    if (!confirm('حذف هذه الملاحظة؟')) return
    await supabase.from('worker_notes').delete().eq('id', id); load()
  }

  async function saveSalary(w) {
    const raw = newSal[w.id]
    if (raw === undefined || raw === '' || !(Number(raw) >= 0)) return say('error', 'اكتب الراتب الجديد.')
    const v = Number(raw), cur = salaryOf(w)
    if (v === cur) return say('error', 'الراتب الجديد مثل الحالي.')
    const eff = effSel[w.id] === 'next' ? fmt(addDays(start, 7)) : from
    const past = eff < fmt(weekStart(new Date()))
    if (!confirm(`تعديل راتب «${w.name}» من ${m2(cur)} إلى ${m2(v)} (${v > cur ? 'زيادة' : 'نقصان'} ${m2(Math.abs(v - cur))} ₪ أسبوعياً).\nيسري من الأسبوع الذي يبدأ ${eff}.` +
      (past ? '\n\nتنبيه: هذا أسبوع سابق، وسيتغيّر حساب الرواتب المنتهية من هذا التاريخ فصاعداً.' : '\n\nالأسابيع السابقة لا تتأثر.') + '\n\nمتابعة؟')) return
    const { error } = await supabase.rpc('set_worker_salary', { p_worker: w.id, p_salary: v, p_from: eff, p_note: (salNote[w.id] || '').trim() || null })
    if (error) return say('error', `تعذر تعديل الراتب: ${error.message || ''} (تأكد من تشغيل ملف store_full_setup.sql)`)
    setNewSal({ ...newSal, [w.id]: '' }); setSalNote({ ...salNote, [w.id]: '' })
    say('ok', `تم تعديل راتب ${w.name} إلى ${m2(v)} ₪ ابتداءً من ${eff}`); load()
  }
  async function delSalary(h) {
    if (!confirm('حذف هذا التعديل؟ سيرجع الراتب إلى ما قبله ويتغيّر حساب الأسابيع من تاريخه.')) return
    const { error } = await supabase.rpc('delete_salary_change', { p_id: h.id })
    if (error) return say('error', error.message || 'تعذر الحذف.')
    load()
  }

  async function stopWorker(w) {
    if (!confirm(`تحذير: سيتم إيقاف العامل «${w.name}» ويختفي من القائمة.\nلن يُحتسب راتبه من هذا الأسبوع فما بعد، وتبقى الأسابيع المنتهية قبل اليوم محسوبة في الأرباح.\nسجلاته (الحضور والسلف والبونص) تبقى محفوظة، ويمكنك إعادة تفعيله لاحقاً.\n\nهل أنت متأكد؟`)) return
    const { error } = await supabase.from('workers').update({ active: false, stopped_at: fmt(new Date()) }).eq('id', w.id)
    if (error) return say('error', 'تعذر إيقاف العامل. تأكد من تشغيل ملف store_full_setup.sql.')
    say('ok', `تم إيقاف ${w.name}`); load()
  }
  async function reactivate(w) {
    const { error } = await supabase.from('workers').update({ active: true, stopped_at: null }).eq('id', w.id)
    if (error) return say('error', 'تعذر إعادة التفعيل.')
    load()
  }

  return (
    <div className="app">
      <h2>العمال</h2>
      <div className="row2">
        <button className="link" onClick={() => setStart(addDays(start, -7))}>→ الأسبوع السابق</button>
        <b>{from} إلى {to}</b>
        <button className="link" onClick={() => setStart(addDays(start, 7))}>الأسبوع التالي ←</button>
      </div>
      {setupErr && <p className="error">تعذر تحميل بعض بيانات العمال (البونص أو الملاحظات). شغّل ملف store_full_setup.sql كاملاً في Supabase.</p>}
      {msg.text && <p className={msg.type === 'error' ? 'error' : 'notice'}>{msg.text}</p>}
      <p className="empty">الدوام 6 أيام من السبت إلى الخميس. اضغط على اليوم لتبديله: حاضر ✔ ثم غائب ✖ ثم فارغ.</p>

      <section className="card"><h3>رواتب هذا الأسبوع</h3>
        <div className="row2"><span>المستحق (يُخصم من الأرباح)</span><b>{m2(weekEarned)} ₪</b></div>
        <div className="row2"><span>السلف</span><b>{m2(weekAdv)} ₪</b></div>
        <div className="row2"><span>صافي التسليم بعد السلف</span><b>{m2(weekNet)} ₪</b></div>
        <p className="sub">
          {weekDone
            ? 'انتهى هذا الأسبوع، وتم خصم رواتبه من الأرباح تلقائياً. أي تعديل على الحضور أو السلف أو البونص يتحدّث في الأرباح مباشرة.'
            : 'تُخصم هذه الرواتب من الأرباح تلقائياً عند انتهاء الأسبوع (من يوم الجمعة)، ولا حاجة لإغلاق يدوي. يمكنك تعديل الحضور والسلف والبونص في أي وقت.'}
        </p>
      </section>

      {visible.map(w => {
        const v = calc(w)
        const isStopped = w.active === false
        const mine = adv.filter(a => a.worker_id === w.id)
        const myBon = bon.filter(b => b.worker_id === w.id)
        const myNotes = notes.filter(n => n.worker_id === w.id)
        return (
          <section key={w.id} className={'cart worker' + (isStopped ? ' stopped' : '')}>
            <div className="row2">
              <b>{w.name} {isStopped && <small className="sub">{counts(w) ? '(موقوف)' : '(موقوف — لا يُحتسب راتبه)'}</small>}</b>
              <small>راتب أسبوعي {m2(salaryOf(w))}</small>
            </div>

            <div className="row2">
              <input type="tel" inputMode="tel" placeholder="رقم هاتف العامل" value={phones[w.id] ?? w.phone ?? ''}
                onChange={e => setPhones({ ...phones, [w.id]: e.target.value })} />
              <button className="primary" onClick={() => savePhone(w)}>حفظ الرقم</button>
            </div>
            {w.phone && <p className="adv"><a href={`tel:${w.phone}`}>اتصال بالعامل: {w.phone}</a></p>}

            <details>
              <summary>تعديل الراتب (زيادة / نقصان)</summary>
              <div className="panel">
                <small className="sub">الراتب الأسبوعي الحالي في هذا الأسبوع: {m2(salaryOf(w))} ₪</small>
                <input type="number" min="0" step="0.01" placeholder="الراتب الأسبوعي الجديد" value={newSal[w.id] ?? ''}
                  onChange={e => setNewSal({ ...newSal, [w.id]: e.target.value })} />
                {newSal[w.id] !== undefined && newSal[w.id] !== '' && Number(newSal[w.id]) !== salaryOf(w) && (
                  <small className={Number(newSal[w.id]) > salaryOf(w) ? 'pos' : 'neg'}>
                    {Number(newSal[w.id]) > salaryOf(w) ? 'زيادة' : 'نقصان'} {m2(Math.abs(Number(newSal[w.id]) - salaryOf(w)))} ₪ أسبوعياً
                  </small>
                )}
                <label><small className="sub">يسري من</small>
                  <select value={effSel[w.id] || 'cur'} onChange={e => setEffSel({ ...effSel, [w.id]: e.target.value })}>
                    <option value="cur">الأسبوع المعروض ({from})</option>
                    <option value="next">الأسبوع التالي ({fmt(addDays(start, 7))})</option>
                  </select></label>
                <input placeholder="ملاحظة (اختياري)" value={salNote[w.id] || ''} onChange={e => setSalNote({ ...salNote, [w.id]: e.target.value })} />
                <button className="primary" onClick={() => saveSalary(w)}>حفظ الراتب الجديد</button>
                {hist.filter(h => h.worker_id === w.id).map(h => (
                  <p key={h.id} className="adv">
                    {h.effective_from === '2000-01-01' ? 'الراتب الأصلي' : `يسري من ${h.effective_from}`}: {m2(h.weekly_salary)}{h.note && h.effective_from !== '2000-01-01' ? ` — ${h.note}` : ''}
                    {h.effective_from !== '2000-01-01' && <> <button className="link" onClick={() => delSalary(h)}>حذف</button></>}
                  </p>
                ))}
                <small className="sub">التعديل لا يغيّر الأسابيع السابقة، إلا إذا اخترت أسبوعاً سابقاً.</small>
              </div>
            </details>

            <div className="week">
              {days.map(d => {
                const k = fmt(d), st = att.find(a => a.worker_id === w.id && a.day === k)?.status
                return <button key={k} className={'day ' + (st || '')} onClick={() => toggle(w, k)}>
                  <small>{d.toLocaleDateString('ar', { weekday: 'short' })}</small>{MARK[st] || '·'}
                </button>
              })}
            </div>

            <div className="row2">
              <input type="number" min="0" placeholder="مبلغ سلفة" value={amt[w.id] || ''} onChange={e => setAmt({ ...amt, [w.id]: e.target.value })} />
              <button className="primary" onClick={() => addAdvance(w)}>تسجيل سلفة</button>
            </div>
            {mine.map(a => <p key={a.id} className="adv">{a.day}: {m2(a.amount)} <button className="link" onClick={() => delAdv(a.id)}>حذف</button></p>)}

            <div className="row2">
              <input type="number" min="0" step="0.01" placeholder="مبلغ بونص (إضافة للراتب)" value={bamt[w.id] || ''} onChange={e => setBamt({ ...bamt, [w.id]: e.target.value })} />
              <button className="primary" onClick={() => addBonus(w)}>إضافة بونص</button>
            </div>
            {myBon.map(b => <p key={b.id} className="adv pos">بونص {b.day}: +{m2(b.amount)} <button className="link" onClick={() => delBonus(b.id)}>حذف</button></p>)}

            <div className="stats">
              <div><small>الراتب الأسبوعي</small><b>{m2(salaryOf(w))}</b></div>
              <div><small>حضور / غياب</small><b>{v.present} / {v.absent}</b></div>
              <div><small>خصم الغياب</small><b>{m2(v.ded)}</b></div>
              <div><small>السلف</small><b>{m2(v.advTotal)}</b></div>
              <div><small>البونص</small><b className="pos">{m2(v.bonTotal)}</b></div>
              <div><small>المستحق (يُخصم من الأرباح)</small><b>{m2(v.earned)}</b></div>
              <div><small>صافي التسليم (بعد السلف)</small><b>{m2(v.net)}</b></div>
            </div>

            <details>
              <summary>ملاحظات ({myNotes.length})</summary>
              <div className="panel">
                <textarea rows="2" placeholder="اكتب ملاحظة عن العامل" value={nnote[w.id] || ''} onChange={e => setNnote({ ...nnote, [w.id]: e.target.value })} />
                <button className="primary" onClick={() => addNote(w)}>إضافة ملاحظة</button>
                {myNotes.map(n => <p key={n.id} className="adv">{n.day}: {n.note} <button className="link" onClick={() => delNote(n.id)}>حذف</button></p>)}
              </div>
            </details>

            {isStopped
              ? <button className="link" onClick={() => reactivate(w)}>إعادة تفعيل العامل</button>
              : <button className="link neg" onClick={() => stopWorker(w)}>إيقاف العامل (استقالة)</button>}
          </section>
        )
      })}
      {!visible.length && <p className="empty">لا يوجد عمال.</p>}

      <button className="link" onClick={() => setShowStopped(!showStopped)}>{showStopped ? 'إخفاء العمال الموقوفين' : 'إظهار العمال الموقوفين'}</button>

      <form className="meta" onSubmit={addWorker}>
        <input placeholder="اسم عامل جديد" required value={nw.name} onChange={e => setNw({ ...nw, name: e.target.value })} />
        <input placeholder="الراتب الأسبوعي" type="number" min="0" required value={nw.weekly_salary} onChange={e => setNw({ ...nw, weekly_salary: e.target.value })} />
        <input placeholder="رقم الهاتف (اختياري)" type="tel" inputMode="tel" value={nw.phone} onChange={e => setNw({ ...nw, phone: e.target.value })} />
        <button className="primary">إضافة عامل</button>
      </form>
    </div>
  )
}
