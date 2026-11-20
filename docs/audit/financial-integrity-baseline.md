# Auditoría inicial de integridad financiera — NÚCLEO

**Estado:** diagnóstico preliminar, pendiente de validación funcional  
**Base revisada:** `fix/mobile-help-categories-forms-v2`  
**Producción verificada:** Vercel `READY`, commit `764c49ac67469af2314ec8a130f8f288c5b93e94`  
**Alcance:** revisión estática del código y documentación. No se consultaron ni modificaron registros financieros.

## Objetivo de esta primera etapa

Establecer una línea base de cómo NÚCLEO registra, calcula y presenta ingresos, gastos, pagos y deudas antes de proponer cambios funcionales o visuales. Se conserva la identidad visual actual.

## Hallazgos preliminares

### 1. Tratamiento de ingresos y costos — prioridad crítica

- `incomeForm()` guarda `gross` y `cost` en la colección `incomes`.
- `Finance.movements()` presenta `gross` como entrada y agrega el costo asociado como una salida separada.
- `Finance.month()` calcula `netIncome` restando los costos asociados de todos los ingresos propios.
- La implementación no diferencia categorías o tipos de ingreso cuyo valor registrado ya sea utilidad neta.

**Riesgo:** si una venta de Salud se registra con el valor restante después de pagar el producto, y además se registra ese costo asociado, NÚCLEO puede descontarlo dos veces en el resultado o en la meta de ingresos netos.

**Decisión pendiente del propietario:** confirmar la regla contable por tipo de ingreso/categoría. No cambiar fórmulas hasta tener esa definición explícita y casos de prueba representativos.

### 2. Coherencia entre documentación y orden de carga — prioridad media

- `index.html` carga `shared/version.js`, `data/offline-store.js`, `app/admin.js` y otros scripts en un orden explícito.
- `docs/architecture.md` no refleja íntegramente ese orden y omite algunos archivos actuales.

**Riesgo:** una futura intervención puede asumir dependencias o secuencias que no corresponden al arranque real.

**Trabajo propuesto:** actualizar únicamente la documentación después de completar el inventario de dependencias.

### 3. Persistencia y operaciones sensibles — prioridad alta

- El adaptador Supabase opera sobre `public.app_data`, con colecciones permitidas: `debts`, `payments`, `incomes`, `expenses` y `settings`.
- La cola offline está limitada a nuevas altas de ingresos y gastos; no equivale a soporte offline general.
- Restaurar un respaldo puede reemplazar registros del usuario y no debe usarse como prueba rutinaria.

**Trabajo propuesto:** revisar idempotencia, reconciliación de escrituras, edición/borrado y consistencia entre snapshot local y remoto. No ejecutar escrituras ni restauraciones en producción durante la auditoría.

### 4. Cálculo y presentación de deudas — prioridad alta

- `calc()` obtiene capital abonado desde los pagos, calcula saldo de capital y cuotas pagadas/pendientes.
- Los pagos separan capital, intereses y cargos; solo el capital reduce el saldo de la deuda.
- Debe validarse con escenarios controlados: pago parcial, pago solo de intereses, pago mixto, saldo cero, edición y eliminación permitida.

**Trabajo propuesto:** elaborar una matriz de casos esperados y contrastarla con cada vista e informe, sin usar registros productivos como datos de prueba.

### 5. Rendimiento de arranque y navegación — prioridad media

- `main.js` registra mediciones de inicio y agrupa renders mediante `requestAnimationFrame`.
- También hay refrescos al recuperar foco/visibilidad y un intervalo de cinco minutos mientras la app está visible.
- La revisión estática no permite concluir si el origen de la lentitud está en red, renderizado, tamaño de listas, listeners o dispositivo.

**Trabajo propuesto:** separar mediciones de arranque, carga de datos, render y navegación; usar trazas/logs disponibles y pruebas reproducibles antes de optimizar.

## Orden de auditoría propuesto

1. Definir y validar reglas contables, especialmente ingresos netos de Salud y costos asociados.
2. Auditar fórmulas centrales y conciliación entre movimientos, resumen, meta, presupuesto y PDF.
3. Auditar deudas y pagos con casos de prueba aislados.
4. Auditar persistencia, sincronización offline y operaciones sensibles.
5. Auditar rendimiento y experiencia móvil sin alterar la identidad visual.
6. Entregar matriz de hallazgos con severidad, evidencia, impacto y corrección recomendada.

## Límites de seguridad de esta auditoría

- No modificar la rama estable.
- No modificar datos productivos, esquema, políticas RLS, autenticación ni configuración de Supabase.
- No ejecutar importaciones/restauraciones ni escrituras de prueba en producción.
- No cambiar fórmulas ni comportamiento financiero sin validar primero la regla con el propietario.
- No fusionar ni desplegar sin autorización explícita.

## Evidencia revisada

- `index.html`
- `docs/architecture.md`
- `js/core/finance.js`
- `js/core/calculations.js`
- `js/ui/actions.js`
- `js/ui/views.js`
- `js/data/supabase.js`
- `js/data/offline-store.js`
- `js/app/main.js`
- `js/features/monthly-plan.js`
- `js/features/reports.js`
- `js/shared/config.js`
- `sw.js`

Este documento registra observaciones estáticas iniciales; no constituye certificación de exactitud contable ni prueba funcional en un dispositivo real.
