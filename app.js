/* Aplicación de gestión: Supabase Auth + CRUD + importación transaccional por lotes. */
(() => {
  'use strict';
  const SUPABASE_URL = 'https://xaxqlvzwhnoidvhafgcz.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_4jUd6PuWwPSGBQGQ9j5ZJg_BIoZ53oy';
  const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
  const $ = id => document.getElementById(id);
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const money = n => Number(n || 0).toLocaleString('es-PE',{minimumFractionDigits:2,maximumFractionDigits:2});
  const state = { user:null, admin:false, restaurants:[], statuses:[], products:[], categories:[], orders:[] };
  const notify = (msg, type='info') => { if (typeof showToast === 'function') showToast(msg,type); else alert(msg); };
  const fail = (error) => { console.error(error); notify(error?.message || 'Ocurrió un error inesperado.','warning'); };
  const toggle = (id, yes) => $(id).classList.toggle('hidden', !yes);

  async function refreshAuth() {
    const {data:{session},error} = await db.auth.getSession(); if(error) throw error;
    state.user = session?.user || null;
    if (!state.user) { toggle('auth-gate',true); $('db-session-label').textContent='Sesión no iniciada'; return; }
    const {data:admin,error:adminError} = await db.from('administradores').select('user_id,nombre').eq('user_id',state.user.id).maybeSingle();
    if (adminError) throw adminError;
    state.admin = !!admin;
    if (!state.admin) {
      toggle('auth-gate',true);
      $('auth-message').textContent='Tu cuenta existe, pero todavía no está autorizada como administradora.';
      $('admin-sql').textContent=`insert into public.administradores (user_id, nombre) values ('${state.user.id}', 'Administrador') on conflict (user_id) do nothing;`;
      toggle('admin-bootstrap',true);
      return;
    }
    toggle('auth-gate',false);
    $('db-session-label').textContent=`Conectado como ${state.user.email} · rol administrador · PostgreSQL protegido por RLS`;
    await loadAll();
  }

  async function ensureDefaultRestaurant() {
    const {data:found,error}=await db.from('restaurantes').select('id').is('eliminado_en',null).limit(1); if(error)throw error; if(found?.length)return;
    let {data:city,error:ce}=await db.from('ciudades').select('id').eq('nombre','Sin ciudad').maybeSingle(); if(ce)throw ce; if(!city){const r=await db.from('ciudades').insert({nombre:'Sin ciudad'}).select('id').single();if(r.error)throw r.error;city=r.data;}
    let {data:zone,error:ze}=await db.from('subzonas').select('id').eq('ciudad_id',city.id).eq('nombre','General').maybeSingle();if(ze)throw ze;if(!zone){const r=await db.from('subzonas').insert({ciudad_id:city.id,nombre:'General'}).select('id').single();if(r.error)throw r.error;zone=r.data;}
    const {error:re}=await db.from('restaurantes').insert({codigo_externo:'REST-PRINCIPAL',nombre:'Restaurante principal',subzona_id:zone.id});if(re)throw re;
  }
  async function loadAll() {
    await ensureDefaultRestaurant();
    const jobs = await Promise.all([
      db.from('restaurantes').select('id,nombre').is('eliminado_en',null).order('nombre'),
      db.from('estados_pedido').select('id,codigo,nombre,es_entregado').order('id'),
      db.from('productos').select('id,nombre,categoria_id,precio_referencia,activo,categoria:categorias(nombre)').is('eliminado_en',null).order('nombre'),
      db.from('categorias').select('id,nombre').is('eliminado_en',null).order('nombre'),
      db.from('pedidos').select('id,codigo_externo,fecha_pedido,total,estado:estados_pedido(nombre),restaurante:restaurantes(nombre)').is('eliminado_en',null).order('fecha_pedido',{ascending:false}).limit(100),
      db.from('lotes_importacion').select('id,nombre_archivo,filas_leidas,filas_insertadas,filas_duplicadas,filas_descartadas,estado,creado_en').order('creado_en',{ascending:false}).limit(10)
    ]);
    for (const j of jobs) if (j.error) throw j.error;
    [state.restaurants,state.statuses,state.products,state.categories,state.orders] = jobs.slice(0,5).map(j=>j.data||[]);
    fillSelect('order-restaurant',state.restaurants,'id','nombre'); fillSelect('order-status',state.statuses,'id','nombre'); fillSelect('product-category',state.categories,'id','nombre');
    renderOrders(); renderProducts(); renderImports(jobs[5].data||[]);
    await refreshDashboard();
  }
  function fillSelect(id, rows, key, label) { const el=$(id); const old=el.value; el.innerHTML=rows.map(r=>`<option value="${r[key]}">${esc(r[label])}</option>`).join(''); if(rows.some(r=>String(r[key])===old)) el.value=old; }
  function renderOrders() {
    $('orders-tbody').innerHTML = state.orders.length ? state.orders.map(o=>`<tr class="border-b border-slate-100 dark:border-slate-800"><td class="py-2 font-semibold">${esc(o.codigo_externo||'#'+o.id)}</td><td>${new Date(o.fecha_pedido).toLocaleDateString('es-PE')}</td><td>${esc(o.restaurante?.nombre||'—')}</td><td>${money(o.total)}</td><td class="whitespace-nowrap"><button data-edit-order="${o.id}" class="text-blue-600 font-bold mr-2">Editar</button><button data-delete-order="${o.id}" class="text-rose-600 font-bold">Eliminar</button></td></tr>`).join('') : '<tr><td colspan="5" class="py-4 text-slate-500">No hay pedidos registrados. Importa un archivo o crea el primero.</td></tr>';
  }
  function renderProducts() {
    $('products-tbody').innerHTML = state.products.length ? state.products.map(p=>`<tr class="border-b border-slate-100 dark:border-slate-800"><td class="py-2 font-semibold">${esc(p.nombre)}</td><td>${esc(p.categoria?.nombre||'—')}</td><td>${p.precio_referencia==null?'—':money(p.precio_referencia)}</td><td class="whitespace-nowrap"><button data-edit-product="${p.id}" class="text-blue-600 font-bold mr-2">Editar</button><button data-delete-product="${p.id}" class="text-rose-600 font-bold">Eliminar</button></td></tr>`).join('') : '<tr><td colspan="4" class="py-4 text-slate-500">No hay productos registrados.</td></tr>';
  }
  function renderImports(rows) { $('imports-list').innerHTML = rows.length ? rows.map(r=>`<div class="flex flex-wrap justify-between gap-2 py-2 border-b border-slate-100 dark:border-slate-800"><span><strong>${esc(r.nombre_archivo)}</strong> · ${new Date(r.creado_en).toLocaleString('es-PE')}</span><span>${r.filas_insertadas} insertadas · ${r.filas_duplicadas} duplicadas · ${r.filas_descartadas} descartadas</span></div>`).join('') : 'Aún no se han realizado importaciones.'; }

  async function refreshDashboard() {
    const {data,error}=await db.rpc('dashboard_metricas'); if(error) throw error;
    const m=data||{}, s=m.resumen||{};
    const appState=window.appState;
    if (!Number(s.pedidos||0)) {
      $('data-source-badge').textContent='Supabase conectado · Sin pedidos importados';
      appState.historicalWeeks=[]; appState.topProducts=[]; appState.crossSell=[]; appState.dayOfWeek=[]; appState.hourlyDistribution=[];
      appState.summary.totalRecords=0; appState.summary.validDates=0; appState.summary.deliveredOrders=0; appState.summary.deliveryRate=0; appState.summary.weeklyAvg=0; appState.summary.weeklyMedian=0; appState.summary.weeklyMin=0; appState.summary.weeklyMax=0; appState.summary.avgTicket=0; appState.summary.totalRevenueM=0; appState.summary.totalUnitsSold=0; appState.summary.totalProducts=0; appState.summary.starProduct={name:'Sin datos',units:0,sharePct:0,ordersCount:0,singleUnitOrders:0};
      $('kpi-total-orders').textContent='0'; $('kpi-total-sub').textContent='Importa el archivo original para activar los indicadores.'; $('kpi-weekly-avg').textContent='0'; $('kpi-weekly-sub').textContent='Sin semanas históricas.'; $('kpi-star-name').textContent='Sin datos'; $('kpi-star-units').textContent='0 unid.'; $('kpi-star-share').textContent='(0% del total)'; $('kpi-avg-ticket').textContent='₹0.00'; $('kpi-total-revenue').textContent='Sin ingresos registrados.';
      document.querySelector('[aria-label="Indicadores Clave de Desempeño"]').classList.add('hidden'); ['tab-executive','tab-product','tab-operations'].forEach(id=>$(id).classList.add('hidden')); $('empty-db-notice').classList.remove('hidden');
      if(typeof window.switchTab==='function')window.switchTab('tab-data'); return;
    }
    document.querySelector('[aria-label="Indicadores Clave de Desempeño"]').classList.remove('hidden'); ['tab-executive','tab-product','tab-operations'].forEach(id=>$(id).classList.remove('hidden')); $('empty-db-notice').classList.add('hidden');

    appState.summary.totalRecords=Number(s.pedidos||0); appState.summary.validDates=Number(s.pedidos||0); appState.summary.deliveredOrders=Number(s.entregados||0);
    appState.summary.deliveryRate=s.pedidos?Number((100*s.entregados/s.pedidos).toFixed(1)):0; appState.summary.avgTicket=Number(s.ticket||0); appState.summary.totalRevenueM=Number((s.ingresos||0)/1e6);
    appState.summary.totalUnitsSold=Number(m.unidades||0); appState.summary.totalProducts=Number(m.productos||0);
    let weeklyRows=(m.semanas||[]); if(weeklyRows.length>4) weeklyRows=weeklyRows.slice(1,-1);
    appState.historicalWeeks=weeklyRows.map(w=>{const d=new Date(`${w.inicio}T12:00:00`);return {code:isoWeek(d),label:d.toLocaleDateString('es-PE',{day:'2-digit',month:'short'}),orders:Number(w.pedidos)};});
    const vals=appState.historicalWeeks.map(w=>w.orders); if(vals.length){const sorted=[...vals].sort((a,b)=>a-b);appState.summary.weeklyAvg=vals.reduce((a,b)=>a+b,0)/vals.length;appState.summary.weeklyMedian=sorted[Math.floor(sorted.length/2)];appState.summary.weeklyMin=sorted[0];appState.summary.weeklyMax=sorted.at(-1);}
    appState.topProducts=(m.top||[]).map(p=>({name:p.nombre,units:Number(p.unidades),orders:Number(p.pedidos),share:m.unidades?100*p.unidades/m.unidades:0}));
    appState.crossSell=(m.cruzada||[]).map(p=>({name:p.nombre,count:Number(p.pedidos)}));
    appState.dayOfWeek=(m.dias||[]).map(d=>({day:['','Lunes','Martes','Miércoles','Jueves','Viernes','Sábado','Domingo'][Number(d.dia)],orders:Number(d.pedidos)}));
    appState.hourlyDistribution=(m.horas||[]).map(h=>({hour:String(h.hora).padStart(2,'0')+':00',orders:Number(h.pedidos)}));
    const star=m.estrella||{}; if(star.nombre){appState.summary.starProduct={name:star.nombre,units:Number(star.unidades),sharePct:m.unidades?Number((100*star.unidades/m.unidades).toFixed(2)):0,ordersCount:Number(star.pedidos),singleUnitOrders:Number(star.pedidos_una_unidad||0)};}
    // Recalcular los tres escenarios sobre las semanas históricas recuperadas de la base.
    if(vals.length>=2){const n=vals.length, avg=vals.reduce((a,b)=>a+b,0)/n, recent=vals.slice(-8).reduce((a,b)=>a+b,0)/Math.min(8,n), sx=(n-1)*n/2, sxx=(n-1)*n*(2*n-1)/6, sy=vals.reduce((a,b)=>a+b,0), sxy=vals.reduce((a,b,i)=>a+i*b,0), slope=(n*sxy-sx*sy)/(n*sxx-sx*sx), intercept=(sy-slope*sx)/n;appState.projectedWeeks.forEach((w,i)=>{w.linear=Math.max(0,Math.round(intercept+slope*(n+i)));w.avg21=Math.round(avg);w.avg8=Math.round(recent);});}
    $('data-source-badge').textContent=`Supabase · ${Number(s.pedidos).toLocaleString('es-PE')} pedidos`; $('kpi-total-orders').textContent=Number(s.pedidos).toLocaleString('es-PE');
    $('kpi-total-sub').textContent=`${appState.summary.deliveryRate}% entregados · ${Number(s.entregados||0).toLocaleString('es-PE')} pedidos entregados.`;
    $('kpi-weekly-avg').textContent=Number(appState.summary.weeklyAvg||0).toLocaleString('es-PE',{maximumFractionDigits:1}); $('kpi-weekly-sub').textContent=`${vals.length} semanas · Mediana ${Number(appState.summary.weeklyMedian||0).toLocaleString('es-PE')} (rango ${appState.summary.weeklyMin||0}–${appState.summary.weeklyMax||0}).`;
    $('kpi-star-name').textContent=appState.summary.starProduct.name||'Sin datos'; $('kpi-star-units').textContent=`${Number(appState.summary.starProduct.units||0).toLocaleString('es-PE')} unid.`; $('kpi-star-share').textContent=`(${appState.summary.starProduct.sharePct||0}% del total)`;
    $('kpi-avg-ticket').textContent=`₹${money(s.ticket)}`; $('kpi-total-revenue').innerHTML=`Ingresos históricos registrados: <strong class="text-slate-800 dark:text-slate-200">₹${(Number(s.ingresos||0)/1e6).toFixed(2)}M</strong>.`;
    if(typeof recalculateProjectionsUI==='function'){recalculateProjectionsUI();renderAllCharts();}
  }
  function isoWeek(date){const d=new Date(Date.UTC(date.getFullYear(),date.getMonth(),date.getDate()));d.setUTCDate(d.getUTCDate()+4-(d.getUTCDay()||7));const y=new Date(Date.UTC(d.getUTCFullYear(),0,1));return `${d.getUTCFullYear()}-W${String(Math.ceil((((d-y)/86400000)+1)/7)).padStart(2,'0')}`;}

  function addLine(line={}) {
    const wrap=document.createElement('div'); wrap.className='grid grid-cols-12 gap-2 items-center';
    wrap.innerHTML=`<select class="line-product col-span-6 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-2 text-xs" required>${state.products.map(p=>`<option value="${p.id}">${esc(p.nombre)}</option>`).join('')}</select><input class="line-qty col-span-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-2 text-xs" type="number" min="1" max="100" value="${line.cantidad||1}" required><input class="line-price col-span-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-2 text-xs" type="number" min="0" step="0.01" value="${line.precio_unitario??''}" placeholder="Precio" required><button type="button" class="remove-line col-span-1 text-rose-600 font-bold">×</button>`;
    if(line.producto_id)wrap.querySelector('.line-product').value=line.producto_id;
    wrap.querySelector('.remove-line').onclick=()=>wrap.remove(); $('order-lines').appendChild(wrap);
  }
  function resetOrder(){ $('order-form').reset(); $('order-id').value=''; $('order-lines').innerHTML=''; $('order-date').value=new Date().toISOString().slice(0,16); toggle('order-form-wrap',false); }
  async function editOrder(id){
    const {data,error}=await db.from('pedidos').select('*,lineas:detalle_pedido(id,producto_id,cantidad,precio_unitario)').eq('id',id).single(); if(error)throw error;
    $('order-id').value=data.id; $('order-code').value=data.codigo_externo||''; $('order-date').value=String(data.fecha_pedido).replace(' ','T').slice(0,16); $('order-restaurant').value=data.restaurante_id; $('order-status').value=data.estado_id; $('order-total').value=data.total; $('order-subtotal').value=data.subtotal; $('order-instructions').value=data.instrucciones||''; $('order-lines').innerHTML=''; data.lineas.forEach(addLine); toggle('order-form-wrap',true);
  }
  async function saveOrder(e){e.preventDefault(); const lines=[...$('order-lines').children].map(el=>({producto_id:el.querySelector('.line-product').value,cantidad:Number(el.querySelector('.line-qty').value),precio_unitario:Number(el.querySelector('.line-price').value)}));
    if(!lines.length||lines.some(x=>!x.producto_id||x.cantidad<1||x.cantidad>100||x.precio_unitario<0))return notify('Agrega al menos un producto y revisa cantidades y precios.','warning');
    const payload={id:$('order-id').value||null,codigo_externo:$('order-code').value,fecha_pedido:$('order-date').value,restaurante_id:$('order-restaurant').value,estado_id:$('order-status').value,total:$('order-total').value,subtotal:$('order-subtotal').value,instrucciones:$('order-instructions').value,lineas};
    const {error}=await db.rpc('guardar_pedido',{p:payload});if(error)throw error;resetOrder();await loadAll();notify('Pedido guardado correctamente.','success');
  }
  async function deleteOrder(id){if(!confirm('¿Eliminar este pedido? Se ocultará del dashboard y se conservará en auditoría.'))return;const {error}=await db.from('pedidos').update({eliminado_en:new Date().toISOString()}).eq('id',id);if(error)throw error;await loadAll();notify('Pedido eliminado lógicamente.','success');}
  async function saveProduct(e){e.preventDefault();const id=$('product-id').value;const p={nombre:$('product-name').value.trim(),categoria_id:Number($('product-category').value),precio_referencia:$('product-price').value===''?null:Number($('product-price').value),activo:true};const q=id?db.from('productos').update(p).eq('id',id):db.from('productos').insert(p);const {error}=await q;if(error)throw error;$('product-form').reset();$('product-id').value='';toggle('product-form',false);await loadAll();notify('Producto guardado.','success');}
  function editProduct(id){const p=state.products.find(x=>x.id===Number(id));if(!p)return;$('product-id').value=p.id;$('product-name').value=p.nombre;$('product-category').value=p.categoria_id;$('product-price').value=p.precio_referencia??'';toggle('product-form',true);}
  async function deleteProduct(id){if(!confirm('¿Desactivar este producto? No se borrará de los pedidos históricos.'))return;const {error}=await db.from('productos').update({eliminado_en:new Date().toISOString(),activo:false}).eq('id',id);if(error)throw error;await loadAll();notify('Producto desactivado.','success');}

  const norm = s => String(s??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
  function pick(row, aliases){const keys=Object.keys(row);for(const a of aliases){const k=keys.find(x=>norm(x)===norm(a));if(k!==undefined)return row[k];}for(const a of aliases){const k=keys.find(x=>norm(x).includes(norm(a)));if(k!==undefined)return row[k];}return '';}
  function num(v){if(v==null||v==='')return null;const s=String(v).replace(/[^0-9,.-]/g,'').replace(/,(?=\d{1,2}$)/,'.').replace(/,(?=\d{3}(?:\D|$))/g,'');const n=Number(s);return Number.isFinite(n)?n:null;}
  function parseDate(v){if(!v)return null;const fmt=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')} ${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}:${String(d.getSeconds()).padStart(2,'0')}`;if(v instanceof Date&&!isNaN(v))return fmt(v);if(typeof v==='number'&&window.XLSX){const d=XLSX.SSF.parse_date_code(v);if(d)return `${d.y}-${String(d.m).padStart(2,'0')}-${String(d.d).padStart(2,'0')} ${String(d.H||0).padStart(2,'0')}:${String(d.M||0).padStart(2,'0')}:${String(Math.floor(d.S||0)).padStart(2,'0')}`;}const raw=String(v).trim();const direct=raw.match(/^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}(?::\d{2})?))?$/);if(direct)return `${direct[1]} ${direct[2]||'00:00:00'}`;const d=new Date(raw);return isNaN(d)?null:fmt(d);}
  function parseItems(raw){if(Array.isArray(raw))return raw;if(!raw)return[];return String(raw).split(/[,;|]/).map(part=>{const m=part.trim().match(/^(\d+)\s*x\s*(.+)$/i);return m?{q:Number(m[1]),n:m[2].trim()}:null;}).filter(x=>x&&x.q>=1&&x.q<=100&&x.n);}
  function mapRow(r){const date=parseDate(pick(r,['Order Placed At','Placed At','Order Date','Date','Fecha','fecha_pedido']));const code=pick(r,['Order ID','Order Code','Order Number','Pedido ID','codigo_externo','ID']);const total=num(pick(r,['Bill Amount','Order Total','Total','Amount','total']));const status=pick(r,['Order Status','Status','Estado'])||'Delivered';const items=parseItems(pick(r,['Items','Order Items','Productos','Detalle']));return {codigo:String(code||'').trim(),rest_codigo:String(pick(r,['Restaurant ID','Restaurant Code','restaurante_id'])||pick(r,['Restaurant Name','Restaurant','Restaurante'])||'RESTAURANTE-01').trim(),rest_nombre:String(pick(r,['Restaurant Name','Restaurant','Restaurante'])||'Restaurante principal').trim(),subzona:String(pick(r,['Subzone','Sub Zone','Subzona'])||'General').trim(),ciudad:String(pick(r,['City','Ciudad'])||'Sin ciudad').trim(),cliente:String(pick(r,['Customer ID','Customer Code','Cliente ID'])||'').trim(),fecha:date,estado:String(status).trim(),modalidad:String(pick(r,['Delivery Mode','Order Type','Mode','Modalidad'])||'Delivery').trim(),distancia:num(pick(r,['Distance (km)','Distance','Distancia'])),dist_menor1:/^(yes|true|1|si)$/i.test(String(pick(r,['Distance <1km','Less than 1km','dist_menor_1km']))),items:items.map(x=>({n:x.n,q:x.q})),instrucciones:String(pick(r,['Instructions','Special Instructions','Instrucciones'])||''),oferta:String(pick(r,['Discount construct','Offer','Promotion','Promocion'])||''),subtotal:num(pick(r,['Sub Total','Subtotal','Subtotal Amount']))||0,empaque:num(pick(r,['Packaging Charges','Packaging','Empaque']))||0,d_promo:num(pick(r,['Discount (Promo)','Promo Discount','Discount Promo']))||0,d_otros:num(pick(r,['Discount (Other)','Other Discount']))||0,d_gold:num(pick(r,['Gold Discount']))||0,d_marca:num(pick(r,['Brand Discount']))||0,total,calificacion:num(pick(r,['Rating','Calificacion'])),resena:String(pick(r,['Review','Review Text','Resena'])||''),motivo:String(pick(r,['Cancellation Reason','Cancel Reason','Motivo Cancelacion'])||''),comp:num(pick(r,['Cancellation Compensation','Compensation'])),pena:num(pick(r,['Rejection Penalty','Penalty'])),kpt:num(pick(r,['KPT','Preparation Time','Tiempo Preparacion'])),rider:num(pick(r,['Rider Wait','Rider Waiting Time'])),listo:String(pick(r,['KPT Marked','Ready Marked','Listo Marcado'])||''),queja:String(pick(r,['Complaint Tag','Complaint','Queja'])||'')};}
  async function importRows(rows,fileName){
    if(!rows.length)throw new Error('El archivo no contiene filas.');const mapped=rows.map(mapRow);const valid=mapped.filter(r=>r.codigo&&r.fecha&&r.total!==null&&r.total>=0);const discarded=mapped.length-valid.length;if(!valid.length)throw new Error('No se encontraron filas válidas. Verifica las columnas de código, fecha, estado, artículos y total.');
    const {data:batch,error:be}=await db.from('lotes_importacion').insert({nombre_archivo:fileName,filas_leidas:mapped.length,filas_descartadas:discarded,estado:'en_proceso'}).select('id').single();if(be)throw be;
    let inserted=0,duplicates=0,invalid=discarded;
    try{for(let i=0;i<valid.length;i+=1500){const chunk=valid.slice(i,i+1500);const {data,error}=await db.rpc('importar_pedidos',{p_lote_id:batch.id,p_filas:chunk});if(error)throw error;inserted+=Number(data.insertadas||0);duplicates+=Number(data.duplicadas||0);invalid+=Number(data.invalidas||0);}
      const {error:ue}=await db.from('lotes_importacion').update({filas_insertadas:inserted,filas_duplicadas:duplicates,filas_descartadas:invalid,estado:invalid?'con_errores':'completado'}).eq('id',batch.id);if(ue)throw ue;
    }catch(err){await db.from('lotes_importacion').update({filas_insertadas:inserted,filas_duplicadas:duplicates,filas_descartadas:invalid,estado:'con_errores'}).eq('id',batch.id);throw err;}
    await loadAll();notify(`Importación finalizada: ${inserted} insertadas, ${duplicates} duplicadas y ${invalid} descartadas.`, 'success');
  }
  async function readUpload(file){let rows;if(/\.xlsx?$/i.test(file.name)){const wb=XLSX.read(await file.arrayBuffer(),{type:'array',cellDates:true});rows=XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{defval:''});}else{const text=await file.text();const parsed=Papa.parse(text,{header:true,skipEmptyLines:true,dynamicTyping:false,delimiter:''});if(parsed.errors.some(e=>e.type==='Quotes'))throw new Error('El CSV tiene comillas mal cerradas.');rows=parsed.data;}await importRows(rows,file.name);}

  $('auth-form').addEventListener('submit',async e=>{e.preventDefault();$('auth-message').textContent='';try{const {error}=await db.auth.signInWithPassword({email:$('auth-email').value.trim(),password:$('auth-password').value});if(error)throw error;await refreshAuth();}catch(err){$('auth-message').textContent=err.message;}});
  $('signup-btn').addEventListener('click',async()=>{try{const {data,error}=await db.auth.signUp({email:$('auth-email').value.trim(),password:$('auth-password').value});if(error)throw error;if(data.user){$('auth-message').textContent=data.session?'Cuenta creada. Autoriza el UUID en Supabase SQL Editor.':'Cuenta creada. Revisa tu correo para confirmar y luego autoriza el usuario en Supabase SQL Editor.';if(data.session){$('admin-sql').textContent=`insert into public.administradores (user_id, nombre) values ('${data.user.id}', 'Administrador') on conflict (user_id) do nothing;`;toggle('admin-bootstrap',true);}}}catch(err){$('auth-message').textContent=err.message;}});
  $('copy-admin-sql').addEventListener('click',()=>navigator.clipboard.writeText($('admin-sql').textContent).then(()=>notify('SQL copiado.','success')));
  $('logout-btn').addEventListener('click',async()=>{await db.auth.signOut();location.reload();});
  $('refresh-data').addEventListener('click',()=>loadAll().catch(fail));
  $('new-order-btn').addEventListener('click',()=>{resetOrder();toggle('order-form-wrap',true);addLine();}); $('cancel-order-btn').addEventListener('click',resetOrder); $('add-line-btn').addEventListener('click',()=>addLine()); $('order-form').addEventListener('submit',e=>saveOrder(e).catch(fail));
  $('orders-tbody').addEventListener('click',e=>{const edit=e.target.closest('[data-edit-order]'),del=e.target.closest('[data-delete-order]');if(edit)editOrder(edit.dataset.editOrder).catch(fail);if(del)deleteOrder(del.dataset.deleteOrder).catch(fail);});
  $('new-product-btn').addEventListener('click',()=>{ $('product-form').reset();$('product-id').value='';toggle('product-form',true);}); $('cancel-product-btn').addEventListener('click',()=>toggle('product-form',false)); $('product-form').addEventListener('submit',e=>saveProduct(e).catch(fail));
  $('products-tbody').addEventListener('click',e=>{const edit=e.target.closest('[data-edit-product]'),del=e.target.closest('[data-delete-product]');if(edit)editProduct(edit.dataset.editProduct);if(del)deleteProduct(del.dataset.deleteProduct).catch(fail);});
  // El listener local antiguo se sustituye por uno que persiste el archivo en Supabase.
  const oldInput=$('csv-file-input');const newInput=oldInput.cloneNode(true);oldInput.replaceWith(newInput);newInput.addEventListener('change',async e=>{const file=e.target.files?.[0];if(!file)return;try{if(!state.admin)throw new Error('Inicia sesión con una cuenta administradora antes de importar.');await readUpload(file);}catch(err){fail(err);}finally{e.target.value='';}});
  const originalSwitchTab=window.switchTab;window.switchTab=function(tab){if(tab==='tab-data'&&!state.admin){notify('Inicia sesión con una cuenta administradora para gestionar los datos.','warning');return;}originalSwitchTab(tab);};
  window.addEventListener('DOMContentLoaded',()=>refreshAuth().catch(err=>{$('auth-message').textContent=err.message;console.error(err);}));
})();
