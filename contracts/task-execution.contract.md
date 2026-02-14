# Contrato: TaskGenerator y TaskExecutor

> **Version**: 1.0
> **Fecha**: 2026-02-14
> **Estado**: Draft
> **Autor**: Claude Opus 4.6 (Specification Architect)
> **Proyecto**: Sistema AI con Claude SDK
> **Archivos fuente**: `src/task-generator.ts`, `src/task-executor.ts`, `src/types.ts`

## Resumen Ejecutivo

Este contrato especifica el comportamiento de dos modulos centrales del Sistema AI con Claude SDK: **TaskGenerator**, que transforma un DesignDocument aprobado en un TaskDocument con tareas ordenadas topologicamente, y **TaskExecutor**, que ejecuta dichas tareas secuencialmente respetando dependencias, gestionando transiciones de estado y notificando progreso mediante callbacks. Juntos forman el pipeline de generacion-ejecucion de la fase 3 y 4 del flujo principal del orquestador.

---

## MODULO 1: TaskGenerator

### 1. Que debe hacer (MUST DO)

#### 1.1 Objetivo Principal

Recibir un `DesignDocument` aprobado y, mediante interaccion con Claude SDK, producir un `TaskDocument` que contenga tareas de implementacion ordenadas por dependencias, con un grafo de dependencias valido (DAG) y trazabilidad hacia los elementos de diseno.

#### 1.2 Funcionalidades Requeridas

- [ ] **FG-01**: Validar que el `DesignDocument` de entrada tiene `approved === true`
  - Si no esta aprobado, lanzar `Error('Cannot generate tasks: design document is not approved')`
- [ ] **FG-02**: Enviar el diseno a Claude SDK con el prompt de sistema correcto y parsear la respuesta JSON
  - El prompt de sistema define el schema esperado con campos: id, title, description, priority, dependencies, implementsRequirements, implementsDesignElements, acceptanceCriteria
- [ ] **FG-03**: Construir un array de `Task[]` a partir de la respuesta
  - Cada task debe tener `state: TaskState.PENDING` al momento de creacion
  - Cada task debe tener un `id` unico con formato `TASK-N` donde N es un entero secuencial
  - Cada task debe tener `title`, `description` no vacios
  - Cada task debe referenciar al menos 1 design element via `implementsDesignElements`
  - Cada task debe tener `acceptanceCriteria` con al menos 1 elemento
- [ ] **FG-04**: Analizar dependencias y construir `DependencyGraph`
  - `nodes`: array de todos los task IDs
  - `edges`: array de `DependencyEdge` donde `from` es la task dependiente y `to` es la dependencia
  - Todos los `from` y `to` en edges deben existir en `nodes`
  - Las edges con `to` que no existen en `nodes` deben ser descartadas silenciosamente
  - Tipo de edge por defecto: `DependencyType.HARD`
- [ ] **FG-05**: Calcular orden de ejecucion mediante Kahn's algorithm (ordenamiento topologico)
  - Las dependencias de cada task deben aparecer antes que la task en el array resultante
  - Cuando hay multiples tasks elegibles (in-degree = 0), priorizar por campo `priority` (menor = mayor prioridad)
- [ ] **FG-06**: Manejar ciclos en dependencias
  - Si el grafo contiene ciclos, las tasks involucradas en el ciclo deben ser marcadas como `TaskState.BLOCKED` y appendeadas al final del array ordenado
- [ ] **FG-07**: Retornar un `TaskDocument` completo con:
  - `id`: string unico generado
  - `type`: `DocumentType.TASKS`
  - `version`: 1
  - `createdAt` y `updatedAt`: ISO 8601 timestamps
  - `approved`: false (requiere aprobacion del usuario)
  - `content`: respuesta raw de Claude
  - `tasks`: array ordenado topologicamente
  - `dependencyGraph`: grafo construido

#### 1.3 Flujos Principales

```
[DesignDocument aprobado]
        |
        v
  Validar approved === true ---- NO ----> throw Error
        |
       YES
        v
  Serializar design a JSON
        |
        v
  Enviar prompt a ClaudeSDKClient.sendPrompt()
        |
        v
  Parsear respuesta JSON (extraer { tasks: [...] })
        |
        v
  Mapear tasks con state = PENDING
        |
        v
  analyzeDependencies() --> DependencyGraph
        |
        v
  calculateExecutionOrder() --> Task[] ordenado (Kahn's)
        |                           |
        |                  Ciclos detectados?
        |                    /          \
        |                  NO           YES
        |                  |              |
        |            [orden OK]    [marcar BLOCKED]
        |                  \          /
        v                   v        v
  Construir TaskDocument { tasks, dependencyGraph }
        |
        v
  [Retornar TaskDocument]
```

#### 1.4 Inputs y Outputs

**generate(design)**

| Input | Tipo | Requerido | Descripcion |
|-------|------|-----------|-------------|
| design | `DesignDocument` | Si | Documento de diseno aprobado con componentes, dataModels y requirementLinks |

| Output | Tipo | Descripcion |
|--------|------|-------------|
| TaskDocument | `Promise<TaskDocument>` | Documento con tasks ordenadas y grafo de dependencias |

**analyzeDependencies(tasks)**

| Input | Tipo | Requerido | Descripcion |
|-------|------|-----------|-------------|
| tasks | `Task[]` | Si | Array de tasks con campo `dependencies` |

| Output | Tipo | Descripcion |
|--------|------|-------------|
| DependencyGraph | `DependencyGraph` | Grafo con nodes (IDs) y edges (from/to/type) |

**calculateExecutionOrder(tasks)**

| Input | Tipo | Requerido | Descripcion |
|-------|------|-----------|-------------|
| tasks | `Task[]` | Si | Array de tasks con dependencias |

| Output | Tipo | Descripcion |
|--------|------|-------------|
| Task[] | `Task[]` | Tasks ordenadas topologicamente; ciclicas marcadas BLOCKED |

**assignPriorities(tasks, depGraph)**

| Input | Tipo | Requerido | Descripcion |
|-------|------|-----------|-------------|
| tasks | `Task[]` | Si | Array de tasks |
| depGraph | `DependencyGraph` | Si | Grafo de dependencias |

| Output | Tipo | Descripcion |
|--------|------|-------------|
| Task[] | `Task[]` | Tasks con prioridades asignadas (1 = mas alta, 10 = mas baja) |

---

### 2. Que NO debe hacer (MUST NOT)

#### 2.1 Fuera de Alcance

- No ejecutar las tareas generadas (eso es responsabilidad de TaskExecutor)
- No aprobar automaticamente el TaskDocument (requiere intervencion del usuario via Orchestrator)
- No persistir el TaskDocument en disco (eso es responsabilidad de StateManager)
- No validar el contenido del codigo generado

#### 2.2 Anti-patterns Prohibidos

- No generar tasks con IDs duplicados -> Cada task.id debe ser unico dentro del TaskDocument
- No crear edges en el grafo referenciando nodos inexistentes -> Las dependencias a IDs no presentes se ignoran
- No lanzar excepcion por ciclos en el grafo -> Los ciclos se manejan marcando tasks como BLOCKED
- No mutar el DesignDocument de entrada -> Es un parametro de solo lectura
- No hacer retry automatico si Claude falla -> La responsabilidad de retry es del orquestador

#### 2.3 Restricciones de Implementacion

- No usar recursion para el ordenamiento topologico; usar Kahn's algorithm (BFS con cola)
- No asumir que Claude retorna JSON puro; siempre intentar extraer JSON con regex `/\{[\s\S]*"tasks"[\s\S]*\}/`
- No asumir orden especifico en la respuesta de Claude; la ordenacion la hace calculateExecutionOrder

---

### 3. Como se que esta bien (ACCEPTANCE)

#### 3.1 Criterios de Aceptacion

```gherkin
Escenario: Generacion exitosa de tasks
  DADO un DesignDocument con approved = true y al menos 1 componente
  CUANDO se invoca generate(design)
  ENTONCES retorna un TaskDocument con:
    - Al menos 1 Task
    - Cada task con state = "pending" (o "blocked" si hay ciclo)
    - Cada task con id unico formato TASK-N
    - Cada task con title y description no vacios
    - Cada task con al menos 1 elemento en implementsDesignElements
    - Cada task con al menos 1 elemento en acceptanceCriteria
    - dependencyGraph.nodes contiene todos los task IDs
    - dependencyGraph.edges solo referencia nodos existentes
    - approved = false
    - type = "tasks"

Escenario: Rechazo de design no aprobado
  DADO un DesignDocument con approved = false
  CUANDO se invoca generate(design)
  ENTONCES lanza Error con mensaje que contiene "not approved"

Escenario: Respuesta JSON invalida de Claude
  DADO un DesignDocument aprobado
  CUANDO Claude retorna una respuesta que no contiene JSON valido con "tasks"
  ENTONCES lanza Error con mensaje "Could not parse tasks from Claude response"

Escenario: Respuesta con JSON malformado
  DADO un DesignDocument aprobado
  CUANDO Claude retorna JSON con sintaxis invalida
  ENTONCES lanza Error con mensaje "Invalid JSON in Claude response for tasks"

Escenario: Dependencias con ciclo
  DADO tasks donde A depende de B y B depende de A
  CUANDO se invoca calculateExecutionOrder(tasks)
  ENTONCES ambas tasks aparecen en el resultado
    Y ambas tienen state = "blocked"

Escenario: Orden topologico correcto
  DADO tasks con cadena de dependencias A -> B -> C
  CUANDO se invoca calculateExecutionOrder(tasks)
  ENTONCES el indice de A < indice de B < indice de C en el array resultante
```

#### 3.2 Casos de Prueba Requeridos

| ID | Escenario | Input | Output Esperado | Prioridad |
|----|-----------|-------|-----------------|-----------|
| TG-T01 | Design aprobado con 2 componentes | DesignDocument approved=true, 2 components | TaskDocument con >= 2 tasks, state pending | Alta |
| TG-T02 | Design no aprobado | DesignDocument approved=false | Error "not approved" | Alta |
| TG-T03 | Grafo sin ciclos | Tasks: A->B->C (cadena lineal) | Orden: [A, B, C] | Alta |
| TG-T04 | Grafo con ciclo | Tasks: A->B, B->A | Tasks A y B marcadas BLOCKED | Alta |
| TG-T05 | Dependencia a ID inexistente | Task X depende de TASK-999 | Edge descartada, no error | Media |
| TG-T06 | Tasks sin dependencias | 3 tasks independientes | Las 3 ordenadas por prioridad | Media |
| TG-T07 | Claude retorna texto mixto con JSON embebido | "Sure! Here is: {tasks:[...]}" | JSON parseado correctamente | Media |
| TG-T08 | Claude retorna basura | "No puedo hacer eso" | Error de parsing | Media |
| TG-T09 | Asignacion de prioridades | Tasks con diferentes cantidades de dependientes | Tasks con mas dependientes tienen menor numero de prioridad | Baja |
| TG-T10 | Property: dependencias antes que dependientes | N tasks en cadena (2-10) | Para todo i, dep[i] < dep[i+1] en indices | Alta |

#### 3.3 Metricas de Exito

- [ ] 100% de tests unitarios pasando en `tests/unit/task-generator.test.ts`
- [ ] 100% de tests de propiedades pasando en `tests/properties/task-execution.property.test.ts`
- [ ] Cobertura de branches >= 65%
- [ ] Cobertura de funciones >= 80%
- [ ] Cobertura de lineas >= 80%

#### 3.4 Definition of Done

- [ ] Codigo implementado en `src/task-generator.ts`
- [ ] Tests unitarios en `tests/unit/task-generator.test.ts` pasando
- [ ] Tests de propiedades en `tests/properties/task-execution.property.test.ts` pasando
- [ ] Todos los criterios de aceptacion verificados
- [ ] `npm run build` compila sin errores
- [ ] Code review aprobado

---

### 4. Que pasa si falla (ERROR HANDLING)

#### 4.1 Errores Esperados

| Codigo | Condicion | Respuesta | Accion de Usuario |
|--------|-----------|-----------|-------------------|
| ERR_DESIGN_NOT_APPROVED | design.approved === false | `Error('Cannot generate tasks: design document is not approved')` | Aprobar el DesignDocument antes de generar tasks |
| ERR_PARSE_NO_JSON | Respuesta de Claude no contiene patron JSON con "tasks" | `Error('Could not parse tasks from Claude response')` | Reintentar la generacion o modificar el prompt |
| ERR_PARSE_INVALID_JSON | JSON encontrado pero sintacticamente invalido | `Error('Invalid JSON in Claude response for tasks')` | Reintentar la generacion |
| ERR_CLAUDE_TIMEOUT | ClaudeSDKClient timeout en sendPrompt | Error propagado del cliente | Verificar conectividad y reintentar |

#### 4.2 Estrategia de Fallback

- Si Claude no responde: el error se propaga al Orchestrator, que puede mostrar el error al usuario y ofrecer reintentar
- Si hay ciclos en el grafo: NO es un error fatal; las tasks ciclicas se marcan BLOCKED y se incluyen al final del array
- Si una dependencia referencia un ID inexistente: se descarta silenciosamente (no se crea edge)

#### 4.3 Logging y Monitoreo

- Nivel ERROR: fallo de parsing, design no aprobado
- Nivel WARN: dependencias a IDs inexistentes descartadas, ciclos detectados
- Nivel INFO: cantidad de tasks generadas, cantidad de edges en grafo

#### 4.4 Recuperacion

- Retry policy: no implementada en TaskGenerator; es responsabilidad del Orchestrator
- Circuit breaker: no aplica directamente
- Rollback: no aplica; el TaskDocument no se persiste hasta que StateManager lo guarda

---

### 5. Que supuestos tiene (ASSUMPTIONS)

#### 5.1 Precondiciones

- [ ] Existe un `DesignDocument` con `approved === true`
- [ ] El `DesignDocument` contiene al menos 1 elemento en `components[]`
- [ ] `ClaudeSDKClient` esta configurado y operativo (API key o CLI disponible)
- [ ] La respuesta de Claude contiene un objeto JSON con la clave `"tasks"` que es un array

#### 5.2 Dependencias

| Dependencia | Tipo | Version | Critica |
|-------------|------|---------|---------|
| ClaudeSDKClient | Servicio interno | N/A | Si |
| DesignDocument | Tipo de datos (types.ts) | N/A | Si |
| TaskDocument | Tipo de datos (types.ts) | N/A | Si |
| DependencyGraph | Tipo de datos (types.ts) | N/A | Si |

#### 5.3 Datos de Entrada Esperados

- Formato: `DesignDocument` (TypeScript interface)
- Campos criticos de DesignDocument: `components[]`, `dataModels[]`, `requirementLinks[]`
- La respuesta de Claude es un string que contiene JSON embebido

#### 5.4 Estado del Sistema

- Fase actual del Orchestrator: `Phase.TASK_GENERATION`
- El DesignDocument ha sido aprobado por el usuario en la fase anterior

---

### 6. Que limites tiene (CONSTRAINTS)

#### 6.1 Limites Tecnicos

- Tiempo de respuesta: dependiente de la latencia de Claude SDK (tipicamente 5-30 segundos)
- Tamano de payload a Claude: limitado por el modelo (200k tokens para Claude)
- El regex de parsing `\{[\s\S]*"tasks"[\s\S]*\}` es greedy y puede fallar con respuestas que contengan multiples objetos JSON anidados

#### 6.2 Limites de Negocio

- Las tasks generadas requieren aprobacion humana antes de ejecucion
- El flujo es lineal: Requirements -> Design -> Tasks -> Execution
- No se permite generacion parcial de tasks; es todo o nada

#### 6.3 Limites de Seguridad

- No se ejecuta codigo generado por Claude en esta fase
- No se persisten credenciales en el TaskDocument

#### 6.4 Limites de Alcance

- Esta version NO incluye: generacion paralela de tasks, task splitting, estimacion de esfuerzo
- Consideraciones futuras: soporte para DependencyType.SOFT y DependencyType.CONFLICT en calculateExecutionOrder

---
---

## MODULO 2: TaskExecutor

### 1. Que debe hacer (MUST DO)

#### 1.1 Objetivo Principal

Ejecutar secuencialmente un array de `Task[]` ordenadas topologicamente, gestionando transiciones de estado (`pending -> in_progress -> completed|failed`), bloqueando tareas cuyas dependencias no se cumplan, notificando progreso mediante callbacks, y persistiendo el estado despues de cada ejecucion.

#### 1.2 Funcionalidades Requeridas

- [ ] **FE-01**: `canExecute(task, completedTaskIds)` - Determinar si una task puede ejecutarse
  - Retorna `false` si `task.state === COMPLETED`
  - Retorna `false` si `task.state === BLOCKED`
  - Retorna `true` solo si todas las dependencias de la task estan en `completedTaskIds`
  - Retorna `false` si alguna dependencia no esta en `completedTaskIds`
- [ ] **FE-02**: `executeTask(task, design)` - Ejecutar una task individual
  - Transicion de estado: `task.state = TaskState.IN_PROGRESS` al inicio
  - Invocar `callbacks.onTaskStart(task)` al inicio
  - Construir `CodeSpec` con contexto de diseno relevante (componentes referenciados por `implementsDesignElements`)
  - Invocar `client.generateCode(spec)` para obtener el codigo
  - Invocar `validator.validate(task, result, design)` para validar el resultado
  - Invocar `callbacks.onValidation(task, validation)` despues de validar
  - Si validacion exitosa: `task.state = COMPLETED`, guardar codigo y resultado de validacion, `callbacks.onTaskComplete(task, result)`
  - Si validacion fallida: `task.state = FAILED`, `result.success = false`, `result.error` con mensajes de validacion, `callbacks.onTaskComplete(task, result)`
  - Si excepcion: `task.state = FAILED`, crear result con `success: false` y error, `callbacks.onTaskFailed(task, error)`
  - Siempre retornar `TaskResult` con `executionTime` en milisegundos
- [ ] **FE-03**: `executeAll(tasks, design)` - Ejecutar todas las tasks en secuencia
  - Iterar sobre el array de tasks en orden (ya viene ordenado topologicamente)
  - Para cada task: verificar `canExecute()` antes de ejecutar
  - Si `canExecute()` retorna false y task no esta COMPLETED: marcar como `TaskState.BLOCKED` y skipear
  - Si `canExecute()` retorna true: ejecutar con `executeTask()`
  - Persistir estado despues de cada task via `stateManager.updateTaskState()`
  - Si la persistencia falla, es no-fatal (catch silencioso)
  - Retornar `ExecutionResult` con conteos correctos
- [ ] **FE-04**: Ejecucion secuencial estricta
  - Solo una task puede estar en estado `IN_PROGRESS` a la vez
  - No hay ejecucion paralela
- [ ] **FE-05**: Callbacks deben invocarse en el momento correcto
  - `onTaskStart`: al inicio de executeTask, despues de cambiar state a IN_PROGRESS
  - `onTaskComplete`: al final de executeTask exitoso O fallido por validacion
  - `onTaskFailed`: solo cuando executeTask lanza una excepcion (error de runtime)
  - `onValidation`: despues de la validacion, antes de decidir COMPLETED/FAILED
- [ ] **FE-06**: `handleError(task, error)` - Marcar task como fallida y persistir
  - Cambiar `task.state = TaskState.FAILED`
  - Intentar persistir via stateManager (best effort)

#### 1.3 Flujos Principales

```
executeAll(tasks, design)
        |
        v
  Para cada task en tasks[] (orden del array):
        |
        v
  canExecute(task, completedIds)?
        |
      /   \
    NO     YES
     |       |
     v       v
  task != COMPLETED?   executeTask(task, design)
     |                       |
    / \                      v
  YES  NO              state = IN_PROGRESS
   |    |              onTaskStart(task)
   v    v                    |
 BLOCKED skip                v
              client.generateCode(spec)
                        |
                      /   \
                 OK        ERROR
                  |          |
                  v          v
            validator    state = FAILED
            .validate()  onTaskFailed(task, error)
                  |      return { success: false }
                /   \
          valid    invalid
            |        |
            v        v
      COMPLETED    FAILED
      task.code=   result.success=false
      onTaskComplete   onTaskComplete
            |        |
            v        v
      completedIds   failedCount++
      .add(id)
            \       /
             v     v
      stateManager.updateTaskState() [best effort]
        |
        v
  Siguiente task...
        |
        v
  return ExecutionResult {
    totalTasks: tasks.length,
    completedTasks: completedIds.size,
    failedTasks: failedCount,
    results: [...],
    overallSuccess: failedCount === 0 && completedIds.size === tasks.length
  }
```

#### 1.4 Inputs y Outputs

**constructor(client, validator, stateManager, callbacks?)**

| Input | Tipo | Requerido | Descripcion |
|-------|------|-----------|-------------|
| client | `ClaudeSDKClient` | Si | Cliente para generar codigo |
| validator | `TaskValidator` | Si | Validador de resultados de tasks |
| stateManager | `StateManager` | Si | Persistencia de estado |
| callbacks | `TaskExecutorCallbacks` | No | Callbacks opcionales para notificacion de eventos |

**canExecute(task, completedTaskIds)**

| Input | Tipo | Requerido | Descripcion |
|-------|------|-----------|-------------|
| task | `Task` | Si | Task a evaluar |
| completedTaskIds | `Set<string>` | Si | Set de IDs de tasks completadas |

| Output | Tipo | Descripcion |
|--------|------|-------------|
| boolean | `boolean` | true si la task puede ejecutarse |

**executeTask(task, design)**

| Input | Tipo | Requerido | Descripcion |
|-------|------|-----------|-------------|
| task | `Task` | Si | Task a ejecutar (se muta su state) |
| design | `DesignDocument` | Si | Documento de diseno para contexto |

| Output | Tipo | Descripcion |
|--------|------|-------------|
| TaskResult | `Promise<TaskResult>` | Resultado con success, code, executionTime, error |

**executeAll(tasks, design)**

| Input | Tipo | Requerido | Descripcion |
|-------|------|-----------|-------------|
| tasks | `Task[]` | Si | Tasks ordenadas topologicamente |
| design | `DesignDocument` | Si | Documento de diseno para contexto |

| Output | Tipo | Descripcion |
|--------|------|-------------|
| ExecutionResult | `Promise<ExecutionResult>` | Resultado con conteos y resultados individuales |

---

### 2. Que NO debe hacer (MUST NOT)

#### 2.1 Fuera de Alcance

- No generar tareas (eso es responsabilidad de TaskGenerator)
- No reordenar las tasks; las ejecuta en el orden que recibe
- No hacer retry automatico de tasks fallidas
- No aprobar automaticamente el resultado de la ejecucion
- No modificar el DesignDocument

#### 2.2 Anti-patterns Prohibidos

- No ejecutar tasks en paralelo -> La ejecucion debe ser estrictamente secuencial (max 1 IN_PROGRESS a la vez)
- No ignorar dependencias -> Una task con dependencia hard no satisfecha DEBE ser bloqueada
- No silenciar errores de ejecucion -> Los errores deben propagarse via TaskResult y callbacks
- No saltar callbacks configurados -> Si un callback esta definido, debe invocarse en el momento correcto
- No lanzar excepciones desde executeAll -> Los errores de ejecucion se capturan y reflejan en ExecutionResult

#### 2.3 Restricciones de Implementacion

- No mutar el array `tasks[]` (no reordenar), pero SI se muta `task.state` en cada task individual
- No bloquear tasks que ya estan en estado COMPLETED
- No propagar errores de persistencia (stateManager) como errores fatales
- No invocar `onTaskFailed` cuando la validacion falla; solo cuando hay excepcion de runtime. La validacion fallida usa `onTaskComplete` con `result.success = false`

---

### 3. Como se que esta bien (ACCEPTANCE)

#### 3.1 Criterios de Aceptacion

```gherkin
Escenario: Ejecucion exitosa de todas las tasks
  DADO tasks [TASK-1 (sin deps), TASK-2 (depende de TASK-1)] con state "pending"
  Y un design valido con componentes referenciados
  Y client.generateCode retorna codigo valido
  Y validator.validate retorna { valid: true }
  CUANDO se invoca executeAll(tasks, design)
  ENTONCES TASK-1 se ejecuta primero y queda COMPLETED
  Y TASK-2 se ejecuta segundo y queda COMPLETED
  Y retorna ExecutionResult con totalTasks=2, completedTasks=2, failedTasks=0, overallSuccess=true

Escenario: Task bloqueada por dependencia fallida
  DADO tasks [TASK-1 (sin deps), TASK-2 (depende de TASK-1)]
  Y client.generateCode falla para TASK-1
  CUANDO se invoca executeAll(tasks, design)
  ENTONCES TASK-1 queda FAILED
  Y TASK-2 queda BLOCKED (no se ejecuta)
  Y retorna ExecutionResult con failedTasks=1, completedTasks=0

Escenario: canExecute con dependencias satisfechas
  DADO una task con dependencies = ["TASK-1"]
  Y completedTaskIds contiene "TASK-1"
  CUANDO se invoca canExecute(task, completedTaskIds)
  ENTONCES retorna true

Escenario: canExecute con dependencias no satisfechas
  DADO una task con dependencies = ["TASK-1"]
  Y completedTaskIds esta vacio
  CUANDO se invoca canExecute(task, completedTaskIds)
  ENTONCES retorna false

Escenario: canExecute con task ya completada
  DADO una task con state = COMPLETED
  CUANDO se invoca canExecute(task, completedTaskIds)
  ENTONCES retorna false (independientemente de las dependencias)

Escenario: canExecute con task bloqueada
  DADO una task con state = BLOCKED
  CUANDO se invoca canExecute(task, completedTaskIds)
  ENTONCES retorna false

Escenario: Callbacks se invocan correctamente en ejecucion exitosa
  DADO callbacks { onTaskStart, onTaskComplete, onValidation } configurados
  Y client.generateCode retorna codigo valido
  Y validator.validate retorna { valid: true }
  CUANDO se invoca executeTask(task, design)
  ENTONCES onTaskStart se invoca con (task) cuando state cambia a IN_PROGRESS
  Y onValidation se invoca con (task, validationResult)
  Y onTaskComplete se invoca con (task, result) donde result.success = true
  Y onTaskFailed NO se invoca

Escenario: Callbacks se invocan correctamente en error de runtime
  DADO callbacks { onTaskStart, onTaskFailed } configurados
  Y client.generateCode lanza una excepcion
  CUANDO se invoca executeTask(task, design)
  ENTONCES onTaskStart se invoca al inicio
  Y onTaskFailed se invoca con (task, error)
  Y onTaskComplete NO se invoca

Escenario: Callbacks se invocan correctamente en validacion fallida
  DADO callbacks { onTaskStart, onTaskComplete, onValidation } configurados
  Y validator.validate retorna { valid: false, errors: [...] }
  CUANDO se invoca executeTask(task, design)
  ENTONCES onTaskStart se invoca al inicio
  Y onValidation se invoca con (task, validationResult)
  Y onTaskComplete se invoca con (task, result) donde result.success = false
  Y onTaskFailed NO se invoca

Escenario: Ejecucion secuencial estricta
  DADO 3 tasks independientes (sin dependencias entre si)
  CUANDO se invoca executeAll(tasks, design)
  ENTONCES en ningun momento hay mas de 1 task con state IN_PROGRESS simultaneamente

Escenario: Persistencia de estado no-fatal
  DADO que stateManager.updateTaskState lanza un error
  CUANDO se ejecuta una task
  ENTONCES la ejecucion continua normalmente
  Y el error de persistencia se silencia
```

#### 3.2 Casos de Prueba Requeridos

| ID | Escenario | Input | Output Esperado | Prioridad |
|----|-----------|-------|-----------------|-----------|
| TE-T01 | canExecute: sin deps, pending | task(deps=[]), Set() | true | Alta |
| TE-T02 | canExecute: deps satisfechas | task(deps=["T1"]), Set(["T1"]) | true | Alta |
| TE-T03 | canExecute: deps no satisfechas | task(deps=["T1"]), Set() | false | Alta |
| TE-T04 | canExecute: task COMPLETED | task(state=COMPLETED), Set() | false | Alta |
| TE-T05 | canExecute: task BLOCKED | task(state=BLOCKED), Set() | false | Alta |
| TE-T06 | executeTask: exito | task pending, client OK | result.success=true, state=COMPLETED | Alta |
| TE-T07 | executeTask: error runtime | task pending, client throws | result.success=false, state=FAILED | Alta |
| TE-T08 | executeTask: validacion fallida | task pending, validator invalid | result.success=false, state=FAILED | Alta |
| TE-T09 | executeAll: cadena exitosa | [T1, T2(dep T1)], client OK | completed=2, overallSuccess=true | Alta |
| TE-T10 | executeAll: dep fallida bloquea | [T1, T2(dep T1)], T1 falla | T1=FAILED, T2=BLOCKED, failed=1 | Alta |
| TE-T11 | executeAll: secuencial estricto | 3 tasks independientes | max IN_PROGRESS = 1 en todo momento | Alta |
| TE-T12 | executeAll: persistencia falla | stateManager throws | ejecucion continua sin error | Media |
| TE-T13 | Callback onTaskStart timing | task pending | invocado despues de state=IN_PROGRESS | Media |
| TE-T14 | Callback onTaskFailed vs onTaskComplete | error vs validacion fallida | onTaskFailed solo en runtime error | Media |
| TE-T15 | handleError | task + error | state=FAILED, persistencia best-effort | Baja |
| TE-T16 | buildDesignContext | task refs COMP-1 | JSON de componente COMP-1 | Baja |

#### 3.3 Metricas de Exito

- [ ] 100% de tests unitarios pasando en `tests/unit/task-executor.test.ts`
- [ ] 100% de tests de propiedades pasando en `tests/properties/task-execution.property.test.ts`
- [ ] Cobertura de branches >= 65%
- [ ] Cobertura de funciones >= 80%
- [ ] Cobertura de lineas >= 80%

#### 3.4 Definition of Done

- [ ] Codigo implementado en `src/task-executor.ts`
- [ ] Tests unitarios en `tests/unit/task-executor.test.ts` pasando
- [ ] Tests de propiedades relevantes pasando
- [ ] Todos los criterios de aceptacion verificados
- [ ] `npm run build` compila sin errores
- [ ] Code review aprobado

---

### 4. Que pasa si falla (ERROR HANDLING)

#### 4.1 Errores Esperados

| Codigo | Condicion | Respuesta | Accion de Usuario |
|--------|-----------|-----------|-------------------|
| ERR_EXEC_RUNTIME | client.generateCode lanza excepcion | task.state = FAILED, onTaskFailed invocado, TaskResult.success = false | Revisar logs, reintentar task individual |
| ERR_EXEC_VALIDATION | validator.validate retorna valid = false | task.state = FAILED, onTaskComplete con result.success = false, error con mensajes concatenados | Revisar errores de validacion, ajustar task o design |
| ERR_EXEC_BLOCKED | canExecute retorna false por deps no satisfechas | task.state = BLOCKED, task skipeada en executeAll | Resolver tasks bloqueantes primero |
| ERR_PERSIST_STATE | stateManager.updateTaskState lanza excepcion | Error silenciado, ejecucion continua | No requiere accion; estado en memoria sigue siendo correcto |

#### 4.2 Estrategia de Fallback

- Si client.generateCode falla: la task queda FAILED, las dependientes quedan BLOCKED, executeAll continua con las demas tasks
- Si validator.validate falla por excepcion (no por resultado invalido): se trata como error de runtime (catch general)
- Si stateManager.updateTaskState falla: se ignora el error (catch vacio), la ejecucion no se interrumpe
- Si todas las tasks fallan: executeAll retorna con overallSuccess = false, no lanza excepcion

#### 4.3 Logging y Monitoreo

- Nivel INFO: inicio y fin de cada task, resultado de validacion
- Nivel WARN: persistencia fallida (stateManager error)
- Nivel ERROR: task fallida por runtime error
- Callbacks como mecanismo de monitoreo en tiempo real (onTaskStart, onTaskComplete, onTaskFailed, onValidation)

#### 4.4 Recuperacion

- Retry policy: no implementada en TaskExecutor; responsabilidad del Orchestrator o del usuario
- No hay circuit breaker; cada task se intenta independientemente
- Rollback: no aplica; las tasks fallidas quedan en estado FAILED, no se revierten tasks completadas
- Reanudacion: posible via `executeAll` con tasks cuyo estado ya es COMPLETED (seran skipeadas por canExecute)

---

### 5. Que supuestos tiene (ASSUMPTIONS)

#### 5.1 Precondiciones

- [ ] Las tasks tienen `state === TaskState.PENDING` al inicio (excepto las que ya se ejecutaron en una reanudacion)
- [ ] El `DesignDocument` no es nulo y contiene los componentes referenciados por las tasks
- [ ] El array de tasks viene ordenado topologicamente (responsabilidad de TaskGenerator)
- [ ] `ClaudeSDKClient` esta configurado y operativo
- [ ] `TaskValidator` esta instanciado
- [ ] `StateManager` esta instanciado (aunque sus errores son no-fatales)

#### 5.2 Dependencias

| Dependencia | Tipo | Version | Critica |
|-------------|------|---------|---------|
| ClaudeSDKClient | Servicio interno | N/A | Si |
| TaskValidator | Servicio interno | N/A | Si |
| StateManager | Servicio interno | N/A | No (errores tolerados) |
| TaskExecutorCallbacks | Interface (types) | N/A | No (opcional) |

#### 5.3 Datos de Entrada Esperados

- `Task[]`: array de objetos Task conformes a la interface definida en types.ts
- Cada Task debe tener: id (string), title (string), description (string), state (TaskState), priority (number), dependencies (string[]), implementsDesignElements (string[]), acceptanceCriteria (string[])
- `DesignDocument`: documento con components[] que incluye los IDs referenciados por las tasks

#### 5.4 Estado del Sistema

- Fase actual del Orchestrator: `Phase.EXECUTION`
- El TaskDocument ha sido aprobado por el usuario
- Existe un TaskDocument guardado en StateManager (para updateTaskState)

---

### 6. Que limites tiene (CONSTRAINTS)

#### 6.1 Limites Tecnicos

- Ejecucion secuencial: solo 1 task a la vez (no hay paralelismo)
- Tiempo de ejecucion por task: dependiente de Claude SDK (5-30 segundos tipicamente)
- Tiempo total: proporcional a la cantidad de tasks
- Memoria: mantiene todas las tasks en memoria (no hay paginacion)

#### 6.2 Limites de Negocio

- Las tasks se ejecutan en el orden del array; no se reordena dinamicamente
- Una task FAILED no se reintenta automaticamente
- Una task BLOCKED no se desbloquea automaticamente si su dependencia se resuelve en una ejecucion posterior (requiere reiniciar executeAll)
- `overallSuccess` es true SOLO si `failedTasks === 0 AND completedTasks === totalTasks`

#### 6.3 Limites de Seguridad

- El codigo generado por Claude se almacena en `task.code` pero NO se ejecuta en el sistema; la ejecucion real queda fuera del alcance de este modulo
- No se persisten credenciales en los resultados
- Los errores de runtime pueden contener stack traces; no se sanitizan antes de pasarlos a callbacks

#### 6.4 Limites de Alcance

- Esta version NO incluye: ejecucion paralela, retry con backoff, task queuing, prioridad dinamica, cancelacion de ejecucion
- Consideraciones futuras: pool de workers para ejecucion paralela, retry configurable por task, timeout por task

---
---

## INVARIANTES DEL SISTEMA (TaskGenerator + TaskExecutor)

Las siguientes propiedades deben cumplirse siempre, independientemente del input:

### INV-01: Integridad del DAG

El `dependencyGraph` producido por TaskGenerator debe ser un Directed Acyclic Graph (DAG) para las tasks que NO estan marcadas como BLOCKED. Verificacion: aplicar Kahn's algorithm al subgrafo de tasks no-bloqueadas; el ordenamiento topologico debe incluir todas las tasks no-bloqueadas.

### INV-02: Consistencia de nodos y edges

```
PARA TODO edge E en dependencyGraph.edges:
  E.from ESTA EN dependencyGraph.nodes
  Y E.to ESTA EN dependencyGraph.nodes
```

### INV-03: Unicidad de IDs

```
PARA TODO par (task_i, task_j) en TaskDocument.tasks donde i != j:
  task_i.id != task_j.id
```

### INV-04: Orden topologico valido

```
PARA TODO task T en el array ordenado:
  PARA TODO depId D en T.dependencies:
    SI D existe en el array:
      indice(D) < indice(T)
```

### INV-05: Transiciones de estado validas

```
Las unicas transiciones permitidas son:
  pending -> in_progress    (al inicio de executeTask)
  in_progress -> completed  (validacion exitosa)
  in_progress -> failed     (validacion fallida O excepcion)
  pending -> blocked        (dependencia no satisfecha en executeAll)
  pending -> blocked        (ciclo detectado en calculateExecutionOrder)

Transiciones PROHIBIDAS:
  completed -> cualquier estado
  failed -> cualquier estado
  blocked -> in_progress (sin intervencion externa)
```

### INV-06: Ejecucion secuencial

```
EN TODO MOMENTO durante executeAll:
  |{ task T : T.state === IN_PROGRESS }| <= 1
```

### INV-07: Conteos correctos en ExecutionResult

```
executionResult.totalTasks === tasks.length
executionResult.completedTasks === |{ t : t.state === COMPLETED despues de executeAll }|
executionResult.failedTasks === |{ t : t fue ejecutada Y t.state === FAILED }|
executionResult.overallSuccess === (failedTasks === 0 AND completedTasks === totalTasks)
```

### INV-08: Trazabilidad de design elements

```
PARA TODO task T en TaskDocument.tasks (producido por TaskGenerator):
  T.implementsDesignElements.length >= 1
```

### INV-09: Criterios de aceptacion no vacios

```
PARA TODO task T en TaskDocument.tasks (producido por TaskGenerator):
  T.acceptanceCriteria.length >= 1
```

---

## Anexos

### A. Glosario

| Termino | Definicion |
|---------|------------|
| DAG | Directed Acyclic Graph - grafo dirigido sin ciclos |
| Kahn's Algorithm | Algoritmo de ordenamiento topologico basado en BFS que procesa nodos con in-degree 0 |
| In-degree | Cantidad de edges que entran a un nodo |
| Topological Sort | Ordenamiento lineal de nodos tal que para toda edge (u,v), u aparece antes que v |
| Hard Dependency | Dependencia obligatoria; la task dependiente no puede ejecutarse sin que la dependencia este completada |
| EARS Pattern | Easy Approach to Requirements Syntax - patron para escribir criterios de aceptacion |
| TaskState | Enum con valores: pending, in_progress, completed, failed, blocked |
| ExecutionResult | Objeto resumen con conteos de tasks completadas, fallidas y resultado global |

### B. Referencias

- Archivo de estructura del proyecto: `d:\repos\gestor de tareas\agents.md`
- Tipos del sistema: `d:\repos\gestor de tareas\src\types.ts`
- Implementacion TaskGenerator: `d:\repos\gestor de tareas\src\task-generator.ts`
- Implementacion TaskExecutor: `d:\repos\gestor de tareas\src\task-executor.ts`
- Implementacion TaskValidator: `d:\repos\gestor de tareas\src\task-validator.ts`
- Tests unitarios TaskGenerator: `d:\repos\gestor de tareas\tests\unit\task-generator.test.ts`
- Tests unitarios TaskExecutor: `d:\repos\gestor de tareas\tests\unit\task-executor.test.ts`
- Tests de propiedades: `d:\repos\gestor de tareas\tests\properties\task-execution.property.test.ts`

### C. Historial de Cambios

| Version | Fecha | Autor | Cambios |
|---------|-------|-------|---------|
| 1.0 | 2026-02-14 | Claude Opus 4.6 | Version inicial: contratos para TaskGenerator y TaskExecutor |

### D. Matriz de Trazabilidad: Requisitos del Contrato vs Tests Existentes

| Requisito | Test Unitario | Test Propiedad | Estado |
|-----------|--------------|----------------|--------|
| FG-01: Validar design aprobado | task-generator.test.ts: "throws if design is not approved" | - | Cubierto |
| FG-02: Parsear respuesta Claude | task-generator.test.ts: "generates tasks from approved design" | - | Cubierto |
| FG-04: Construir DependencyGraph | task-generator.test.ts: "builds dependency graph" | - | Cubierto |
| FG-05: Orden topologico | task-generator.test.ts: "calculates execution order" | Property 9: Dependency Graph Respects Execution Order | Cubierto |
| FG-06: Ciclos -> BLOCKED | task-generator.test.ts: "handles cyclic dependencies" | - | Cubierto |
| FE-01: canExecute logica | task-executor.test.ts: 3 tests de canExecute | - | Cubierto |
| FE-02: executeTask exito | task-executor.test.ts: "executes a single task successfully" | - | Cubierto |
| FE-02: executeTask fallo | task-executor.test.ts: "marks task as failed on error" | - | Cubierto |
| FE-03: executeAll secuencial | task-executor.test.ts: "executeAll runs tasks sequentially" | - | Cubierto |
| FE-03: Bloqueo por dep fallida | task-executor.test.ts: "blocks tasks when dependencies fail" | - | Cubierto |
| FE-04: Max 1 IN_PROGRESS | task-executor.test.ts: "ensures sequential execution" | - | Cubierto |
| INV-04: Orden topologico valido | - | Property 9 (fast-check, 100 runs) | Cubierto |
| INV-05: Prioridades validas | - | Property 10 (fast-check, 100 runs) | Cubierto |
| INV-05: Estados validos | - | Property 12 (fast-check, 50 runs) | Cubierto |
