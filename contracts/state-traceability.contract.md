# Contrato: StateManager y TraceabilityManager

> **Version**: 1.0
> **Fecha**: 2026-02-14
> **Estado**: Draft
> **Proyecto**: Sistema AI con Claude SDK
> **Archivos fuente**: `src/state-manager.ts`, `src/traceability-manager.ts`, `src/types.ts`

## Resumen Ejecutivo

Este contrato especifica las garantias formales de los modulos **StateManager** (persistencia de documentos, estado del sistema y versionado) y **TraceabilityManager** (mapeo bidireccional entre requirements, design elements y tasks). Define propiedades de idempotencia, monotonicidad, bidireccionalidad, transitividad y consistencia de invariantes que cualquier implementacion debe cumplir, junto con los criterios de aceptacion verificables y los casos de error esperados.

---

## PARTE A: StateManager

### Archivo: `src/state-manager.ts`
### Clase: `StateManager`

---

## A.1. Que debe hacer (MUST DO)

### A.1.1 Objetivo Principal

Gestionar la persistencia del estado del sistema en el directorio `.sistema-ai/`, incluyendo documentos (requirements, design, tasks), estado global del sistema, y un historial de versiones en `.history/`. Toda operacion de lectura/escritura debe ser a traves del filesystem usando JSON como formato de serializacion.

### A.1.2 Funcionalidades Requeridas

- [ ] **saveDocument(doc)**: Serializa un `Document` a JSON y lo escribe en `{baseDir}/{type}.json`
- [ ] **loadDocument(type)**: Lee y deserializa un documento desde `{baseDir}/{type}.json`, retorna `null` si no existe
- [ ] **updateTaskState(taskId, state)**: Modifica el estado de una unica task dentro del `TaskDocument` persistido
- [ ] **saveState(state)**: Persiste el `SystemState` completo en `{baseDir}/state.json`
- [ ] **loadState()**: Carga el `SystemState` desde disco, o retorna estado inicial si no existe
- [ ] **saveVersion(doc)**: Guarda una snapshot del documento en `.history/{type}/v{N}_{timestamp}.json`
- [ ] **restoreVersion(type, version)**: Recupera un documento desde su snapshot en el historial
- [ ] **listVersions(type)**: Lista todas las versiones disponibles de un tipo de documento

### A.1.3 Flujos Principales

```
SAVE DOCUMENT:
  1. Asegurar que baseDir existe (mkdir recursive)
  2. Serializar doc con JSON.stringify(doc, null, 2)
  3. Escribir en {baseDir}/{doc.type}.json con encoding utf-8

LOAD DOCUMENT:
  1. Intentar leer {baseDir}/{type}.json
  2. Si existe: parsear JSON y retornar como T
  3. Si no existe (catch): retornar null

UPDATE TASK STATE:
  1. Cargar TaskDocument con loadDocument(TASKS)
  2. Si no existe documento: throw Error("No task document found...")
  3. Buscar task por id en tasks[]
  4. Si no existe task: throw Error("Task {id} not found")
  5. Mutar task.state = newState
  6. Actualizar taskDoc.updatedAt
  7. Re-persistir documento completo con saveDocument()

SAVE VERSION:
  1. Calcular versionDir = {historyDir}/{doc.type}
  2. Crear directorio si no existe
  3. Generar nombre: v{doc.version}_{Date.now()}.json
  4. Escribir JSON del documento

RESTORE VERSION:
  1. Leer archivos en {historyDir}/{type}/
  2. Buscar primer archivo que empiece con "v{version}_"
  3. Si existe: parsear y retornar
  4. Si no: retornar null

LIST VERSIONS:
  1. Leer archivos en {historyDir}/{type}/
  2. Extraer numeros de version con regex /^v(\d+)_/
  3. Filtrar invalidos (< 0)
  4. Ordenar numericamente ascendente
  5. Retornar array de numeros
```

### A.1.4 Inputs y Outputs

| Metodo | Input | Tipo | Requerido | Descripcion |
|--------|-------|------|-----------|-------------|
| `saveDocument` | `doc` | `Document` | Si | Documento a persistir (cualquier subtipo) |
| `loadDocument` | `type` | `DocumentType` | Si | Tipo de documento a cargar |
| `updateTaskState` | `taskId` | `string` | Si | ID de la task a actualizar |
| `updateTaskState` | `state` | `TaskState` | Si | Nuevo estado de la task |
| `saveState` | `state` | `SystemState` | Si | Estado completo del sistema |
| `loadState` | - | - | - | Sin parametros |
| `saveVersion` | `doc` | `Document` | Si | Documento a versionar |
| `restoreVersion` | `type` | `DocumentType` | Si | Tipo de documento |
| `restoreVersion` | `version` | `number` | Si | Numero de version a restaurar |
| `listVersions` | `type` | `DocumentType` | Si | Tipo de documento |
| `constructor` | `baseDir` | `string` | No | Directorio base (default: `.sistema-ai`) |

| Metodo | Output | Tipo | Descripcion |
|--------|--------|------|-------------|
| `saveDocument` | - | `Promise<void>` | Efecto: archivo escrito en disco |
| `loadDocument` | documento o null | `Promise<T \| null>` | Documento parseado o null si no existe |
| `updateTaskState` | - | `Promise<void>` | Efecto: task actualizada en disco |
| `saveState` | - | `Promise<void>` | Efecto: state.json escrito |
| `loadState` | estado | `Promise<SystemState>` | Estado cargado o estado inicial |
| `saveVersion` | - | `Promise<void>` | Efecto: archivo de version creado en .history/ |
| `restoreVersion` | documento o null | `Promise<Document \| null>` | Documento versionado o null |
| `listVersions` | versiones | `Promise<number[]>` | Lista ordenada ascendente de numeros de version |

---

## A.2. Que NO debe hacer (MUST NOT)

### A.2.1 Fuera de Alcance

- No gestiona concurrencia ni locking de archivos
- No implementa compresion ni cifrado de los archivos JSON
- No valida la estructura semantica del documento (solo serializa/deserializa)
- No gestiona migracion de esquema entre versiones
- No limpia versiones antiguas (no hay garbage collection de .history/)

### A.2.2 Anti-patterns Prohibidos

- No usar `JSON.stringify` sin indentacion (debe usar `null, 2` para legibilidad)
- No lanzar excepciones en `loadDocument()` o `loadState()` cuando el archivo no existe (debe retornar null / estado inicial)
- No usar `writeFileSync` ni ninguna operacion sincrona del filesystem
- No mutar el objeto `doc` recibido como parametro antes de serializarlo (el JSON.stringify ya maneja la copia)
- No cachear documentos en memoria entre llamadas (cada load lee de disco)

### A.2.3 Restricciones de Implementacion

- No modificar la estructura del directorio `.sistema-ai/` (ya definida en agents.md)
- No cambiar el formato del nombre de archivo de versiones (`v{N}_{timestamp}.json`)
- No usar encoding diferente a `utf-8`
- No crear subdirectorios adicionales fuera de `.history/{type}/`

---

## A.3. Como se que esta bien (ACCEPTANCE)

### A.3.1 Propiedad SM-1: Idempotencia de Persistencia (Round-Trip)

```
PARA TODO documento doc valido:
  DADO un StateManager sm con directorio vacio
  CUANDO se ejecuta await sm.saveDocument(doc)
  Y luego result = await sm.loadDocument(doc.type)
  ENTONCES JSON.stringify(result) === JSON.stringify(doc)
```

**Verificacion formal**: La serializacion JSON es determinista para el mismo input. `JSON.stringify(doc, null, 2)` seguido de `JSON.parse()` produce un objeto structuralmente identico, verificable con `JSON.stringify` equality. Las propiedades `Date` se serializan como strings ISO y se recuperan como strings (no como objetos Date).

**Nota**: Esta propiedad garantiza que no hay perdida de datos en el ciclo save/load. La comparacion por `JSON.stringify` es valida porque ambos lados pasan por el mismo pipeline de serializacion.

### A.3.2 Propiedad SM-2: Versiones Monotonicamente Crecientes

```
PARA TODO secuencia de documentos [d1, d2, ..., dN] con versiones arbitrarias:
  DADO que se ejecuta saveVersion(di) para cada di
  CUANDO versions = await sm.listVersions(type)
  ENTONCES versions[i] <= versions[i+1] para todo i en [0, N-2]
  Y versions.length === N (asumiendo versiones unicas)
```

**Verificacion**: `listVersions()` aplica `.sort((a, b) => a - b)` al resultado, garantizando orden numerico ascendente independientemente del orden de insercion en el filesystem.

### A.3.3 Propiedad SM-3: Estado Inicial Determinista

```
DADO un StateManager sm con directorio inexistente
CUANDO state = await sm.loadState()
ENTONCES state.currentPhase === Phase.REQUIREMENTS
  Y state.documents es un objeto vacio {}
  Y state.traceability.requirementToDesign es un objeto vacio {}
  Y state.traceability.designToTask es un objeto vacio {}
  Y state.traceability.requirementToTask es un objeto vacio {}
```

### A.3.4 Propiedad SM-4: Aislamiento de updateTaskState

```
PARA TODO TaskDocument con tasks [t1, t2, ..., tN] donde N >= 2:
  DADO que se persiste el documento
  Y se captura snapshot_before = JSON.stringify(tasks.filter(t => t.id !== targetId))
  CUANDO se ejecuta updateTaskState(targetId, newState)
  Y se carga el documento actualizado
  ENTONCES:
    - La task con id === targetId tiene state === newState
    - JSON.stringify(tasks.filter(t => t.id !== targetId)) === snapshot_before
    - Solo la task indicada fue modificada
    - El campo updatedAt del documento cambio
```

**Nota critica**: `updateTaskState` modifica el documento completo re-serializandolo. El aislamiento se garantiza porque solo se muta `task.state` del objeto encontrado por `find()`. Las demas tasks del array permanecen intactas.

### A.3.5 Propiedad SM-5: Unicidad de Archivos de Version

```
PARA TODO documento doc:
  CUANDO se ejecuta saveVersion(doc)
  ENTONCES se crea exactamente un archivo en .history/{doc.type}/
  Y el nombre cumple el patron: /^v\d+_\d+\.json$/
  Y el contenido es JSON.stringify(doc, null, 2)
```

**Unicidad**: El uso de `Date.now()` como sufijo de timestamp garantiza unicidad practica (colisiones solo posibles con llamadas en el mismo milisegundo, lo cual no aplica en uso secuencial normal).

### A.3.6 Propiedad SM-6: Restauracion Exacta de Version

```
PARA TODO documento doc con version V:
  DADO que se ejecuta saveVersion(doc)
  CUANDO restored = await sm.restoreVersion(doc.type, V)
  ENTONCES JSON.stringify(restored) === JSON.stringify(doc)
```

**Nota**: `restoreVersion` busca el primer archivo que comience con `v{V}_`. Si hay multiples archivos con la misma version (por llamadas repetidas a `saveVersion` con el mismo numero de version), retorna el primero segun el orden de `readdir()`, que tipicamente es el mas antiguo por orden de creacion.

### A.3.7 Casos de Prueba Requeridos

| ID | Escenario | Input | Output Esperado | Prioridad |
|----|-----------|-------|-----------------|-----------|
| SM-T01 | Round-trip basico RequirementsDocument | Doc con 1 requirement, 1 criterion | Documento identico tras save/load | Alta |
| SM-T02 | Round-trip con datos complejos | Doc con 5 requirements, multiples criteria con todos los EARSPattern | Documento identico (JSON.stringify equality) | Alta |
| SM-T03 | Load documento inexistente | DocumentType.DESIGN sin archivo previo | null | Alta |
| SM-T04 | Estado inicial sin archivo | loadState() sin state.json | Phase.REQUIREMENTS, documents: {} | Alta |
| SM-T05 | Save/load system state | SystemState con Phase.DESIGN y traceability | Estado identico | Alta |
| SM-T06 | Update task state - happy path | TaskDoc con 3 tasks, update TASK-2 a COMPLETED | Solo TASK-2 cambia, TASK-1 y TASK-3 intactas | Alta |
| SM-T07 | Update task - doc inexistente | updateTaskState sin TaskDocument | Throw "No task document found" | Alta |
| SM-T08 | Update task - id inexistente | updateTaskState con TASK-99 inexistente | Throw "Task TASK-99 not found" | Alta |
| SM-T09 | Save version y list versions | 3 versiones (v1, v2, v3) | listVersions retorna [1, 2, 3] | Alta |
| SM-T10 | Restore version especifica | 2 versiones con contenido diferente | restoreVersion(type, 1) retorna contenido v1 | Alta |
| SM-T11 | Restore version inexistente | restoreVersion(type, 99) | null | Media |
| SM-T12 | List versions sin historial | listVersions sin archivos | [] (array vacio) | Media |
| SM-T13 | Multiples save sobrescriben | saveDocument(v1) luego saveDocument(v2) | loadDocument retorna v2 | Media |
| SM-T14 | Property: round-trip con datos arbitrarios | fast-check arbitrary RequirementsDocument | JSON.stringify equality en 50+ runs | Alta |
| SM-T15 | Property: task state con estados arbitrarios | fast-check arbitrary TaskDocument + TaskState | Task actualizada, demas intactas en 30+ runs | Alta |

### A.3.8 Metricas de Exito

- [ ] Cobertura de branches >= 65%
- [ ] Cobertura de funciones >= 80%
- [ ] Cobertura de lineas >= 80%
- [ ] Cobertura de statements >= 80%
- [ ] Property tests ejecutan >= 50 runs sin fallos (persistence round-trip)
- [ ] Todos los tests pasan en < 30 segundos

### A.3.9 Definition of Done

- [ ] Todas las propiedades SM-1 a SM-6 verificadas con tests
- [ ] Tests unitarios cubriendo todos los escenarios de SM-T01 a SM-T15
- [ ] Property tests con fast-check para SM-1, SM-4, SM-6
- [ ] Todos los tests pasan en CI
- [ ] No hay dependencias circulares con otros modulos

---

## A.4. Que pasa si falla (ERROR HANDLING)

### A.4.1 Errores Esperados

| Codigo | Metodo | Condicion | Respuesta | Accion del Llamador |
|--------|--------|-----------|-----------|---------------------|
| E-SM-001 | `updateTaskState` | No existe TaskDocument en disco | `throw new Error("No task document found when updating task {taskId}")` | Verificar que se haya generado/guardado el TaskDocument antes de actualizar tasks |
| E-SM-002 | `updateTaskState` | Task con el ID indicado no existe en el TaskDocument | `throw new Error("Task {taskId} not found")` | Verificar que el taskId existe en el documento |
| E-SM-003 | `loadDocument` | Archivo no existe o error de lectura | Retorna `null` (swallow de error via catch) | Verificar resultado null antes de operar |
| E-SM-004 | `loadState` | state.json no existe o error de lectura | Retorna `createInitialState()` (swallow de error via catch) | Ninguna, el estado inicial es valido |
| E-SM-005 | `restoreVersion` | Version no encontrada en .history/ | Retorna `null` | Verificar resultado null |
| E-SM-006 | `listVersions` | Directorio .history/{type} no existe | Retorna `[]` (swallow de error via catch) | Ninguna, array vacio es valido |
| E-SM-007 | `saveDocument` | Error de permisos del filesystem | Propaga excepcion nativa de `fs.writeFile` | Verificar permisos del directorio |
| E-SM-008 | `saveVersion` | Error de permisos del filesystem | Propaga excepcion nativa de `fs.writeFile` | Verificar permisos del directorio |

### A.4.2 Estrategia de Fallback

- Si `loadDocument()` falla por cualquier razon -> retorna `null` (el catch no discrimina tipo de error)
- Si `loadState()` falla por cualquier razon -> retorna estado inicial con `Phase.REQUIREMENTS`
- Si `restoreVersion()` no encuentra el archivo -> retorna `null`
- Si `listVersions()` falla al leer directorio -> retorna `[]`

**Observacion importante**: Los metodos de lectura usan `catch` sin discriminar el tipo de error. Esto significa que un JSON corrupto (parse error) se trata igual que un archivo inexistente. Este es un trade-off de diseno aceptado para simplificar el manejo de errores.

### A.4.3 Logging y Monitoreo

- Actualmente no hay logging implementado en StateManager
- Los errores de escritura (`saveDocument`, `saveState`, `saveVersion`) se propagan al caller sin catch
- Los errores de lectura se absorben silenciosamente

### A.4.4 Recuperacion

- **Archivo corrupto**: No hay mecanismo de recuperacion automatico. Un JSON corrupto en `{type}.json` hara que `loadDocument` retorne `null`, perdiendo la referencia al documento. El historial de versiones en `.history/` sirve como backup manual.
- **Estado inconsistente**: Si `saveDocument()` falla a mitad de escritura (crash), el archivo puede quedar corrupto. No hay mecanismo de escritura atomica (write-then-rename).
- **Restauracion de emergencia**: Usar `restoreVersion()` para recuperar una version anterior del documento desde `.history/`.

---

## A.5. Que supuestos tiene (ASSUMPTIONS)

### A.5.1 Precondiciones

- [ ] El proceso tiene permisos de lectura/escritura en el directorio donde se instancia StateManager
- [ ] El filesystem soporta nombres de archivo con caracteres numericos y guiones bajos
- [ ] No hay acceso concurrente al mismo directorio `.sistema-ai/` desde multiples procesos
- [ ] Los documentos pasados a `saveDocument()` son serializables por `JSON.stringify` (no contienen funciones, Symbols, BigInt, etc.)
- [ ] Los IDs de task son unicos dentro de un TaskDocument

### A.5.2 Dependencias

| Dependencia | Tipo | Version | Critica |
|-------------|------|---------|---------|
| `fs/promises` | Node.js built-in | Node 18+ | Si |
| `path` | Node.js built-in | Node 18+ | Si |
| `types.ts` | Modulo interno | - | Si |

### A.5.3 Datos de Entrada Esperados

- **Formato**: Objetos TypeScript que implementan `Document` o sus subtipos
- **Encoding de archivos**: UTF-8
- **Formato de serializacion**: JSON con indentacion de 2 espacios
- **Tamano maximo**: No hay limite explicito, limitado por memoria disponible y filesystem
- **Formato de version**: Entero no negativo (`number`, extraido con regex `\d+`)
- **Formato de timestamp**: `Date.now()` (milisegundos desde epoch)

### A.5.4 Estado del Sistema

- No requiere autenticacion ni permisos especiales mas alla del filesystem
- El directorio `baseDir` se crea automaticamente si no existe (via `ensureDir`)
- El directorio `.history/{type}/` se crea automaticamente al guardar la primera version

---

## A.6. Que limites tiene (CONSTRAINTS)

### A.6.1 Limites Tecnicos

- **Concurrencia**: No soportada. Acceso concurrente puede causar race conditions y corrupcion de datos
- **Atomicidad**: Las escrituras no son atomicas. Un crash durante `fs.writeFile` puede dejar archivos corruptos
- **Tamano de documento**: Limitado por la memoria del proceso Node.js (heap) y el tamano maximo de archivo del filesystem
- **Precision de timestamp**: Milisegundos (`Date.now()`). Dos llamadas a `saveVersion` en el mismo milisegundo pueden producir nombres de archivo diferentes si los numeros de version difieren, pero identicos si version y timestamp coinciden
- **Busqueda de version**: `restoreVersion` busca por prefijo `v{N}_` y retorna el primer match de `readdir()`. El orden de `readdir()` es dependiente del filesystem y no esta garantizado por POSIX

### A.6.2 Limites de Negocio

- Solo soporta tres tipos de documento: `requirements`, `design`, `tasks` (definidos por `DocumentType` enum)
- Las cinco fases del sistema son fijas: `requirements`, `design`, `task_generation`, `execution`, `completed`
- Los cinco estados de task son fijos: `pending`, `in_progress`, `completed`, `failed`, `blocked`
- No hay validacion de transiciones de estado (cualquier TaskState puede transicionar a cualquier otro)

### A.6.3 Limites de Seguridad

- Los archivos JSON se guardan en texto plano sin cifrado
- No hay sanitizacion de paths (un `baseDir` malicioso podria escribir fuera del directorio esperado)
- No hay validacion de schema JSON al cargar (se confia en el cast `as T`)

### A.6.4 Limites de Alcance - Version Actual

- Esta version NO incluye: escritura atomica, locking, validacion de schema, migraciones, compresion, cifrado, garbage collection de versiones
- Consideraciones futuras: implementar write-then-rename para atomicidad, agregar validacion con zod/ajv al cargar

---
---

## PARTE B: TraceabilityManager

### Archivo: `src/traceability-manager.ts`
### Clase: `TraceabilityManager`

---

## B.1. Que debe hacer (MUST DO)

### B.1.1 Objetivo Principal

Gestionar la trazabilidad bidireccional entre los tres niveles del sistema: **Requirements** -> **Design Elements** -> **Tasks**. Permite construir, consultar y reportar los mappings que conectan cada requerimiento con sus elementos de diseno y tareas asociadas, tanto de forma directa como transitiva.

### B.1.2 Funcionalidades Requeridas

- [ ] **linkRequirementToDesign(reqId, designId)**: Crea link requirement -> design element (sin duplicados)
- [ ] **linkDesignToTask(designId, taskId)**: Crea link design element -> task (sin duplicados)
- [ ] **linkRequirementToTask(reqId, taskId)**: Crea link directo requirement -> task (sin duplicados)
- [ ] **getDesignForRequirement(reqId)**: Consulta forward: requirement -> design elements
- [ ] **getTasksForDesign(designId)**: Consulta forward: design -> tasks
- [ ] **getTasksForRequirement(reqId)**: Consulta combinada: directa + transitiva (req->design->tasks)
- [ ] **getRequirementsForDesign(designId)**: Consulta inversa: design -> requirements
- [ ] **getDesignForTask(taskId)**: Consulta inversa: task -> design elements
- [ ] **buildFromDocuments(reqDoc?, designDoc?, taskDoc?)**: Construye mappings desde documentos existentes
- [ ] **generateCoverageReport(requirementIds)**: Genera reporte de cobertura de requerimientos
- [ ] **getMap()**: Retorna copia profunda (structuredClone) del mapa de trazabilidad

### B.1.3 Flujos Principales

```
LINK (cualquiera de los tres metodos link*):
  1. Verificar si el array para el sourceId existe en el mapa
  2. Si no existe: crear array vacio
  3. Verificar si targetId ya esta en el array (deduplicacion)
  4. Si no esta: agregar targetId al array

QUERY FORWARD (getDesignForRequirement, getTasksForDesign):
  1. Buscar sourceId en el mapa correspondiente
  2. Retornar array asociado o [] si no existe

QUERY TRANSITIVA (getTasksForRequirement):
  1. Obtener tasks directas: requirementToTask[reqId] ?? []
  2. Obtener designIds: getDesignForRequirement(reqId)
  3. Para cada designId: obtener tasks via getTasksForDesign(designId)
  4. Combinar sin duplicados (filtrar las que ya estan en directas o en transitivas previas)
  5. Retornar [...directas, ...transitivas]

QUERY INVERSA (getRequirementsForDesign, getDesignForTask):
  1. Iterar sobre TODAS las entries del mapa correspondiente
  2. Si el array de values incluye el targetId: agregar el key al resultado
  3. Retornar resultado

BUILD FROM DOCUMENTS:
  1. Si hay designDoc:
     a. Para cada requirementLink: linkRequirementToDesign(link.requirementId, link.designElementId)
     b. Para cada component: para cada reqId en implementsRequirements: linkRequirementToDesign(reqId, comp.id)
  2. Si hay taskDoc:
     a. Para cada task: para cada designId en implementsDesignElements: linkDesignToTask(designId, task.id)
     b. Para cada task: para cada reqId en implementsRequirements: linkRequirementToTask(reqId, task.id)

GENERATE COVERAGE REPORT:
  1. Para cada requirementId:
     a. designElements = getDesignForRequirement(reqId)
     b. tasks = getTasksForRequirement(reqId)
     c. fullyCovered = designElements.length > 0 AND tasks.length > 0
     d. Si no fullyCovered: agregar a uncovered[]
  2. Calcular totales:
     - coveredByDesign = count(details donde designElements.length > 0)
     - coveredByTasks = count(details donde tasks.length > 0)
  3. Retornar CoverageReport
```

### B.1.4 Inputs y Outputs

| Metodo | Input | Tipo | Requerido | Descripcion |
|--------|-------|------|-----------|-------------|
| `linkRequirementToDesign` | `reqId` | `string` | Si | ID del requirement |
| `linkRequirementToDesign` | `designId` | `string` | Si | ID del design element |
| `linkDesignToTask` | `designId` | `string` | Si | ID del design element |
| `linkDesignToTask` | `taskId` | `string` | Si | ID de la task |
| `linkRequirementToTask` | `reqId` | `string` | Si | ID del requirement |
| `linkRequirementToTask` | `taskId` | `string` | Si | ID de la task |
| `getDesignForRequirement` | `reqId` | `string` | Si | ID del requirement |
| `getTasksForDesign` | `designId` | `string` | Si | ID del design element |
| `getTasksForRequirement` | `reqId` | `string` | Si | ID del requirement |
| `getRequirementsForDesign` | `designId` | `string` | Si | ID del design element |
| `getDesignForTask` | `taskId` | `string` | Si | ID de la task |
| `buildFromDocuments` | `reqDoc` | `RequirementsDocument` | No | Documento de requirements (no usado directamente en mappings) |
| `buildFromDocuments` | `designDoc` | `DesignDocument` | No | Documento de diseno |
| `buildFromDocuments` | `taskDoc` | `TaskDocument` | No | Documento de tareas |
| `generateCoverageReport` | `requirementIds` | `string[]` | Si | Lista de IDs de requirements a evaluar |
| `constructor` | `initial` | `TraceabilityMap` | No | Mapa inicial (default: todo vacio) |

| Metodo | Output | Tipo | Descripcion |
|--------|--------|------|-------------|
| `link*` | - | `void` | Efecto: mapa interno mutado |
| `getDesignForRequirement` | design IDs | `string[]` | Array de IDs o [] |
| `getTasksForDesign` | task IDs | `string[]` | Array de IDs o [] |
| `getTasksForRequirement` | task IDs | `string[]` | Directas + transitivas, sin duplicados |
| `getRequirementsForDesign` | requirement IDs | `string[]` | Resultado de busqueda inversa |
| `getDesignForTask` | design IDs | `string[]` | Resultado de busqueda inversa |
| `buildFromDocuments` | - | `void` | Efecto: mapa interno poblado |
| `generateCoverageReport` | reporte | `CoverageReport` | Reporte con totales y detalles |
| `getMap` | mapa | `TraceabilityMap` | Copia profunda (structuredClone) |

---

## B.2. Que NO debe hacer (MUST NOT)

### B.2.1 Fuera de Alcance

- No persiste los mappings a disco (eso lo hace StateManager via SystemState.traceability)
- No valida que los IDs referenciados existan realmente en los documentos
- No gestiona la eliminacion de links (no hay metodos unlink/remove)
- No soporta versionado de mappings
- No emite eventos ni notificaciones al cambiar mappings

### B.2.2 Anti-patterns Prohibidos

- No crear links duplicados (cada metodo `link*` verifica con `includes()` antes de agregar)
- No retornar referencias mutables al mapa interno desde `getMap()` (debe usar `structuredClone`)
- No retornar undefined en las queries (siempre retornar `[]` si no hay datos)
- No modificar los documentos recibidos en `buildFromDocuments()`
- No mezclar IDs de diferentes niveles en el mismo mapa (reqIds solo en requirementTo*, designIds solo en designTo*)

### B.2.3 Restricciones de Implementacion

- Las queries inversas recorren TODAS las entries del mapa (complejidad O(n) donde n es la cantidad de entries). Esto es aceptable para el volumen esperado del proyecto
- La deduplicacion usa `Array.includes()` (O(n) por busqueda). Aceptable para arrays pequenos
- No usar Set en lugar de Array porque el mapa se serializa a JSON via StateManager y los Sets no son serializables directamente

---

## B.3. Como se que esta bien (ACCEPTANCE)

### B.3.1 Propiedad TM-1: Bidireccionalidad Requirement-Design

```
PARA TODO par (reqId, designId):
  DADO un TraceabilityManager tm vacio
  CUANDO se ejecuta tm.linkRequirementToDesign(reqId, designId)
  ENTONCES:
    tm.getDesignForRequirement(reqId) CONTIENE designId
    Y tm.getRequirementsForDesign(designId) CONTIENE reqId
```

**Formalmente**: Para todo `(r, d)` en el dominio de IDs:
```
linkRequirementToDesign(r, d) =>
  d in getDesignForRequirement(r) AND r in getRequirementsForDesign(d)
```

La bidireccionalidad se garantiza porque:
- `linkRequirementToDesign` escribe en `requirementToDesign[reqId]`
- `getRequirementsForDesign` itera sobre `requirementToDesign` buscando entries que contengan `designId`
- Ambas operan sobre la misma estructura de datos, por lo que la consistencia es inherente

### B.3.2 Propiedad TM-2: Bidireccionalidad Design-Task

```
PARA TODO par (designId, taskId):
  DADO un TraceabilityManager tm vacio
  CUANDO se ejecuta tm.linkDesignToTask(designId, taskId)
  ENTONCES:
    tm.getTasksForDesign(designId) CONTIENE taskId
    Y tm.getDesignForTask(taskId) CONTIENE designId
```

### B.3.3 Propiedad TM-3: Transitividad Requirement-Design-Task

```
PARA TODO tripla (reqId, designId, taskId):
  DADO un TraceabilityManager tm vacio
  CUANDO se ejecuta:
    tm.linkRequirementToDesign(reqId, designId)
    tm.linkDesignToTask(designId, taskId)
  ENTONCES:
    tm.getTasksForRequirement(reqId) CONTIENE taskId
```

**Implementacion**: `getTasksForRequirement` combina:
1. Links directos: `requirementToTask[reqId]`
2. Links transitivos: para cada `designId` en `getDesignForRequirement(reqId)`, obtener `getTasksForDesign(designId)`

La union de ambos conjuntos se retorna sin duplicados.

### B.3.4 Propiedad TM-4: buildFromDocuments Pobla Todos los Mappings

```
DADO:
  - Un DesignDocument con requirementLinks: [{reqId: "REQ-1", designElementId: "COMP-1"}]
    y components: [{id: "COMP-1", implementsRequirements: ["REQ-1"]}]
  - Un TaskDocument con tasks: [{id: "TASK-1", implementsDesignElements: ["COMP-1"],
    implementsRequirements: ["REQ-1"]}]
CUANDO se ejecuta tm.buildFromDocuments(undefined, designDoc, taskDoc)
ENTONCES:
  tm.getDesignForRequirement("REQ-1") CONTIENE "COMP-1"
  tm.getTasksForDesign("COMP-1") CONTIENE "TASK-1"
  tm.getTasksForRequirement("REQ-1") CONTIENE "TASK-1" (directo y/o transitivo)
```

**Fuentes de mapping en buildFromDocuments**:

| Fuente | Mapa destino | Iteracion |
|--------|-------------|-----------|
| `designDoc.requirementLinks[].{requirementId, designElementId}` | `requirementToDesign` | Cada link |
| `designDoc.components[].{id, implementsRequirements[]}` | `requirementToDesign` | Cada componente x cada reqId |
| `taskDoc.tasks[].{id, implementsDesignElements[]}` | `designToTask` | Cada task x cada designId |
| `taskDoc.tasks[].{id, implementsRequirements[]}` | `requirementToTask` | Cada task x cada reqId |

### B.3.5 Propiedad TM-5: Cobertura Correcta en generateCoverageReport

```
DADO un TraceabilityManager con mappings arbitrarios
CUANDO report = tm.generateCoverageReport(requirementIds)
ENTONCES:
  report.totalRequirements === requirementIds.length

  Para cada reqId en requirementIds:
    Si getDesignForRequirement(reqId).length > 0 Y getTasksForRequirement(reqId).length > 0:
      => detail.fullyCovered === true
      => reqId NO esta en report.uncoveredRequirements
    Si NO:
      => detail.fullyCovered === false
      => reqId SI esta en report.uncoveredRequirements

  report.coveredByDesign === count(details donde designElements.length > 0)
  report.coveredByTasks === count(details donde tasks.length > 0)
```

### B.3.6 Propiedad TM-6: Invariante de Consistencia de Mappings Inversos

```
PARA TODO estado del TraceabilityManager despues de cualquier secuencia de operaciones link*:

  INVARIANTE 1 (Requirement-Design):
    Para todo reqId, designId:
      designId in getDesignForRequirement(reqId)
      SI Y SOLO SI
      reqId in getRequirementsForDesign(designId)

  INVARIANTE 2 (Design-Task):
    Para todo designId, taskId:
      taskId in getTasksForDesign(designId)
      SI Y SOLO SI
      designId in getDesignForTask(taskId)
```

**Por que se cumple**: Las queries inversas (`getRequirementsForDesign`, `getDesignForTask`) no usan una estructura de datos separada. Recorren el mapa forward buscando coincidencias. Por lo tanto, la consistencia es **inherente** al diseno: no es posible que exista A->B sin que la query inversa encuentre B->A, porque ambas leen los mismos datos.

**Consecuencia**: No puede existir un estado donde `getDesignForRequirement("REQ-1")` contiene `"COMP-1"` pero `getRequirementsForDesign("COMP-1")` no contiene `"REQ-1"`. Esto seria una violacion del invariante y un bug en la implementacion.

### B.3.7 Propiedad TM-7: Deduplicacion

```
PARA TODO par (sourceId, targetId) y para todo metodo link*:
  DADO que se ejecuta link*(sourceId, targetId) N veces (N >= 1)
  ENTONCES la query forward retorna un array que contiene targetId exactamente UNA vez
```

### B.3.8 Propiedad TM-8: Aislamiento de getMap

```
DADO un TraceabilityManager tm con mappings
CUANDO map = tm.getMap()
Y se modifica map.requirementToDesign["REQ-X"] = ["HACKED"]
ENTONCES tm.getDesignForRequirement("REQ-X") NO contiene "HACKED"
  (el mapa retornado es una copia independiente)
```

### B.3.9 Casos de Prueba Requeridos

| ID | Escenario | Input | Output Esperado | Prioridad |
|----|-----------|-------|-----------------|-----------|
| TM-T01 | Forward query req->design | link(REQ-1, COMP-1), link(REQ-1, COMP-2) | getDesignForRequirement(REQ-1) = [COMP-1, COMP-2] | Alta |
| TM-T02 | Forward query design->task | link(COMP-1, TASK-1) | getTasksForDesign(COMP-1) = [TASK-1] | Alta |
| TM-T03 | Query para ID inexistente | getDesignForRequirement(REQ-999) | [] | Alta |
| TM-T04 | Transitividad req->design->task | link req->design, link design->task | getTasksForRequirement contiene task | Alta |
| TM-T05 | Directa + transitiva combinadas | link req->task directa + link req->design->task | getTasksForRequirement contiene ambas | Alta |
| TM-T06 | Reverse query design->requirements | link(REQ-1, COMP-1), link(REQ-2, COMP-1) | getRequirementsForDesign(COMP-1) = [REQ-1, REQ-2] | Alta |
| TM-T07 | Reverse query task->design | link(COMP-1, TASK-1), link(COMP-2, TASK-1) | getDesignForTask(TASK-1) = [COMP-1, COMP-2] | Alta |
| TM-T08 | Deduplicacion de links | link(REQ-1, COMP-1) x2 | getDesignForRequirement(REQ-1) = [COMP-1] (una vez) | Alta |
| TM-T09 | Coverage report - fully covered | req->design Y req->task | fullyCovered = true, uncovered = [] | Alta |
| TM-T10 | Coverage report - uncovered | REQ-2 sin links | uncovered contiene REQ-2, fullyCovered = false | Alta |
| TM-T11 | buildFromDocuments con design + task docs | Docs con links | Todos los mappings poblados | Alta |
| TM-T12 | buildFromDocuments solo con design doc | Solo designDoc | Solo requirementToDesign poblado | Media |
| TM-T13 | buildFromDocuments sin documentos | undefined, undefined, undefined | Mappings vacios | Media |
| TM-T14 | getMap retorna copia independiente | Modificar resultado de getMap | Estado interno no afectado | Media |
| TM-T15 | Property: bidireccionalidad con datos arbitrarios | fast-check pairs arbitrarios | Forward implica reverse para 100+ runs | Alta |
| TM-T16 | Coverage report - parcialmente cubierto | req con design pero sin tasks | coveredByDesign=1, coveredByTasks=0, fullyCovered=false | Alta |

### B.3.10 Metricas de Exito

- [ ] Cobertura de branches >= 65%
- [ ] Cobertura de funciones >= 80%
- [ ] Cobertura de lineas >= 80%
- [ ] Cobertura de statements >= 80%
- [ ] Property tests ejecutan >= 100 runs sin fallos (bidireccionalidad)
- [ ] Todos los tests pasan en < 10 segundos

### B.3.11 Definition of Done

- [ ] Todas las propiedades TM-1 a TM-8 verificadas con tests
- [ ] Tests unitarios cubriendo todos los escenarios de TM-T01 a TM-T16
- [ ] Property tests con fast-check para TM-1, TM-2, TM-6
- [ ] Todos los tests pasan en CI
- [ ] No hay dependencias circulares con otros modulos

---

## B.4. Que pasa si falla (ERROR HANDLING)

### B.4.1 Errores Esperados

| Codigo | Metodo | Condicion | Respuesta | Accion del Llamador |
|--------|--------|-----------|-----------|---------------------|
| E-TM-001 | `get*` queries | ID no existe en el mapa | Retorna `[]` (array vacio) | Verificar length del resultado |
| E-TM-002 | `buildFromDocuments` | `designDoc` es undefined | Se salta el bloque de design links | Ninguna, es comportamiento esperado |
| E-TM-003 | `buildFromDocuments` | `taskDoc` es undefined | Se salta el bloque de task links | Ninguna, es comportamiento esperado |
| E-TM-004 | `buildFromDocuments` | `designDoc.requirementLinks` contiene IDs que no existen en components | Links se crean de todas formas (no hay validacion) | Verificar consistencia de documentos antes de llamar |
| E-TM-005 | `getMap` | Estado interno vacio | Retorna `{ requirementToDesign: {}, designToTask: {}, requirementToTask: {} }` | Ninguna, objeto vacio es valido |

### B.4.2 Estrategia de Fallback

- TraceabilityManager no tiene operaciones que puedan fallar de forma catastrofica (no I/O, no async)
- Todas las queries retornan arrays vacios como fallback natural
- Si `buildFromDocuments` recibe documentos con datos inconsistentes, crea los links de todas formas sin validar existencia de IDs

### B.4.3 Logging y Monitoreo

- No hay logging implementado en TraceabilityManager
- Los warnings sobre requirements no cubiertos se reportan via `generateCoverageReport()`, no via logs

### B.4.4 Recuperacion

- TraceabilityManager es stateful en memoria pero no persiste. Para recuperar, reconstruir desde documentos usando `buildFromDocuments()`
- Si los mappings se corrompen en `SystemState.traceability` (persistido por StateManager), crear un nuevo TraceabilityManager y llamar a `buildFromDocuments()` con los documentos actuales

---

## B.5. Que supuestos tiene (ASSUMPTIONS)

### B.5.1 Precondiciones

- [ ] Los IDs (reqId, designId, taskId) son strings no vacios
- [ ] Los IDs son unicos dentro de su tipo (no hay dos requirements con el mismo ID)
- [ ] Los documentos pasados a `buildFromDocuments()` tienen la estructura correcta segun los tipos de TypeScript
- [ ] Los campos `implementsRequirements`, `implementsDesignElements`, y `requirementLinks` de los documentos contienen IDs validos (o al menos strings no vacios)

### B.5.2 Dependencias

| Dependencia | Tipo | Version | Critica |
|-------------|------|---------|---------|
| `types.ts` | Modulo interno | - | Si |
| `structuredClone` | Runtime global | Node 17+ / ES2022 | Si (para `getMap()`) |

### B.5.3 Datos de Entrada Esperados

- **IDs**: Strings que siguen el patron `{PREFIX}-{NUMBER}` (ej: `REQ-1`, `COMP-1`, `TASK-1`), pero el codigo no valida este formato
- **Documentos**: Objetos que implementan `DesignDocument` y `TaskDocument` con los campos esperados

### B.5.4 Estado del Sistema

- No requiere persistencia previa
- Puede inicializarse vacio (constructor sin parametros) o con un `TraceabilityMap` existente (ej: cargado desde `SystemState`)
- Es un componente en memoria puro (no I/O)

---

## B.6. Que limites tiene (CONSTRAINTS)

### B.6.1 Limites Tecnicos

- **Complejidad de queries inversas**: O(n) donde n es la cantidad total de entries en el mapa. Para cada query inversa, se itera sobre todas las entries y se verifica inclusion con `Array.includes()`. Esto es O(n * m) donde m es el tamano promedio de los arrays
- **Complejidad de getTasksForRequirement**: O(d * t) donde d es el numero de design elements vinculados y t el promedio de tasks por design. Mas las tasks directas
- **Deduplicacion con includes()**: O(n) por busqueda. Para arrays muy grandes (>1000 elements), considerar usar Set internamente y convertir a Array al serializar
- **structuredClone en getMap()**: Copia profunda del mapa completo. Para mapas muy grandes, podria ser costoso

### B.6.2 Limites de Negocio

- Solo soporta tres niveles de trazabilidad: Requirement -> Design -> Task
- No soporta links entre requirements (inter-requirement traceability)
- No soporta links entre tasks (inter-task traceability, las dependencias se gestionan en TaskDocument.dependencyGraph)
- La cobertura se define como "fully covered" solo si un requirement tiene AL MENOS un design element Y al menos una task

### B.6.3 Limites de Seguridad

- No hay validacion de IDs (cualquier string se acepta)
- No hay control de acceso a los mappings
- `getMap()` protege contra mutacion externa via `structuredClone`

### B.6.4 Limites de Alcance - Version Actual

- Esta version NO incluye: eliminacion de links, actualizacion de links, busqueda por patrones, paginacion de resultados, eventos de cambio
- Consideraciones futuras: agregar metodos `unlinkRequirementToDesign`, `clearMappings`, evento `onChange` para notificar al Orchestrator

---
---

## PARTE C: Interaccion entre StateManager y TraceabilityManager

### C.1 Flujo de Integracion

```
1. TraceabilityManager construye mappings en memoria
   tm.buildFromDocuments(reqDoc, designDoc, taskDoc)

2. StateManager persiste los mappings como parte del SystemState
   const state: SystemState = {
     currentPhase: Phase.EXECUTION,
     documents: { requirements: reqDoc, design: designDoc, tasks: taskDoc },
     traceability: tm.getMap(),  // <-- snapshot del mapa
   };
   await stateManager.saveState(state);

3. Al restaurar, se reconstruye el TraceabilityManager desde el mapa persistido
   const state = await stateManager.loadState();
   const tm = new TraceabilityManager(state.traceability);
```

### C.2 Propiedad de Integracion: Round-Trip de Trazabilidad

```
DADO:
  - Un TraceabilityManager tm1 con mappings arbitrarios
  - map1 = tm1.getMap()
  - Se persiste map1 como parte de SystemState via StateManager
CUANDO:
  - Se carga el SystemState desde disco
  - Se crea tm2 = new TraceabilityManager(loadedState.traceability)
  - map2 = tm2.getMap()
ENTONCES:
  JSON.stringify(map1) === JSON.stringify(map2)
```

### C.3 Contrato de Separacion de Responsabilidades

| Responsabilidad | StateManager | TraceabilityManager |
|-----------------|-------------|---------------------|
| Persistencia a disco | Si | No |
| Lectura del filesystem | Si | No |
| Logica de mappings | No | Si |
| Queries de trazabilidad | No | Si |
| Formato de serializacion | JSON | N/A (en memoria) |
| Creacion de directorios | Si | No |
| Validacion de IDs | No | No |
| Reporte de cobertura | No | Si |

---

## Anexos

### A. Glosario

| Termino | Definicion |
|---------|------------|
| **Document** | Interfaz base con id, type, version, timestamps, approved, content |
| **RequirementsDocument** | Document con array de Requirement (user stories + acceptance criteria EARS) |
| **DesignDocument** | Document con components, data models, requirement links |
| **TaskDocument** | Document con tasks y dependency graph |
| **SystemState** | Estado global: fase actual, documentos, execution state, traceability map |
| **TraceabilityMap** | Record con tres mappings: requirementToDesign, designToTask, requirementToTask |
| **CoverageReport** | Reporte con totales, uncovered requirements, y detalles por requirement |
| **Phase** | Enum de fases: requirements, design, task_generation, execution, completed |
| **TaskState** | Enum de estados: pending, in_progress, completed, failed, blocked |
| **DocumentType** | Enum de tipos: requirements, design, tasks |
| **Round-trip** | Propiedad donde save(x) seguido de load() retorna datos equivalentes a x |
| **Bidireccionalidad** | Si A->B existe, la query inversa de B debe encontrar A |
| **Transitividad** | Si A->B y B->C, entonces la query de A debe encontrar C |
| **EARS** | Easy Approach to Requirements Syntax (patron para acceptance criteria) |

### B. Referencias

- Estructura del proyecto: `d:\repos\gestor de tareas\agents.md`
- Tipos y modelos: `d:\repos\gestor de tareas\src\types.ts`
- Implementacion StateManager: `d:\repos\gestor de tareas\src\state-manager.ts`
- Implementacion TraceabilityManager: `d:\repos\gestor de tareas\src\traceability-manager.ts`
- Tests unitarios StateManager: `d:\repos\gestor de tareas\tests\unit\state-manager.test.ts`
- Tests unitarios TraceabilityManager: `d:\repos\gestor de tareas\tests\unit\traceability-manager.test.ts`
- Property tests persistencia: `d:\repos\gestor de tareas\tests\properties\persistence.property.test.ts`
- Property tests trazabilidad: `d:\repos\gestor de tareas\tests\properties\traceability.property.test.ts`

### C. Relacion Propiedades del Contrato con Tests Existentes

| Propiedad del Contrato | Test Existente | Archivo |
|------------------------|---------------|---------|
| SM-1 (Idempotencia) | Property 17: Document Persistence Round-Trip | `persistence.property.test.ts` |
| SM-2 (Versiones monotonicamente crecientes) | "lists available versions" | `state-manager.test.ts` |
| SM-3 (Estado inicial) | "returns initial state when no state file exists" | `state-manager.test.ts` |
| SM-4 (Aislamiento updateTaskState) | Property 18: Task State Persistence | `persistence.property.test.ts` |
| SM-5 (Unicidad archivos version) | "saves and restores document versions" | `state-manager.test.ts` |
| SM-6 (Restauracion exacta) | Property 20: Version Restoration Round-Trip | `persistence.property.test.ts` |
| TM-1 (Bidireccionalidad req-design) | Property 8: Bidirectional Traceability Consistency | `traceability.property.test.ts` |
| TM-2 (Bidireccionalidad design-task) | Property 8: Bidirectional Traceability Consistency | `traceability.property.test.ts` |
| TM-3 (Transitividad) | "gets tasks for requirement transitively" | `traceability-manager.test.ts` |
| TM-4 (buildFromDocuments) | "builds mappings from design and task documents" | `traceability-manager.test.ts` |
| TM-5 (Coverage report) | "generates coverage report" | `traceability-manager.test.ts` |
| TM-6 (Invariante consistencia) | Property 8: Bidirectional Traceability Consistency | `traceability.property.test.ts` |
| TM-7 (Deduplicacion) | "does not duplicate links" | `traceability-manager.test.ts` |
| TM-8 (Aislamiento getMap) | No existe test explicito | **Pendiente** |

### D. Gaps Identificados (Tests Pendientes)

| ID | Propiedad | Descripcion del Gap | Prioridad |
|----|-----------|---------------------|-----------|
| GAP-01 | SM-1 | El property test existente verifica campos individuales, no JSON.stringify equality completa | Media |
| GAP-02 | SM-4 | El property test no verifica explicitamente que OTRAS tasks no fueron modificadas | Alta |
| GAP-03 | SM-5 | No hay test que verifique el formato del nombre de archivo `v{N}_{timestamp}.json` con regex | Media |
| GAP-04 | TM-8 | No hay test que verifique que `getMap()` retorna copia independiente (mutacion externa no afecta estado interno) | Media |
| GAP-05 | TM-5 | No hay property test para la generacion de coverage report con datos arbitrarios | Baja |
| GAP-06 | Integracion | No hay test que verifique el round-trip completo TraceabilityManager -> StateManager -> TraceabilityManager | Alta |

### E. Historial de Cambios

| Version | Fecha | Autor | Cambios |
|---------|-------|-------|---------|
| 1.0 | 2026-02-14 | Claude Opus 4.6 | Version inicial del contrato |
