# Mapa de dependencias de acciones — NÚCLEO

## Alcance y referencia

Mapa levantado sobre la rama `chore/fase2-consolidacion-inicial` y actualizado durante la consolidación para reflejar los módulos independientes cargados por `index.html`. Es un inventario de contratos y dependencias; no representa una autorización para cambiar reglas financieras.

## Contrato central

- `const A` es el registro global de acciones. `js/app/main.js` despacha eventos delegados leyendo `target.dataset.a` y ejecutando `A[target.dataset.a](target.dataset.i)`.
- Las vistas producen botones con `data-a`; la configuración usa `data-set` y resuelve también mediante `A[action]()`.
- El menú rápido usa `data-quick` para invocar `A.addInc()` o `A.addExp()`.
- `js/core/finance.js` genera movimientos con los contratos `editExp`, `delExp`, `editPay`, `delPay`, `editInc` y `delInc`.
- No renombrar ni eliminar claves de `A` sin actualizar todos sus productores y consumidores.

## Inventario de acciones

| Acción | Responsabilidad | Dependencias / efecto |
|---|---|---|
| `addDebt`, `editDebt`, `delDebt` | Alta, edición y eliminación de deudas | Formularios, `S.debts`, `S.payments`, validaciones y escrituras en `S.db` |
| `up`, `dn` | Reordenar deudas | `mv`; dos actualizaciones de prioridad en `S.db` |
| `addPay`, `editPay`, `delPay` | Formularios y eliminación de pagos | `expenseForm`, `Finance.parts`, `calc`, `checkOpen`, escrituras en `payments` |
| `addInc`, `editInc`, `delInc` | Formularios y eliminación de ingresos | `incomeForm`, `checkOpen`, escrituras en `incomes` |
| `addExp`, `editExp`, `delExp` | Formularios y eliminación de gastos cotidianos | `expenseForm`, `checkOpen`, escrituras en `expenses` |
| `goal` | Configurar meta mensual | Formulario, `S.goal`, escritura en `settings/goal` |
| `budget` | Configurar límites por categoría | Formulario, `S.budget`, escritura en `settings/budget` |
| `creditCreate` | Crear un crédito con simulación | `CreditModule.openCreate`, `CreditEngine`, RPC transaccional e idempotente |
| `creditPayment` | Registrar pago, anticipo o abono a capital | `CreditModule.openPayment`, asignaciones manuales/automáticas y recálculo |
| `creditRefresh` | Actualizar contratos y movimientos de crédito | Lectura paginada de tablas protegidas por RLS |
| `cats` | Administrar categorías | Modal, estado y configuración persistida |
| `sim` | Configurar presupuesto del simulador | Formulario/estado `S.simB`; cálculo en `simulate` |
| `tab` | Cambiar sección | `S.tab`, `render`; carga administrativa condicional |
| `mprev`, `mnext` | Cambiar mes consultado | `S.viewM`, `mk`, `render` |
| `close`, `open` | Cerrar/reabrir mes | `Finance.month`, `S.closed`, confirmaciones y escrituras en `settings/closed` |
| `admin` | Abrir administración | `S.isAdmin`, `renderAdminUsers`, `loadAdminUsers` |
| `help` | Abrir ayuda | Modal y contenido de ayuda |
| `refresh` | Actualizar snapshot remoto | `S.db.refresh`, `render`, notificación |
| `out` | Cerrar sesión | Espera operaciones, bloquea escrituras entre pestañas, verifica y limpia el snapshot local solo si la cola está vacía; luego cierra sesión en Supabase |
| `bk` | Exportar copia JSON de usuario | `S.db.export`, Blob, descarga y marca local |
| `rs` | Restaurar copia JSON | Validación estructural, Web Lock, cola offline, descarga del respaldo actual, comparación agregada, confirmación, RPC actual e historial local de resultados |
| `quickAdd` | Menú rápido de ingreso/gasto | DOM, foco, listeners y `A.addInc/A.addExp` |
| `profileEdit` | Editar nombre de perfil | Supabase Auth `updateUser`, estado y render |
| `settings` | Panel de ajustes | Modal, tema, `data-set`, delegación dinámica a `A[action]` |
| `exportPdf`, `reporte`, `exportDebtPdf` | Extractos e informes PDF | jsPDF, `Finance`, `S`, autenticación para titular, DOM y descarga |

## Funciones auxiliares definidas en actions.js

- `checkOpen(date)`: impide modificar registros de meses cerrados.
- `entryDate()`: elige la fecha inicial del formulario según el mes consultado.
- `mv(id, direction)`: actualiza prioridades de dos deudas.
- `incomeForm(existing)`: alta/edición de ingresos; escribe en `incomes`.
- `expenseForm(existing, selectedDebt)`: alta/edición de gastos o pagos; escribe en `expenses` o `payments`, valida el desglose con `Finance.validatePayment` y mantiene el contrato de edición.
- El menú rápido conserva `returnFocus`.
- El bloque `enableSheetSwipe` administra el gesto táctil de cierre del modal; su responsabilidad es UI, no negocio.

## Dependencias compartidas

| Dependencia | Uso en acciones |
|---|---|
| `S` | Estado, colecciones, sesión, mes, categorías y adaptador `S.db` |
| `Finance`, `calc()` | Desglose de pagos, resumen y saldo de deudas |
| `form()`, `openModal()`, `closeModal()`, `closeForm()` | Formularios y ventanas |
| `render()`, `toast()`, `alert()` | Actualización y feedback |
| `num()`, `cop()`, `today()`, `mk()`, `mLabel()`, `esc()` | Validación, formato y fechas |
| `supaClient()` | Sesión y perfil |
| `renderAdminUsers()`, `loadAdminUsers()` | Administración |
| `loadPdfLibraries()`, `exportarExtractoPDF()` | Informes |

## Módulos consumidores y productores

- `js/ui/views.js`: produce `data-a` para navegación, movimientos, deudas, presupuesto, mes, reportes y ajustes. También usa `dueHTML`, `simHTML`, `planHTML`, `goalHTML` y el renderizador de movimientos.
- `js/core/finance.js`: produce los nombres de acción de edición/eliminación para movimientos.
- `js/features/payment-reminders.js`: produce `data-a="addPay"` y define `A.notif`.
- `js/features/debt-simulator.js`: produce `data-a="sim"`.
- `js/app/main.js`: despacha `data-a` y coordina eventos de la aplicación.
- `js/ui/actions.js`: resuelve `data-set` desde el panel de ajustes y `data-quick` desde el menú rápido.
- `js/features/reports.js`: comparte `A` para exportación/reporte y define funciones auxiliares PDF antes de su invocación por el usuario.
- `js/features/credits.js`: registra `A.creditCreate`, `A.creditPayment`, `A.creditRefresh`; coordina simulación, presentación de cuotas y escrituras transaccionales.
- `js/core/credit-engine.js`: calcula fechas, modalidades, asignaciones y recálculos de cronograma sin acceder al estado global.
- `js/ui/movement-forms.js`: contiene los formularios de ingresos y gastos/pagos; conserva las escrituras y validaciones existentes.
- `js/ui/navigation.js`: registra `A.more` y `A.quickAdd`, además de los listeners de cierre de los menús secundarios.
- `js/ui/panels.js`: registra `A.cats` y `A.help`, separando paneles informativos de la fachada de acciones.
- `js/features/data-transfer.js`: registra `A.bk` y `A.rs`, manteniendo la protección de la cola offline y el flujo destructivo de restauración.

## Riesgos y límites

1. Las acciones que escriben en `S.db` son lógica de negocio y no deben moverse como si fueran simples componentes visuales.
2. `A` es una fachada global dinámica; las referencias no siempre aparecen como llamadas literales porque algunos consumidores usan `dataset` y nombres guardados en datos/plantillas.
3. Los formularios comparten campos y callbacks con el modal; extraerlos exige preservar el orden de carga y los nombres globales.
4. `settings` contiene UI, pero despacha otras acciones por nombre. Su extracción requiere cargarla después de que exista `A` y antes de que el usuario pueda interactuar.
5. `rs` es especialmente sensible: restaura colecciones completas y depende de la protección de la cola offline. No modificarlo durante la consolidación UI.
6. `out`, `profileEdit` y `admin` están ligados a autenticación/autorización. No moverlos a un módulo UI sin revisar sus límites.
7. `close/open` escriben configuración que bloquea/desbloquea meses. No cambiar sus reglas ni condiciones.
8. `exportPdf` y `reporte` dependen de `reports.js`; `exportDebtPdf` genera un documento distinto. Mantener los contratos públicos.

## Secuencia de consolidación recomendada

1. Mantener intactas las operaciones financieras, autenticación, restauración y sincronización.
2. Extraer primero responsabilidades de interfaz autocontenidas (por ejemplo, panel de ajustes y gesto táctil), preservando `A` y los atributos de datos.
3. Actualizar `index.html`, `sw.js` y `docs/architecture.md` cuando se incorpore un script al shell.
4. Verificar referencias estáticas, sintaxis y carga; después probar navegación, modales, tema, formularios, movimientos, backup/restore y PWA en una preview.
5. No fusionar ni desplegar a producción hasta completar la validación funcional y recibir aprobación expresa.
