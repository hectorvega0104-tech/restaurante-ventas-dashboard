# Dashboard de ventas de restaurante — Supabase

Dashboard ejecutivo basado en el HTML original, conectado al proyecto Supabase `restaurante-ventas-dashboard`.

## Arquitectura
- Frontend estático: `index.html` + `app.js`.
- PostgreSQL/Supabase: tablas normalizadas de ciudades, subzonas, restaurantes, clientes, categorías, productos, pedidos, detalle de pedido, estados, modalidades, promociones, motivos de cancelación, etiquetas de queja, lotes de importación, administradores y auditoría.
- Relaciones principales: ciudad 1:N subzonas; subzona 1:N restaurantes; restaurante 1:N pedidos; pedido 1:N detalle_pedido; producto 1:N detalle_pedido; categoría 1:N productos; estado 1:N pedidos; lote 1:N pedidos. Clientes, modalidades y promociones se relacionan opcionalmente con pedidos.
- Integridad: PK/FK, restricciones CHECK, índices únicos y triggers de auditoría/actualización. Las tablas expuestas tienen RLS; solo usuarios registrados en `public.administradores` tienen acceso operativo.
- RPC: `importar_pedidos`, `guardar_pedido`, `dashboard_metricas`.
- Migración adicional aplicada: corrección de la métrica de pedidos de una sola unidad para contar únicamente órdenes que contienen una única línea y una unidad del producto estrella.

## Esquema y relaciones
La base PostgreSQL ya estaba provisionada en el proyecto Supabase vinculado; se verificaron 16 tablas públicas, todas con RLS habilitado, claves primarias y relaciones FK. La estructura evita guardar listas de productos como texto en `pedidos`: cada línea se registra en `detalle_pedido`, lo que permite análisis por producto, afinidad de compra y cantidades. Las tablas de catálogo y dimensión mantienen datos descriptivos separados de las transacciones.

## Configuración
El frontend usa únicamente la URL del proyecto y una clave publishable (no secreta). No agregar `service_role` al navegador.

1. En Supabase Authentication, permitir registro por correo y confirmar el correo si la política del proyecto lo requiere.
2. Crear la cuenta inicial desde la pantalla de acceso de la aplicación.
3. En Supabase SQL Editor, autorizar el UUID mostrado por la aplicación:

```sql
insert into public.administradores (user_id, nombre)
values ('UUID_DEL_USUARIO', 'Administrador')
on conflict (user_id) do nothing;
```

4. Volver a iniciar sesión. RLS valida el rol desde `public.administradores`.
5. Importar CSV o Excel. La importación normaliza las dimensiones y ejecuta lotes de hasta 1.500 pedidos, usando la RPC con límite de 2.000 filas por llamada. Se registra el lote y se informan duplicados y filas descartadas.

## CSV / Excel
La primera hoja de Excel o el CSV deben contener al menos identificador de pedido, fecha/hora y total. Se reconocen nombres de columnas comunes en inglés y español (Order ID, Order Placed At, Order Status, Items, Bill Amount, etc.). Cada producto en Items se representa como `2 x Producto, 1 x Otro producto`.

## Controles
- Validación de fecha, total, cantidad y precio.
- El guardado de pedidos utiliza `guardar_pedido` para actualizar cabecera y líneas.
- Las eliminaciones de pedidos y productos son lógicas; los detalles permanecen vinculados al histórico.
- Confirmación antes de eliminar.
- RLS impide operaciones de usuarios no autorizados.

## Publicación
Es un sitio estático. En Render: build command vacío (o `echo static` si el formulario lo exige), publish directory `.`. La URL de Supabase y la clave publishable son valores públicos; nunca añadir una service key.
