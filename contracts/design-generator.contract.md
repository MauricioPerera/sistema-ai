# Contrato: DesignGenerator

> **Version**: 1.0
> **Fecha**: 2026-02-14
> **Estado**: Draft
> **Autor**: Arquitecto de Especificaciones (Claude Opus 4.6)
> **Proyecto**: Sistema AI con Claude SDK
> **Archivo fuente**: `src/design-generator.ts`

## Resumen Ejecutivo

El modulo `DesignGenerator` transforma un `RequirementsDocument` aprobado en un `DesignDocument` estructurado que contiene componentes arquitectonicos, modelos de datos y enlaces de trazabilidad hacia los requerimientos. Opera como la segunda fase del flujo `Requirements -> Design -> Tasks -> Execution`, delegando la generacion de contenido al Claude SDK y aplicando validacion estructural sobre el resultado.

---

## 1. Que debe hacer (MUST DO)

### 1.1 Objetivo Principal

Generar un documento de diseno tecnico (`DesignDocument`) a partir de requerimientos aprobados, garantizando cobertura completa de todos los requerimientos mediante componentes arquitectonicos, y proporcionar mecanismos de refinamiento y validacion.

### 1.2 Funcionalidades Requeridas

- [ ] **F01 - generate()**: Generar un `DesignDocument` completo a partir de un `RequirementsDocument` aprobado
  - Enviar prompt estructurado al ClaudeSDKClient con system prompt de arquitectura
  - Parsear la respuesta JSON de Claude
  - Construir el documento con id unico, version 1, timestamps, `approved: false`
  - El campo `type` debe ser `DocumentType.DESIGN`
- [ ] **F02 - refine()**: Refinar un `DesignDocument` existente incorporando feedback del usuario
  - Preservar el `id` y `createdAt` originales
  - Incrementar `version` en exactamente 1
  - Actualizar `updatedAt` al momento del refinamiento
  - Mantener campos existentes si Claude no los devuelve en la respuesta refinada
- [ ] **F03 - validate()**: Validar la consistencia estructural de un `DesignDocument` contra su `RequirementsDocument`
  - Verificar que exista al menos 1 componente
  - Verificar que cada componente referencie al menos 1 requirement
  - Verificar cobertura: cada requirement del input debe estar referenciado por al menos 1 componente
  - Retornar `ValidationResult` con errores, warnings y flag `valid`
- [ ] **F04 - parseResponse()**: Extraer JSON valido de la respuesta de texto de Claude
  - Buscar patron JSON que contenga la clave `"components"`
  - Parsear y retornar la estructura tipada

### 1.3 Flujos Principales

#### Flujo Happy Path: generate()

```
RequirementsDocument (approved: true)
  |
  v
[Verificar approved === true]
  |
  v
[Construir prompt con requirements serializados]
  |
  v
[Enviar a ClaudeSDKClient.sendPrompt() con SYSTEM_PROMPT]
  |
  v
[Recibir respuesta de texto]
  |
  v
[parseResponse(): extraer JSON con regex, parsear]
  |
  v
[Construir DesignDocument con id generado, version=1, approved=false]
  |
  v
DesignDocument
```

#### Flujo Happy Path: refine()

```
DesignDocument (actual) + feedback (string)
  |
  v
[Serializar design actual a JSON]
  |
  v
[Construir prompt con design + feedback]
  |
  v
[Enviar a ClaudeSDKClient.sendPrompt() con SYSTEM_PROMPT]
  |
  v
[parseResponse(): extraer JSON, parsear]
  |
  v
[Spread del documento original + campos actualizados]
  [version = current.version + 1]
  [updatedAt = ahora]
  [dataModels fallback a current.dataModels si parsed no los tiene]
  [requirementLinks fallback a current.requirementLinks si parsed no los tiene]
  |
  v
DesignDocument (version incrementada)
```

#### Flujo: validate()

```
DesignDocument + RequirementsDocument
  |
  v
[Verificar components.length > 0] -- si 0 --> error DESIGN_NO_COMPONENTS
  |
  v
[Para cada componente: verificar implementsRequirements.length > 0]
  -- si 0 --> error DESIGN_COMP_NO_REQ para ese componente
  |
  v
[Construir Set de reqIds cubiertos por todos los componentes]
  |
  v
[Para cada requirement del input: verificar que esta en el Set]
  -- si no --> warning DESIGN_UNCOVERED_REQ
  |
  v
ValidationResult { valid: errors.length === 0, errors, warnings }
```

### 1.4 Inputs y Outputs

#### generate()

| Input | Tipo | Requerido | Descripcion |
|-------|------|-----------|-------------|
| requirements | `RequirementsDocument` | Si | Documento de requerimientos aprobado con al menos 1 requirement |

| Output | Tipo | Descripcion |
|--------|------|-------------|
| return | `Promise<DesignDocument>` | Documento de diseno con version 1, approved=false |

#### refine()

| Input | Tipo | Requerido | Descripcion |
|-------|------|-----------|-------------|
| current | `DesignDocument` | Si | Documento de diseno actual a refinar |
| feedback | `string` | Si | Feedback del usuario para guiar el refinamiento |

| Output | Tipo | Descripcion |
|--------|------|-------------|
| return | `Promise<DesignDocument>` | Documento refinado con version incrementada |

#### validate()

| Input | Tipo | Requerido | Descripcion |
|-------|------|-----------|-------------|
| design | `DesignDocument` | Si | Documento de diseno a validar |
| requirements | `RequirementsDocument` | Si | Documento de requerimientos contra el cual validar cobertura |

| Output | Tipo | Descripcion |
|--------|------|-------------|
| return | `ValidationResult` | Resultado con `valid`, `errors[]` y `warnings[]` |

---

## 2. Que NO debe hacer (MUST NOT)

### 2.1 Fuera de Alcance

- No generar codigo fuente; solo arquitectura y diseno
- No ejecutar tareas ni gestionar el flujo de ejecucion
- No persistir documentos en disco (responsabilidad de `StateManager`)
- No gestionar trazabilidad bidireccional (responsabilidad de `TraceabilityManager`)
- No aprobar documentos automaticamente; `approved` siempre inicia en `false`
- No generar el `TaskDocument`; eso corresponde al `TaskGenerator`

### 2.2 Anti-patterns Prohibidos

- No mutar el `RequirementsDocument` de entrada --> Es input de solo lectura
- No mutar el `DesignDocument` original en `refine()` --> Debe retornar una nueva instancia via spread
- No hacer retry automatico ante fallos de Claude --> La estrategia de retry es responsabilidad del orquestador
- No cachear respuestas de Claude --> Cada invocacion debe producir una respuesta fresca
- No generar IDs predecibles o secuenciales --> Se usa `Date.now().toString(36) + random` para unicidad
- No hardcodear requirement IDs en el system prompt --> Los IDs vienen del documento de entrada

### 2.3 Restricciones de Implementacion

- No usar otro cliente HTTP que no sea `ClaudeSDKClient` para comunicarse con Claude
- No modificar el `SYSTEM_PROMPT` en runtime; es una constante del modulo
- No acceder al filesystem directamente; la persistencia es responsabilidad de `StateManager`
- No lanzar excepciones personalizadas; usar `Error` estandar con mensajes descriptivos

---

## 3. Como se que esta bien (ACCEPTANCE)

### 3.1 Criterios de Aceptacion

#### AC-01: Generacion exitosa desde requirements aprobados

```gherkin
DADO un RequirementsDocument con approved=true y requirements=[REQ-1, REQ-2]
CUANDO se invoca generate(requirementsDoc)
ENTONCES se retorna un DesignDocument donde:
  - type === DocumentType.DESIGN
  - version === 1
  - approved === false
  - id es un string no vacio
  - createdAt y updatedAt son timestamps ISO validos
  - overview es un string no vacio
  - components tiene al menos 1 elemento
```

#### AC-02: Rechazo de requirements no aprobados

```gherkin
DADO un RequirementsDocument con approved=false
CUANDO se invoca generate(requirementsDoc)
ENTONCES se lanza un Error con mensaje que contiene "not approved"
Y no se invoca ClaudeSDKClient.sendPrompt()
```

#### AC-03: Refinamiento preserva identidad e incrementa version

```gherkin
DADO un DesignDocument existente con id="abc", version=3, createdAt="2026-01-01T00:00:00Z"
CUANDO se invoca refine(currentDoc, "agregar componente de cache")
ENTONCES el documento retornado tiene:
  - id === "abc" (preservado)
  - createdAt === "2026-01-01T00:00:00Z" (preservado)
  - version === 4 (incrementado en 1)
  - updatedAt > currentDoc.updatedAt (actualizado)
```

#### AC-04: Validacion aprueba diseno con cobertura completa

```gherkin
DADO un DesignDocument con components=[{implementsRequirements: ["REQ-1", "REQ-2"]}]
Y un RequirementsDocument con requirements=[{id: "REQ-1"}, {id: "REQ-2"}]
CUANDO se invoca validate(design, requirements)
ENTONCES el resultado tiene valid=true, errors=[], warnings=[]
```

#### AC-05: Validacion rechaza diseno sin componentes

```gherkin
DADO un DesignDocument con components=[]
CUANDO se invoca validate(design, requirements)
ENTONCES el resultado tiene valid=false
Y errors contiene un elemento con code="DESIGN_NO_COMPONENTS"
```

#### AC-06: Validacion detecta componente sin requirement references

```gherkin
DADO un DesignDocument con un componente donde implementsRequirements=[]
CUANDO se invoca validate(design, requirements)
ENTONCES el resultado tiene valid=false
Y errors contiene un elemento con code="DESIGN_COMP_NO_REQ"
Y el mensaje del error incluye el id y name del componente
```

#### AC-07: Validacion advierte sobre requirements no cubiertos

```gherkin
DADO un DesignDocument cuyos componentes solo referencian ["REQ-1"]
Y un RequirementsDocument con requirements=[{id:"REQ-1"}, {id:"REQ-2"}]
CUANDO se invoca validate(design, requirements)
ENTONCES el resultado tiene valid=true (no hay errors, solo warnings)
Y warnings contiene un elemento con code="DESIGN_UNCOVERED_REQ"
Y el warning menciona "REQ-2"
Y el warning incluye un suggestion
```

#### AC-08: Error de parseo de respuesta invalida

```gherkin
DADO una respuesta de Claude que no contiene JSON valido con "components"
CUANDO parseResponse() procesa la respuesta
ENTONCES se lanza un Error con mensaje "Could not parse design from Claude response"
```

#### AC-09: Error de JSON malformado

```gherkin
DADO una respuesta de Claude que contiene texto con "components" pero no es JSON valido
CUANDO parseResponse() procesa la respuesta
ENTONCES se lanza un Error con mensaje "Invalid JSON in Claude response for design"
```

### 3.2 Casos de Prueba Requeridos

| ID | Escenario | Input | Output Esperado | Prioridad |
|----|-----------|-------|-----------------|-----------|
| T01 | Generacion exitosa | RequirementsDoc aprobado con 1 req | DesignDoc con version=1, type=DESIGN, approved=false | Alta |
| T02 | Rechazo por no aprobado | RequirementsDoc con approved=false | Error "not approved" | Alta |
| T03 | Refinamiento incrementa version | DesignDoc version=1 + feedback | DesignDoc version=2 | Alta |
| T04 | Refinamiento preserva id y createdAt | DesignDoc + feedback | Mismo id y createdAt | Alta |
| T05 | Validacion: diseno valido con cobertura completa | DesignDoc cubriendo todos los REQ | valid=true, errors=[], warnings=[] | Alta |
| T06 | Validacion: sin componentes | DesignDoc con components=[] | valid=false, error DESIGN_NO_COMPONENTS | Alta |
| T07 | Validacion: componente sin requirements | Componente con implementsRequirements=[] | valid=false, error DESIGN_COMP_NO_REQ | Alta |
| T08 | Validacion: requirement no cubierto | REQ-2 no referenciado por ningun componente | warning DESIGN_UNCOVERED_REQ | Alta |
| T09 | Respuesta no parseable | Claude retorna "not json" | Error "Could not parse design" | Alta |
| T10 | JSON malformado | Claude retorna `{components: invalid` | Error "Invalid JSON" | Media |
| T11 | Multiples requirements, multiples componentes | 3 REQ, 3 COMP, cobertura parcial | valid=true con warnings para REQ no cubiertos | Media |
| T12 | Refinamiento con dataModels ausentes en respuesta | parsed.dataModels === undefined | Mantiene current.dataModels | Media |
| T13 | Refinamiento con requirementLinks ausentes | parsed.requirementLinks === undefined | Mantiene current.requirementLinks | Media |
| T14 | Property: generate siempre requiere approved=true | fc.boolean() para approved | Solo approved=true produce resultado exitoso | Alta |
| T15 | Property: componentes siempre referencian requirements | Componentes arbitrarios | implementsRequirements.length >= 1 | Alta |

### 3.3 Metricas de Exito

- [ ] Cobertura de branches: >= 65%
- [ ] Cobertura de funciones: >= 80%
- [ ] Cobertura de lineas: >= 80%
- [ ] Cobertura de statements: >= 80%
- [ ] Property tests: 100 runs por propiedad sin contraejemplo
- [ ] Todos los 82 tests del proyecto pasando (13 suites)

### 3.4 Definition of Done

- [ ] Metodo `generate()` implementado y funcional
- [ ] Metodo `refine()` implementado y funcional
- [ ] Metodo `validate()` implementado y funcional
- [ ] Metodo privado `parseResponse()` maneja respuestas validas e invalidas
- [ ] Tests unitarios pasando (`tests/unit/design-generator.test.ts`)
- [ ] Tests de propiedades pasando (`tests/properties/document-generation.property.test.ts`)
- [ ] Cobertura minima alcanzada (ver metricas)
- [ ] TypeScript estricto sin errores de compilacion (`strict: true`)
- [ ] Code review aprobado
- [ ] Integracion validada con `Orchestrator` en flujo completo

---

## 4. Que pasa si falla (ERROR HANDLING)

### 4.1 Errores Esperados

| Codigo | Condicion | Respuesta | Accion de Usuario |
|--------|-----------|-----------|-------------------|
| E001 | `requirements.approved === false` | `Error('Cannot generate design: requirements document is not approved')` | Aprobar el RequirementsDocument antes de generar diseno |
| E002 | Respuesta de Claude no contiene JSON con "components" | `Error('Could not parse design from Claude response')` | Reintentar la generacion (el Orchestrator gestiona esto) |
| E003 | JSON presente en respuesta pero malformado | `Error('Invalid JSON in Claude response for design')` | Reintentar la generacion |
| E004 | `ClaudeSDKClient.sendPrompt()` falla (red, API key, timeout) | Propaga el error del cliente | Verificar conectividad, API key o disponibilidad de Claude CLI |

### 4.2 Errores de Validacion (no lanzados, retornados en ValidationResult)

| Codigo | Condicion | Severidad | Mensaje |
|--------|-----------|-----------|---------|
| DESIGN_NO_COMPONENTS | `design.components.length === 0` | Error | "Design document has no components" |
| DESIGN_COMP_NO_REQ | Un componente tiene `implementsRequirements` vacio o undefined | Error | "Component {id} ({name}) does not reference any requirements" |
| DESIGN_UNCOVERED_REQ | Un requirement del input no aparece en ningun `implementsRequirements` | Warning | "Requirement {id} is not covered by any design component" |

### 4.3 Estrategia de Fallback

- Si Claude retorna respuesta no parseable: la excepcion se propaga al `Orchestrator`, que puede solicitar feedback al usuario y reintentar
- Si `refine()` recibe respuesta sin `dataModels`: se mantienen los `dataModels` del documento actual (fallback via `??`)
- Si `refine()` recibe respuesta sin `requirementLinks`: se mantienen los `requirementLinks` del documento actual (fallback via `??`)
- El modulo NO implementa retry propio; el patron de reintento es responsabilidad del `Orchestrator`

### 4.4 Logging y Monitoreo

- Nivel de log actual: No implementado directamente en el modulo
- Las excepciones se propagan con mensajes descriptivos para facilitar debugging
- El `Orchestrator` es responsable de logging a nivel de flujo

### 4.5 Recuperacion

- Retry policy: No aplica en este modulo (gestionado por Orchestrator)
- Circuit breaker: No aplica (delegado al ClaudeSDKClient)
- Rollback: El StateManager persiste versiones en `.sistema-ai/.history/design/` permitiendo recuperar versiones anteriores

---

## 5. Que supuestos tiene (ASSUMPTIONS)

### 5.1 Precondiciones

#### PRE-01: RequirementsDocument aprobado

```
REQUIERE: requirements.approved === true
VIOLA: Error('Cannot generate design: requirements document is not approved')
```

#### PRE-02: Al menos 1 requirement en el documento

```
REQUIERE: requirements.requirements.length >= 1
NOTA: No se valida explicitamente en codigo. El system prompt instruye
      a Claude a cubrir todos los requirements; si el array esta vacio,
      Claude producira un diseno vacio o sin sentido.
RECOMENDACION: El Orchestrator deberia verificar esto antes de invocar.
```

#### PRE-03: ClaudeSDKClient inicializado y funcional

```
REQUIERE: this.client es una instancia valida de ClaudeSDKClient
REQUIERE: this.client.sendPrompt() resuelve con un string
```

#### PRE-04: Para refine(), documento actual valido

```
REQUIERE: current es un DesignDocument con estructura completa
REQUIERE: current.version es un numero entero >= 1
```

### 5.2 Dependencias

| Dependencia | Tipo | Version | Critica | Descripcion |
|-------------|------|---------|---------|-------------|
| `ClaudeSDKClient` | Servicio interno | N/A | Si | Unica via de comunicacion con Claude (API o CLI) |
| `types.ts` | Modulo interno | N/A | Si | Define `RequirementsDocument`, `DesignDocument`, `DocumentType`, `ValidationResult` |
| Claude (Anthropic) | Servicio externo | claude-3+ | Si | Genera el contenido del diseno; la calidad depende del modelo |

### 5.3 Datos de Entrada Esperados

- **RequirementsDocument**: Objeto TypeScript conforme a la interfaz definida en `types.ts`
  - `requirements[].id`: Formato esperado `REQ-N` (patron string, no enforced por el modulo)
  - `requirements[].title`: String no vacio
  - `requirements[].userStory`: String no vacio
  - `requirements[].acceptanceCriteria`: Array con al menos 1 elemento

- **Respuesta de Claude**: String de texto libre que contiene un bloque JSON con las claves:
  - `overview` (string)
  - `architecture` (string)
  - `components` (array, requerido para parseo via regex)
  - `dataModels` (array, opcional)
  - `requirementLinks` (array, opcional)

### 5.4 Estado del Sistema

- Fase actual del Orchestrator: `Phase.DESIGN` (el Orchestrator valida esto antes de invocar)
- Usuario autenticado: No aplica (no hay autenticacion en el modulo)
- Permisos requeridos: Ninguno (el ClaudeSDKClient gestiona autenticacion con Anthropic)
- Configuracion previa: `ClaudeSDKClient` debe estar configurado (API key o Claude CLI disponible)

---

## 6. Que limites tiene (CONSTRAINTS)

### 6.1 Limites Tecnicos

- **Tiempo de respuesta**: Depende de la latencia de Claude; tipicamente 5-30 segundos por invocacion
- **Tamano de payload**: Limitado por el context window de Claude (~200K tokens). Para proyectos con muchos requirements, el JSON serializado podria acercarse a este limite
- **Parseo de respuesta**: Usa regex `/\{[\s\S]*"components"[\s\S]*\}/` que podria fallar con respuestas muy largas o con multiples bloques JSON
- **Generacion de IDs**: `Date.now().toString(36) + Math.random().toString(36).slice(2, 8)` - probabilidad de colision muy baja pero no cero en invocaciones concurrentes de alta frecuencia
- **No hay paralelismo**: `generate()` y `refine()` son operaciones secuenciales con una sola llamada a Claude

### 6.2 Limites de Negocio

- **Un diseno por flujo**: Solo existe un `DesignDocument` activo por `SystemState`
- **Aprobacion manual**: El diseno generado siempre inicia en `approved: false`; requiere aprobacion explicita del usuario
- **Refinamiento iterativo**: No hay limite en el numero de ciclos de refinamiento, pero cada uno incrementa la version en 1
- **Cobertura como warning, no error**: Un requirement no cubierto produce un warning, no un error. La validacion retorna `valid: true` incluso con requirements no cubiertos. Solo la ausencia de componentes o componentes sin references produce `valid: false`

### 6.3 Limites de Seguridad

- **Datos sensibles**: El contenido completo de los requirements se envia a Claude (servicio externo). Si los requirements contienen informacion sensible, esta viaja a la API de Anthropic
- **Inyeccion de prompt**: El feedback del usuario en `refine()` se concatena directamente en el prompt. No hay sanitizacion
- **API Key**: La gestion de credenciales es responsabilidad del `ClaudeSDKClient`, no de este modulo

### 6.4 Limites de Alcance - Version Actual

Esta version NO incluye:
- Validacion de unicidad de `Component.id` (formato COMP-N)
- Validacion de que `requirementLinks` sea consistente con `components[].implementsRequirements`
- Validacion de que los `requirementId` en `requirementLinks` existan en el `RequirementsDocument`
- Validacion de que los `designElementId` en `requirementLinks` existan como IDs de componentes
- Validacion de `dataModels` (name no vacio, fields no vacio)
- Validacion de `overview` no vacio
- Validacion de `architecture` no vacio
- Retry automatico ante fallos de parseo
- Cache de respuestas de Claude

Consideraciones futuras:
- Agregar validacion de consistencia de `requirementLinks` vs `components`
- Agregar validacion de `dataModels` no vacios
- Agregar validacion de unicidad de `Component.id`
- Implementar retry con backoff exponencial para fallos transitorios
- Soporte para generacion incremental (agregar componentes sin regenerar todo)

---

## 7. Invariantes

### INV-01: Validacion completa implica valid=true

```
PARA TODO design, requirements:
  SI design.components.length > 0
  Y para_todo(comp en design.components): comp.implementsRequirements.length > 0
  ENTONCES validate(design, requirements).valid === true
```

Nota: `valid` depende exclusivamente de `errors.length === 0`. Los warnings (como requirements no cubiertos) NO afectan `valid`.

### INV-02: Cobertura completa implica sin warnings de cobertura

```
PARA TODO design, requirements:
  SEA coveredReqs = union(comp.implementsRequirements para cada comp en design.components)
  SI para_todo(req en requirements.requirements): req.id en coveredReqs
  ENTONCES validate(design, requirements).warnings.filter(w => w.code === 'DESIGN_UNCOVERED_REQ').length === 0
```

### INV-03: Validacion retorna valid=true si y solo si no hay errores

```
PARA TODO design, requirements:
  validate(design, requirements).valid === (validate(design, requirements).errors.length === 0)
```

### INV-04: Refinamiento es monotono en version

```
PARA TODO current, feedback:
  SEA refined = await refine(current, feedback)
  ENTONCES refined.version === current.version + 1
```

### INV-05: Refinamiento preserva identidad

```
PARA TODO current, feedback:
  SEA refined = await refine(current, feedback)
  ENTONCES refined.id === current.id
  Y refined.createdAt === current.createdAt
  Y refined.type === current.type === DocumentType.DESIGN
```

### INV-06: Generate siempre produce version 1

```
PARA TODO requirements (donde requirements.approved === true):
  SEA doc = await generate(requirements)
  ENTONCES doc.version === 1
  Y doc.approved === false
  Y doc.type === DocumentType.DESIGN
```

---

## 8. Contrato de Refinement

### 8.1 Definicion Formal

La operacion `refine(current, feedback)` cumple las siguientes propiedades:

#### Preservacion de estructura

```typescript
// El tipo del documento se preserva
refined.type === DocumentType.DESIGN

// La identidad del documento se preserva
refined.id === current.id
refined.createdAt === current.createdAt

// La estructura basica existe
typeof refined.overview === 'string'
typeof refined.architecture === 'string'
Array.isArray(refined.components)
Array.isArray(refined.dataModels)
Array.isArray(refined.requirementLinks)
```

#### Incremento de version

```typescript
refined.version === current.version + 1
```

#### Actualizacion temporal

```typescript
new Date(refined.updatedAt).getTime() >= new Date(current.updatedAt).getTime()
```

#### Fallback de campos opcionales

```typescript
// Si Claude no retorna dataModels, se preservan los actuales
refined.dataModels === (parsed.dataModels ?? current.dataModels)

// Si Claude no retorna requirementLinks, se preservan los actuales
refined.requirementLinks === (parsed.requirementLinks ?? current.requirementLinks)
```

#### Campos siempre actualizados

```typescript
// Estos campos siempre se toman de la nueva respuesta de Claude
refined.overview === parsed.overview        // siempre nuevo
refined.architecture === parsed.architecture // siempre nuevo
refined.components === parsed.components     // siempre nuevo
refined.content === response                 // siempre la respuesta raw nueva
```

### 8.2 Lo que refine() NO garantiza

- No garantiza que la nueva version sea "mejor" que la anterior
- No garantiza que los requirements sigan cubiertos despues del refinamiento
- No garantiza que los IDs de componentes se preserven (Claude puede cambiarlos)
- No valida la calidad del feedback del usuario
- No limita el numero de refinamientos consecutivos

---

## Anexos

### A. Glosario

| Termino | Definicion |
|---------|------------|
| `DesignDocument` | Documento que describe la arquitectura tecnica con componentes, modelos de datos y enlaces a requirements |
| `Component` | Unidad arquitectonica con id (COMP-N), nombre, descripcion, interfaces y lista de requirements que implementa |
| `DataModel` | Modelo de datos con nombre y lista de campos tipados |
| `RequirementLink` | Enlace explicito entre un requirement y un elemento de diseno (componente, interfaz o modelo) |
| `ValidationResult` | Resultado de validacion con flag `valid`, array de `errors` y array de `warnings` |
| `EARS Pattern` | Easy Approach to Requirements Syntax: ubiquitous, event_driven, state_driven, unwanted_event, optional, complex |
| `ClaudeSDKClient` | Cliente dual (API / CLI) para comunicarse con Claude, abstrae el modo de operacion |
| `Orchestrator` | Controlador principal del flujo de fases que invoca a DesignGenerator |

### B. Referencias

- Archivo fuente: `d:\repos\gestor de tareas\src\design-generator.ts`
- Tipos: `d:\repos\gestor de tareas\src\types.ts`
- Tests unitarios: `d:\repos\gestor de tareas\tests\unit\design-generator.test.ts`
- Tests de propiedades: `d:\repos\gestor de tareas\tests\properties\document-generation.property.test.ts`
- Documentacion del proyecto: `d:\repos\gestor de tareas\agents.md`

### C. Diagramas de Tipos Relevantes

```
Document (base)
  |-- id: string
  |-- type: DocumentType
  |-- version: number
  |-- createdAt: string (ISO)
  |-- updatedAt: string (ISO)
  |-- approved: boolean
  |-- content: string
  |
  +-- DesignDocument (extends Document)
        |-- type: DocumentType.DESIGN
        |-- overview: string
        |-- architecture: string
        |-- components: Component[]
        |     |-- id: string (COMP-N)
        |     |-- name: string
        |     |-- description: string
        |     |-- interfaces: InterfaceDefinition[]
        |     |     |-- name: string
        |     |     |-- methods: string[]
        |     |-- implementsRequirements: string[] (REQ-N refs)
        |
        |-- dataModels: DataModel[]
        |     |-- name: string
        |     |-- fields: string[]
        |
        |-- requirementLinks: RequirementLink[]
              |-- requirementId: string
              |-- designElementId: string
              |-- elementType: 'component' | 'interface' | 'dataModel'
```

### D. Codigos de Error - Referencia Rapida

| Codigo | Tipo | Origen | Descripcion |
|--------|------|--------|-------------|
| E001 | throw Error | `generate()` | Requirements no aprobados |
| E002 | throw Error | `parseResponse()` | No se encontro JSON con "components" |
| E003 | throw Error | `parseResponse()` | JSON malformado |
| E004 | throw Error | propagado | Fallo de ClaudeSDKClient |
| DESIGN_NO_COMPONENTS | ValidationError | `validate()` | 0 componentes en el diseno |
| DESIGN_COMP_NO_REQ | ValidationError | `validate()` | Componente sin references a requirements |
| DESIGN_UNCOVERED_REQ | ValidationWarning | `validate()` | Requirement no cubierto por ningun componente |

### E. Historial de Cambios

| Version | Fecha | Autor | Cambios |
|---------|-------|-------|---------|
| 1.0 | 2026-02-14 | Arquitecto de Especificaciones (Claude Opus 4.6) | Version inicial del contrato |
