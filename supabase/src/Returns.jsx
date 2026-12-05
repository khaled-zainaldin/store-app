import { useEffect, useState } from 'react'
import { supabase } from './lib/supabase'
import ReturnPanel from './ReturnPanel.jsx'

const fmtDate = d => new Date(d).toLocaleString('ar-u-nu-latn', { dateStyle: 'medium', timeStyle: 'short' })

export default function Returns({ onLogout }) {
  const [q, setQ] = useState('')
  const [sales, setSales] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const [tick, setTick] = useState(0)

  // بدون كتابة: آخر فواتير 3 أيام. وبالكتابة: اسم الزبون أو هاتفه أو تاريخ الفاتورة (مثل 2026-11-28) أو قيمتها
  useEffect(() => {
    let cancelled = false
    setLoading(true)
    const h = setTimeout(async () => {
      const { data, error } = await supabase.rpc('find_sales_for_return', { q: q.trim() })
      if (cancelled) return
      setLoading(false)
      if (error) return setError('تعذر البحث. تأكد من اتصال الإنترنت ومن تحديث قاعدة البيانات.')
      setError(''); setSales(data || [])
    }, q.trim() ? 350 : 0)
    return () => { cancelled = true; clearTimeout(h) }
  }, [q, tick])

  const linesOf = s => s.items.map(i => ({ product_id: i.product_id, name: i.name, price: i.price, left: Number(i.sold) - Number(i.returned) })).filter(i => i.left > 0)

  return (
    <div className="app">
      <header>
        <strong>إرجاع وتبديل منتجات</strong>
        <button className="link" onClick={onLogout}>خروج</button>
      </header>

      <input className="search" placeholder="ابحث باسم الزبون أو هاتفه أو تاريخ الفاتورة (2026-11-28) أو قيمتها" value={q}
        onChange={e => { setQ(e.target.value); setDone('') }} />
      <p className="sub">{q.trim().length < 2 ? 'تظهر آخر فواتير 3 أيام. اكتب للبحث في فواتير أقدم.' : 'نتائج البحث:'}</p>
      {done && <p className="notice">{done}</p>}
      {error && <p className="error">{error}</p>}
      {loading && <p className="empty">جارٍ البحث…</p>}
      {!loading && !error && !sales.length && <p className="empty">لا توجد فواتير مطابقة.</p>}

      <section className="cart">
        {sales.map(s => (
          <details key={s.id} className="order">
            <summary>
              <span>{s.customer_name}{s.customer_phone ? ` · ${s.customer_phone}` : ''} · {fmtDate(s.created_at)}{s.exchange_of ? ' · تبديل' : ''}</span>
              <b>{Number(s.total).toFixed(2)} ₪</b>
            </summary>
            {s.items.map(i => <p key={i.product_id}>{i.name} × {Number(i.sold)}{Number(i.returned) > 0 ? ` (مرتجع ${Number(i.returned)})` : ''}</p>)}
            <ReturnPanel key={s.id + ':' + s.items.map(i => i.returned).join(',')} saleId={s.id} lines={linesOf(s)}
              onDone={msg => { setDone(msg); setTick(t => t + 1) }} />
          </details>
        ))}
      </section>
    </div>
  )
}
