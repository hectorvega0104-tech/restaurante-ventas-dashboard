-- Corrige el indicador de pedidos individuales del producto estrella.
-- Cuenta solo pedidos con una única línea y una sola unidad en esa línea.
create or replace function public.dashboard_metricas()
returns jsonb
language sql
stable
set search_path to ''
as $function$
  with p as (
    select id, fecha_pedido, total, estado_id
    from public.pedidos where eliminado_en is null
  ),
  d as (
    select dp.pedido_id, dp.producto_id, dp.cantidad
    from public.detalle_pedido dp join p on p.id = dp.pedido_id
  ),
  prod as (
    select producto_id, sum(cantidad)::bigint as u, count(distinct pedido_id)::bigint as o
    from d group by 1
  ),
  star as (
    select producto_id, u, o from prod order by u desc, producto_id limit 1
  )
  select jsonb_build_object(
    'resumen', (select jsonb_build_object('pedidos',count(*),'entregados',count(*) filter (where e.es_entregado),'ingresos',coalesce(sum(p.total),0),'ticket',coalesce(round(avg(p.total),2),0),'primera',min(p.fecha_pedido),'ultima',max(p.fecha_pedido)) from p join public.estados_pedido e on e.id=p.estado_id),
    'unidades',(select coalesce(sum(u),0) from prod),
    'productos',(select count(*) from prod),
    'descartadas',(select coalesce(sum(filas_descartadas),0) from public.lotes_importacion),
    'semanas',(select coalesce(jsonb_agg(jsonb_build_object('inicio',s,'pedidos',n) order by s),'[]') from (select date_trunc('week',fecha_pedido)::date s,count(*) n from p group by 1) w),
    'top',(select coalesce(jsonb_agg(jsonb_build_object('nombre',pr.nombre,'unidades',t.u,'pedidos',t.o) order by t.u desc),'[]') from (select * from prod order by u desc,producto_id limit 10) t join public.productos pr on pr.id=t.producto_id),
    'estrella',(select jsonb_build_object('id',s.producto_id,'nombre',pr.nombre,'unidades',s.u,'pedidos',s.o,'pedidos_una_unidad',(select count(*) from (select d2.pedido_id from d d2 group by d2.pedido_id having count(*)=1 and sum(d2.cantidad)=1 and bool_or(d2.producto_id=s.producto_id)) solo)) from star s join public.productos pr on pr.id=s.producto_id),
    'cruzada',(select coalesce(jsonb_agg(jsonb_build_object('nombre',pr.nombre,'pedidos',c.n) order by c.n desc),'[]') from (select d2.producto_id,count(*) n from d d1 join d d2 on d2.pedido_id=d1.pedido_id and d2.producto_id<>d1.producto_id where d1.producto_id=(select producto_id from star) group by 1 order by 2 desc limit 5) c join public.productos pr on pr.id=c.producto_id),
    'dias',(select coalesce(jsonb_agg(jsonb_build_object('dia',dw,'pedidos',n) order by dw),'[]') from (select extract(isodow from fecha_pedido)::int dw,count(*) n from p group by 1) x),
    'horas',(select coalesce(jsonb_agg(jsonb_build_object('hora',h,'pedidos',n) order by h),'[]') from (select extract(hour from fecha_pedido)::int h,count(*) n from p group by 1) x)
  );
$function$;
