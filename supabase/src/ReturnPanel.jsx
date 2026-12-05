import { useEffect, useState } from 'react'
import { supabase } from './lib/supabase'
import { fetchAll } from './lib/fetchAll'

const METHODS = [['cash', 'نقداً'], ['jawwal_pay', 'جوال بي'], ['bank_of_palestine', 'بنك فلسطين'], ['palpay', 'بال باي']]
const num = v => Number(v) || 0
const money = v => num(v).toFixed(2)

// إرجاع منتجات من فاتورة، أو تبديلها بمنتجات أخرى (يستعمله الموظف والمدير)
// lines: [{ product_id, name, price, left }]  حيث left = الكمية المتاحة للإرجاع
export default function ReturnPanel({ saleId, lines, isAdmin = false, onDone }) {
  const [qty, setQty] = useState({})
  const [note, setNote] = useState('')
  const [exch, setExch] = useState(false)
  const [method, setMethod] = useState('cash')
  const [cart, setCart] = useState({})
  const [q, setQ] = useState('')
  const [products, setProducts] = useState(null)
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')

  useEffect(() => {
    if (!exch || products) return
    fetchAll(() => supabase.from('products_seller').select('id,code,name,price,stock').order('name').order('id'))
      .then(setProducts).catch(() => setErr('تعذر تحميل المنتجات. تأكد من الاتصال.'))
  }, [exch])

  const t = q.trim().toLowerCase()
  const results = !t || !products ? [] : products.filter(p =>
    p.code.toLowerCase() === t || p.name.toLowerCase().includes(t) || p.code.toLowerCase().includes(t)).slice(0, 6)

  const retItems = lines.map(i => ({ product_id: i.product_id, qty: num(qty[i.product_id]) })).filter(i => i.qty > 0)
  const refund = lines.reduce((s, i) => s + num(qty[i.product_id]) * num(i.price), 0)
  const newList = Object.values(cart)
  const newTotal = newList.reduce((s, i) => s + num(i.qty) * num(i.price), 0)
  const diff = newTotal - refund

  const addNew = p => {
    const have = num(p.stock), inCart = cart[p.id]?.qty || 0
    if (have <= 0) return setErr(`«${p.name}» نفدت كميته، لا يمكن تبديله حتى يتم تجديد الكمية.`)
    if (inCart + 1 > have) return setErr(isAdmin ? `المتوفر من «${p.name}» ${have} فقط.` : `الكمية المطلوبة من «${p.name}» أكبر من المتوفر.`)
    setErr(''); setQ('')
    setCart(c => ({ ...c, [p.id]: c[p.id] ? { ...c[p.id], qty: c[p.id].qty + 1 } : { id: p.id, name: p.name, price: p.price, stock: have, qty: 1 } }))
  }
  const setNewQty = (id, v) => setCart(c => {
    const n = { ...c }, it = n[id]
    if (v <= 0) { delete n[id]; return n }
    if (v > it.stock) { setErr(isAdmin ? `المتوفر من «${it.name}» ${it.stock} فقط.` : `الكمية المطلوبة من «${it.name}» أكبر من المتوفر.`); v = it.stock }
    n[id] = { ...it, qty: v }
    return n
  })
  const setNewPrice = (id, v) => setCart(c => ({ ...c, [id]: { ...c[id], price: v === '' ? '' : Number(v) } }))

  async function submit() {
    if (saving) return
    if (!retItems.length) return setErr('اختر الكمية المرتجعة من الأصناف أعلاه.')
    if (exch && !newList.length) return setErr('أضف المنتج البديل، أو ألغِ خيار التبديل.')
    if (exch && newList.some(i => i.price === '')) return setErr('اكتب سعر كل منتج بديل.')
    setSaving(true); setErr('')
    const { data, error } = exch
      ? await supabase.rpc('submit_exchange', { payload: {
          sale_id: saleId, note, payment_method: method, return_items: retItems,
          new_items: newList.map(i => ({ product_id: i.id, qty: i.qty, price: num(i.price) }))
        } })
      : await supabase.rpc('submit_return', { payload: { sale_id: saleId, note, items: retItems } })
    setSaving(false)
    if (error) return setErr(error.message || 'تعذر التنفيذ. تأكد من الاتصال وحاول مرة ثانية.')
    if (exch) {
      const d = num(data?.difference)
      onDone(`تم التبديل. المرتجع ${money(data?.refund)} ₪، والمنتجات الجديدة ${money(data?.new_total)} ₪` +
        (d > 0.005 ? ` — على الزبون أن يدفع ${money(d)} ₪` : d < -0.005 ? ` — يُرد للزبون ${money(-d)} ₪` : ' — بدون فرق'))
    } else {
      onDone(`تم تسجيل المرتجع، قيمة الإرجاع ${money(data?.total ?? refund)} ₪`)
    }
  }

  if (!lines.length) return <p>كل أصناف هذه الفاتورة مرتجعة بالكامل.</p>
  return (
    <div className="panel">
      <b>الأصناف المرتجعة</b>
      {lines.map(i => (
        <label key={i.product_id} className="row2">
          <span>{i.name} (المتاح للإرجاع {i.left} بسعر {money(i.price)})</span>
          <input className="qtyin" type="number" min="0" max={i.left} step="any" placeholder="0" value={qty[i.product_id] || ''}
            onChange={e => setQty({ ...qty, [i.product_id]: Math.min(i.left, Math.max(0, Number(e.target.value))) || '' })} />
        </label>
      ))}
      <input placeholder="سبب الإرجاع (اختياري)" value={note} onChange={e => setNote(e.target.value)} />
      <div className="row2"><span>قيمة المرتجع</span><b>{money(refund)} ₪</b></div>

      <label className="row2">
        <span>تبديل بمنتج آخر (بدل إرجاع المبلغ)</span>
        <input type="checkbox" className="chk" checked={exch} onChange={e => { setExch(e.target.checked); setErr('') }} />
      </label>

      {exch && <>
        <b>المنتجات البديلة</b>
        <input placeholder={products ? 'ابحث بالكود أو اسم المنتج' : 'جارٍ تحميل المنتجات…'} value={q} onChange={e => setQ(e.target.value)} />
        {results.map(p => (
          <button key={p.id} type="button" className="result" style={{ opacity: num(p.stock) <= 0 ? 0.5 : 1 }} onClick={() => addNew(p)}>
            <span>{p.name} <small>{p.code}</small></span>
            <span>{money(p.price)} ₪{num(p.stock) <= 0 ? ' · نفدت' : isAdmin ? ` · متوفر ${num(p.stock)}` : ''}</span>
          </button>
        ))}
        {newList.map(i => (
          <div key={i.id} className="row2">
            <span>{i.name}</span>
            <div className="qty">
              <button type="button" onClick={() => setNewQty(i.id, i.qty - 1)}>−</button>
              <b>{i.qty}</b>
              <button type="button" onClick={() => setNewQty(i.id, i.qty + 1)}>+</button>
            </div>
            <input className="qtyin" type="number" min="0" step="0.01" aria-label="سعر البيع" value={i.price} onChange={e => setNewPrice(i.id, e.target.value)} />
          </div>
        ))}
        <label><small className="sub">طريقة الدفع للمنتجات الجديدة</small>
          <select value={method} onChange={e => setMethod(e.target.value)}>
            {METHODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select></label>
        <div className="row2"><span>قيمة المنتجات الجديدة</span><b>{money(newTotal)} ₪</b></div>
        <div className="row2">
          <span><b>{diff > 0.005 ? 'على الزبون أن يدفع' : diff < -0.005 ? 'يُرد للزبون' : 'الفرق'}</b></span>
          <b className={diff > 0.005 ? 'pos' : diff < -0.005 ? 'neg' : ''}>{money(Math.abs(diff))} ₪</b>
        </div>
      </>}

      {err && <p className="error">{err}</p>}
      <button className="primary" disabled={saving} onClick={submit}>
        {saving ? 'جارٍ الحفظ…' : exch ? 'تأكيد التبديل' : 'تأكيد الإرجاع'}
      </button>
    </div>
  )
}
