# Contrato: RequirementsGenerator

> **Version**: 1.0
> **Fecha**: 2026-02-14
> **Estado**: Draft
> **Autor**: Arquitecto de Especificaciones (Claude Opus 4.6)
> **Modulo**: `src/requirements-generator.ts`
> **Proyecto**: Sistema AI con Claude SDK

## Resumen Ejecutivo

RequirementsGenerator es el modulo responsable de transformar instrucciones en lenguaje natural del usuario en un documento estructurado de requerimientos de software (`RequirementsDocument`). Utiliza Claude SDK como motor de generacion, produciendo requerimientos con user stories y criterios de aceptacion basados en el patron EARS. Soporta generacion inicial, refinamiento iterativo con feedback del usuario, y validacion estructural del documento resultante.

---

## 1. Que debe hacer (MUST DO)

### 1.1 Objetivo Principal

Generar, refinar y validar documentos de requerimientos de software (`RequirementsDocument`) a partir de instrucciones del usuario, delegando la generacion de contenido a Claude SDK y garantizando la integridad estructural del resultado.

### 1.2 Funcionalidades Requeridas

- [ ] **generate(instructions)**: Generar un `RequirementsDocument` completo desde instrucciones en texto libre
  - Enviar prompt estructurado a Claude SDK con system prompt de ingenieria de requerimientos
  - Parsear la respuesta JSON de Claude
  - Construir un `RequirementsDocument` con metadatos (id, tipo, version, timestamps)
  - Retornar documento con `version: 1`, `approved: false`, `type: DocumentType.REQUIREMENTS`

- [ ] **refine(current, feedback)**: Refinar un documento existente incorporando feedback del usuario
  - Enviar el documento actual + feedback como contexto a Claude SDK
  - Parsear la respuesta refinada
  - Preservar metadatos del documento original (id, createdAt, type)
  - Incrementar version en +1
  - Actualizar `updatedAt` al momento del refinamiento
  - Retornar documento refinado manteniendo la estructura valida

- [ ] **validate(doc)**: Validar la integridad estructural de un `RequirementsDocument`
  - Verificar que exista al menos 1 requirement
  - Verificar que cada requirement tenga id, title, y userStory no vacios
  - Verificar que cada requirement tenga al menos 1 AcceptanceCriterion
  - Verificar que cada criterion tenga un earsPattern valido (miembro del enum `EARSPattern`)
  - Retornar `ValidationResult` con `valid: true` si no hay errores, y la lista de errores/warnings

- [ ] **parseResponse(response)** (privado): Extraer y parsear JSON de la respuesta de Claude
  - Buscar patron JSON con clave "requirements" en la respuesta
  - Lanzar error descriptivo si no se encuentra JSON o si es invalido

### 1.3 Flujos Principales

```
FLUJO DE GENERACION (Happy Path):
  Usuario proporciona instructions (string no vacio)
    -> RequirementsGenerator.generate(instructions)
      -> Construye prompt con instrucciones del usuario
      -> client.sendPrompt(prompt, { metadata: { systemPrompt } })
      -> Claude retorna JSON con array "requirements"
      -> parseResponse() extrae y valida JSON
      -> Construye RequirementsDocument con metadatos
    -> Retorna RequirementsDocument (version=1, approved=false)

FLUJO DE REFINAMIENTO:
  Usuario proporciona feedback sobre documento existente
    -> RequirementsGenerator.refine(currentDoc, feedback)
      -> Serializa requirements actuales a JSON
      -> Construye prompt con documento actual + feedback
      -> client.sendPrompt(prompt, { metadata: { systemPrompt } })
      -> Claude retorna JSON con requirements actualizados
      -> parseResponse() extrae y valida JSON
      -> Merge: spread del documento actual + nuevos requirements + version+1
    -> Retorna RequirementsDocument refinado

FLUJO DE VALIDACION:
  Sistema necesita verificar integridad del documento
    -> RequirementsGenerator.validate(doc)
      -> Verifica requirements.length > 0
      -> Para cada requirement: verifica id, title, userStory, acceptanceCriteria
      -> Para cada criterion: verifica earsPattern valido
      -> Acumula errores y warnings
    -> Retorna ValidationResult { valid, errors, warnings }
```

### 1.4 Inputs y Outputs

#### generate()

| Input | Tipo | Requerido | Descripcion |
|-------|------|-----------|-------------|
| instructions | `string` | Si | Descripcion en lenguaje natural de lo que el usuario quiere construir |

| Output | Tipo | Descripcion |
|--------|------|-------------|
| RequirementsDocument | `RequirementsDocument` | Documento con id unico, version=1, approved=false, array de Requirement[] |

#### refine()

| Input | Tipo | Requerido | Descripcion |
|-------|------|-----------|-------------|
| current | `RequirementsDocument` | Si | Documento existente a refinar |
| feedback | `string` | Si | Feedback del usuario sobre que cambiar/mejorar |

| Output | Tipo | Descripcion |
|--------|------|-------------|
| RequirementsDocument | `RequirementsDocument` | Documento refinado con version incrementada |

#### validate()

| Input | Tipo | Requerido | Descripcion |
|-------|------|-----------|-------------|
| doc | `RequirementsDocument` | Si | Documento a validar |

| Output | Tipo | Descripcion |
|--------|------|-------------|
| ValidationResult | `ValidationResult` | Resultado con valid (boolean), errors[], warnings[] |

---

## 2. Que NO debe hacer (MUST NOT)

### 2.1 Fuera de Alcance
- No genera documentos de diseno (`DesignDocument`) -- eso es responsabilidad de `DesignGenerator`
- No genera tareas (`TaskDocument`) -- eso es responsabilidad de `TaskGenerator`
- No persiste documentos en disco -- eso es responsabilidad de `StateManager`
- No gestiona aprobacion del usuario -- eso es responsabilidad del `Orchestrator`
- No ejecuta codigo ni tareas
- No maneja trazabilidad entre documentos -- eso es responsabilidad de `TraceabilityManager`

### 2.2 Anti-patterns Prohibidos
- No llamar a Claude sin system prompt de ingenieria de requerimientos -- asegura consistencia en el formato de respuesta
- No mutar el documento `current` pasado a `refine()` -- siempre retornar un nuevo objeto via spread
- No aceptar respuestas de Claude que no contengan JSON valido -- lanzar error explicitamente
- No generar IDs de requirement fuera del formato `REQ-N` -- el system prompt lo especifica
- No generar IDs de criterion fuera del formato `REQ-N.M` -- el system prompt lo especifica
- No retornar documentos con `approved: true` -- la aprobacion es responsabilidad del Orchestrator
- No hacer retry automatico ante fallos de Claude -- la estrategia de retry es responsabilidad de la capa superior

### 2.3 Restricciones de Implementacion
- No usar otra fuente de generacion que no sea `ClaudeSDKClient` -- la clase recibe el client por inyeccion de dependencias
- No modificar el `SYSTEM_PROMPT` en runtime -- es constante del modulo
- No agregar estado mutable a la clase -- `RequirementsGenerator` es stateless excepto por la referencia al client
- No importar modulos de persistencia o filesystem directamente

---

## 3. Como se que esta bien (ACCEPTANCE)

### 3.1 Criterios de Aceptacion

#### generate()

```gherkin
DADO que el usuario proporciona instrucciones no vacias
CUANDO se invoca generate(instructions)
ENTONCES el documento retornado debe tener:
  - type == DocumentType.REQUIREMENTS
  - version == 1
  - approved == false
  - id no vacio (generado con timestamp + random)
  - createdAt y updatedAt como ISO strings validos
  - requirements con al menos 1 elemento
  - cada requirement con id (formato REQ-N), title no vacio, userStory no vacio
  - cada requirement con al menos 1 AcceptanceCriterion
  - cada criterion con id (formato REQ-N.M), description no vacia, earsPattern valido
```

```gherkin
DADO que Claude retorna una respuesta sin JSON valido
CUANDO se invoca generate(instructions)
ENTONCES debe lanzar Error con mensaje "Could not parse requirements from Claude response"
```

```gherkin
DADO que Claude retorna JSON malformado
CUANDO se invoca generate(instructions)
ENTONCES debe lanzar Error con mensaje "Invalid JSON in Claude response for requirements"
```

#### refine()

```gherkin
DADO un RequirementsDocument existente con version N
CUANDO se invoca refine(current, feedback)
ENTONCES el documento retornado debe tener:
  - version == N + 1
  - id == current.id (preservado)
  - createdAt == current.createdAt (preservado)
  - type == current.type (preservado)
  - updatedAt > current.updatedAt (actualizado)
  - approved == current.approved (preservado via spread)
  - requirements con estructura valida (mismas reglas que generate)
```

#### validate()

```gherkin
DADO un RequirementsDocument con 0 requirements
CUANDO se invoca validate(doc)
ENTONCES debe retornar { valid: false, errors: [{ code: 'REQ_EMPTY', ... }] }
```

```gherkin
DADO un RequirementsDocument con un requirement sin id
CUANDO se invoca validate(doc)
ENTONCES debe retornar { valid: false, errors: [{ code: 'REQ_NO_ID', ... }] }
```

```gherkin
DADO un RequirementsDocument con un requirement sin title
CUANDO se invoca validate(doc)
ENTONCES debe retornar { valid: false, errors: [{ code: 'REQ_NO_TITLE', ... }] }
```

```gherkin
DADO un RequirementsDocument con un requirement sin userStory
CUANDO se invoca validate(doc)
ENTONCES debe retornar { valid: false, errors: [{ code: 'REQ_NO_STORY', ... }] }
```

```gherkin
DADO un RequirementsDocument con un requirement con acceptanceCriteria vacio
CUANDO se invoca validate(doc)
ENTONCES debe retornar { valid: false, errors: [{ code: 'REQ_NO_CRITERIA', ... }] }
```

```gherkin
DADO un RequirementsDocument con un criterion con earsPattern invalido
CUANDO se invoca validate(doc)
ENTONCES debe retornar { valid: true, warnings: [{ code: 'REQ_INVALID_EARS', ... }] }
  (NOTA: earsPattern invalido genera WARNING, no ERROR -- el documento sigue siendo valid)
```

```gherkin
DADO un RequirementsDocument generado correctamente por generate()
CUANDO se invoca validate(doc) sobre ese mismo documento
ENTONCES debe retornar { valid: true, errors: [], warnings: [] }
  (INVARIANTE: generate -> validate siempre produce valid:true)
```

### 3.2 Casos de Prueba Requeridos

| ID | Escenario | Input | Output Esperado | Prioridad |
|----|-----------|-------|-----------------|-----------|
| T01 | Generacion basica exitosa | `"Build a login system"` | RequirementsDocument con version=1, approved=false, >=1 requirement | Alta |
| T02 | Refinamiento incrementa version | Doc v1 + `"Add password reset"` | Doc v2 con requirements actualizados | Alta |
| T03 | Validacion documento valido | Doc generado correctamente | `{ valid: true, errors: [] }` | Alta |
| T04 | Validacion documento sin requirements | Doc con `requirements: []` | `{ valid: false, errors: [REQ_EMPTY] }` | Alta |
| T05 | Validacion requirement sin criteria | Req con `acceptanceCriteria: []` | `{ valid: false, errors: [REQ_NO_CRITERIA] }` | Alta |
| T06 | Validacion requirement sin id | Req con `id: ""` | `{ valid: false, errors: [REQ_NO_ID] }` | Media |
| T07 | Validacion requirement sin title | Req con `title: ""` | `{ valid: false, errors: [REQ_NO_TITLE] }` | Media |
| T08 | Validacion requirement sin userStory | Req con `userStory: ""` | `{ valid: false, errors: [REQ_NO_STORY] }` | Media |
| T09 | Warning por EARS pattern invalido | Criterion con `earsPattern: "invalid"` | `{ valid: true, warnings: [REQ_INVALID_EARS] }` | Media |
| T10 | Error de parseo: respuesta sin JSON | `"this is not json"` | Throws `"Could not parse requirements"` | Alta |
| T11 | Error de parseo: JSON malformado | `'{ "requirements": BROKEN }'` | Throws `"Invalid JSON"` | Alta |
| T12 | Property: estructura valida para inputs arbitrarios | fc.array de requirements validos | validate() retorna valid:true | Alta |
| T13 | Refinamiento preserva id y createdAt | Doc original + feedback | refined.id == original.id, refined.createdAt == original.createdAt | Media |
| T14 | Generacion establece timestamps ISO | Cualquier instruccion | createdAt y updatedAt son ISO 8601 strings | Baja |

### 3.3 Metricas de Exito
- [ ] Cobertura de branches: >= 65%
- [ ] Cobertura de funciones: >= 80%
- [ ] Cobertura de lineas: >= 80%
- [ ] Cobertura de statements: >= 80%
- [ ] Property tests: 100 runs por propiedad sin fallos

### 3.4 Definition of Done
- [ ] Los tres metodos publicos (generate, refine, validate) implementados
- [ ] Todos los tests unitarios pasando (T01-T14)
- [ ] Property tests pasando (fast-check, 100 runs)
- [ ] Cobertura minima cumplida (65% branches, 80% functions/lines/statements)
- [ ] El invariante generate()->validate() produce valid:true verificado
- [ ] Manejo de errores de parseo con mensajes descriptivos
- [ ] Sin estado mutable en la clase (stateless excepto client)
- [ ] TypeScript estricto (`strict: true`) sin errores de compilacion

---

## 4. Que pasa si falla (ERROR HANDLING)

### 4.1 Errores Esperados

| Codigo | Condicion | Respuesta | Accion de Usuario |
|--------|-----------|-----------|-------------------|
| `PARSE_NO_JSON` | La respuesta de Claude no contiene JSON con clave "requirements" | Throws `Error("Could not parse requirements from Claude response")` | Reintentar la generacion con instrucciones mas claras |
| `PARSE_INVALID_JSON` | La respuesta de Claude contiene JSON malformado | Throws `Error("Invalid JSON in Claude response for requirements")` | Reintentar la generacion |
| `CLAUDE_SDK_ERROR` | El client.sendPrompt falla (network, auth, rate limit) | Propaga el error del ClaudeSDKClient sin modificar | Verificar configuracion de API key o conexion |

### 4.2 Codigos de Validacion

| Codigo | Severidad | Condicion | Mensaje |
|--------|-----------|-----------|---------|
| `REQ_EMPTY` | ERROR | `requirements.length === 0` | "Requirements document has no requirements" |
| `REQ_NO_ID` | ERROR | `!req.id` (id falsy) | "Requirement is missing an ID" |
| `REQ_NO_TITLE` | ERROR | `!req.title` (title falsy) | "Requirement {id} is missing a title" |
| `REQ_NO_STORY` | ERROR | `!req.userStory` (userStory falsy) | "Requirement {id} is missing a user story" |
| `REQ_NO_CRITERIA` | ERROR | `!req.acceptanceCriteria \|\| req.acceptanceCriteria.length === 0` | "Requirement {id} has no acceptance criteria" |
| `REQ_INVALID_EARS` | WARNING | `earsPattern` no es miembro de `EARSPattern` enum | "Criterion {id} has invalid EARS pattern: {value}" |

### 4.3 Estrategia de Fallback
- Si Claude retorna una respuesta que no se puede parsear: NO hay fallback automatico. Se lanza error y la capa superior (Orchestrator) decide si reintentar.
- Si la validacion falla: El Orchestrator solicita feedback al usuario y llama a refine() para corregir.
- No existe circuit breaker ni retry en este modulo -- esa responsabilidad es del Orchestrator.

### 4.4 Logging y Monitoreo
- Nivel de log: No implementado en el modulo actual. Los errores se propagan via excepciones.
- El `content` field del documento almacena la respuesta raw de Claude para auditoria/debugging.

### 4.5 Recuperacion
- **Retry policy**: No aplica a este modulo. El Orchestrator implementa el ciclo generar->aprobar->refinar.
- **Rollback**: El `StateManager` mantiene historial de versiones en `.sistema-ai/.history/requirements/`. Si un refinamiento produce un documento peor, se puede restaurar una version anterior desde el historial.

---

## 5. Que supuestos tiene (ASSUMPTIONS)

### 5.1 Precondiciones

#### Para generate()
- [ ] `instructions` es un string no vacio
- [ ] `this.client` es una instancia valida de `ClaudeSDKClient` (inyectada en constructor)
- [ ] El client esta configurado correctamente (API key valida o CLI disponible)
- [ ] Claude es capaz de responder con JSON que contenga la clave "requirements"

#### Para refine()
- [ ] `current` es un `RequirementsDocument` valido y completo
- [ ] `current.version` es un entero positivo
- [ ] `feedback` es un string no vacio con instrucciones de mejora
- [ ] `this.client` esta operativo

#### Para validate()
- [ ] `doc` es un objeto que conforma la interfaz `RequirementsDocument`
- [ ] `doc.requirements` es un array (puede estar vacio)
- [ ] No requiere conexion a Claude (operacion local/sincrona)

### 5.2 Dependencias

| Dependencia | Tipo | Critica | Descripcion |
|-------------|------|---------|-------------|
| `ClaudeSDKClient` | Modulo interno | Si | Cliente para comunicacion con Claude (API o CLI mode) |
| `@anthropic-ai/sdk` | Libreria | Si (modo API) | SDK oficial de Anthropic, usado por ClaudeSDKClient |
| `@anthropic-ai/claude-code` | Libreria | Si (modo CLI) | CLI de Claude Code, usado por ClaudeSDKClient |
| `types.ts` | Modulo interno | Si | Modelos: RequirementsDocument, Requirement, AcceptanceCriterion, EARSPattern, ValidationResult |
| TypeScript | Lenguaje (ES2022) | Si | Target de compilacion |

### 5.3 Datos de Entrada Esperados

#### Respuesta de Claude (parseResponse)
- **Formato**: String que contiene JSON embebido
- **Estructura JSON esperada**:
```json
{
  "requirements": [
    {
      "id": "REQ-1",
      "title": "string",
      "userStory": "As a ... I want ... so that ...",
      "acceptanceCriteria": [
        {
          "id": "REQ-1.1",
          "description": "WHEN ... THE system SHALL ...",
          "earsPattern": "event_driven"
        }
      ]
    }
  ]
}
```
- **Encoding**: UTF-8
- **Extraccion**: Regex `/\{[\s\S]*"requirements"[\s\S]*\}/` busca el primer bloque JSON valido
- **Nota**: La respuesta de Claude puede contener texto adicional antes/despues del JSON; el parser lo maneja

### 5.4 Estado del Sistema
- **Autenticacion de usuario**: No aplica a este modulo (no interactua con usuarios directamente)
- **Autenticacion de Claude**: Manejada por `ClaudeSDKClient` (API key o suscripcion CLI)
- **Fase del sistema**: Este modulo se invoca durante `Phase.REQUIREMENTS` del flujo del Orchestrator
- **Estado previo requerido**: Ninguno -- `generate()` es el punto de entrada del flujo completo

---

## 6. Que limites tiene (CONSTRAINTS)

### 6.1 Limites Tecnicos
- **Dependencia de LLM**: La calidad de los requirements depende enteramente de la respuesta de Claude. El modulo no puede garantizar calidad semantica, solo estructura.
- **Parseo regex**: La extraccion de JSON usa regex simple (`/\{[\s\S]*"requirements"[\s\S]*\}/`) que puede fallar con respuestas que contengan multiples bloques JSON o JSON anidado con la misma clave.
- **Generacion de IDs internos**: Los IDs del documento (`generateId()`) usan `Date.now().toString(36)` + random, lo cual no garantiza unicidad absoluta en ejecuciones concurrentes (no es UUID).
- **Timeout**: Heredado del `ClaudeSDKClient`. El modulo no tiene timeout propio.
- **Tamano de respuesta**: Limitado por el context window de Claude y la configuracion del client.

### 6.2 Limites de Negocio

#### Formatos Esperados (especificados en system prompt, no validados programaticamente)

| Elemento | Formato | Validado por validate() |
|----------|---------|------------------------|
| Requirement ID | `REQ-N` (ej: REQ-1, REQ-15) | Solo verifica no-falsy |
| Criterion ID | `REQ-N.M` (ej: REQ-1.1, REQ-2.3) | No validado |
| User Story | "As a [role] I want [feature] so that [benefit]" | Solo verifica no-falsy |
| EARS description | Segun patron (WHEN/WHILE/IF/WHERE/THE) | No validado |
| EARS pattern enum | `ubiquitous\|event_driven\|state_driven\|unwanted_event\|optional\|complex` | Si (como warning) |

#### Valores Validos del Enum EARSPattern
```typescript
'ubiquitous' | 'event_driven' | 'state_driven' | 'unwanted_event' | 'optional' | 'complex'
```

### 6.3 Limites de Seguridad
- **Inyeccion de prompt**: Las instrucciones del usuario se pasan directamente al prompt de Claude sin sanitizacion. Un usuario malicioso podria intentar manipular la salida.
- **Datos sensibles**: El campo `content` almacena la respuesta raw de Claude, que se persiste en `.sistema-ai/requirements.json`. No se hace redaccion de informacion sensible.
- **No hay control de acceso**: Cualquier proceso con acceso al filesystem puede leer/modificar los documentos persistidos.

### 6.4 Gaps Conocidos (v1)

| Gap | Descripcion | Impacto | Posible Mejora |
|-----|-------------|---------|----------------|
| G01 | `validate()` no verifica formato de `req.id` (REQ-N) | IDs no conformes pasan validacion | Agregar regex validation `/^REQ-\d+$/` |
| G02 | `validate()` no verifica unicidad de IDs | IDs duplicados pasan validacion | Agregar Set-based uniqueness check |
| G03 | `validate()` no verifica formato de user story | Stories sin formato "As a..." pasan validacion | Agregar regex para "As a...I want...so that..." |
| G04 | `validate()` no verifica formato de criterion ID (REQ-N.M) | IDs de criteria no conformes pasan validacion | Agregar regex validation `/^REQ-\d+\.\d+$/` |
| G05 | `validate()` no verifica que criterion ID corresponda a su requirement padre | REQ-1.1 podria estar bajo REQ-2 | Agregar validacion de parentesco |
| G06 | `validate()` no verifica `description` no vacia en criteria | Criterios con description vacia pasan validacion | Agregar check `!ac.description` |
| G07 | EARS pattern invalido genera warning, no error | Documentos con patterns invalidos son `valid: true` | Considerar si deberia ser error |
| G08 | No hay sanitizacion de input del usuario | Posible prompt injection | Agregar sanitizacion basica |
| G09 | Regex de parseo puede ser greedy con multiples JSON | Podria capturar JSON incorrecto | Usar parser JSON mas robusto |

---

## 7. Contratos Formales

### 7.1 Contrato de generate()

```
PRECONDICIONES:
  - instructions !== "" && instructions !== null && instructions !== undefined
  - this.client es instancia valida de ClaudeSDKClient
  - Claude responde con JSON que contiene clave "requirements"

POSTCONDICIONES:
  - RETORNA doc: RequirementsDocument donde:
    - doc.id es string no vacio (formato: timestamp36 + random)
    - doc.type === DocumentType.REQUIREMENTS
    - doc.version === 1
    - doc.approved === false
    - doc.createdAt es ISO 8601 string
    - doc.updatedAt es ISO 8601 string
    - doc.createdAt === doc.updatedAt (mismo momento)
    - doc.content === respuesta raw de Claude
    - doc.requirements.length >= 1
    - PARA CADA req EN doc.requirements:
      - req.id es string no vacio (formato esperado: REQ-N)
      - req.title es string no vacio
      - req.userStory es string no vacio (formato esperado: "As a... I want... so that...")
      - req.acceptanceCriteria.length >= 1
      - PARA CADA ac EN req.acceptanceCriteria:
        - ac.id es string no vacio (formato esperado: REQ-N.M)
        - ac.description es string no vacio
        - ac.earsPattern es string (valor esperado: miembro de EARSPattern)

EXCEPCIONES:
  - SI Claude no retorna JSON con "requirements" -> throws Error("Could not parse requirements from Claude response")
  - SI el JSON es malformado -> throws Error("Invalid JSON in Claude response for requirements")
  - SI client.sendPrompt falla -> propaga error del client
```

### 7.2 Contrato de refine()

```
PRECONDICIONES:
  - current es RequirementsDocument valido y completo
  - current.version >= 1
  - feedback !== "" && feedback !== null && feedback !== undefined
  - this.client es instancia valida de ClaudeSDKClient

POSTCONDICIONES:
  - RETORNA refined: RequirementsDocument donde:
    - refined.id === current.id                    (PRESERVADO)
    - refined.type === current.type                (PRESERVADO)
    - refined.createdAt === current.createdAt      (PRESERVADO)
    - refined.version === current.version + 1      (INCREMENTADO)
    - refined.updatedAt >= current.updatedAt       (ACTUALIZADO)
    - refined.approved === current.approved        (PRESERVADO via spread)
    - refined.content === nueva respuesta raw de Claude
    - refined.requirements cumple mismas postcondiciones que generate()
    - La estructura es valida: validate(refined).valid === true
      (sujeto a la calidad de la respuesta de Claude)

EXCEPCIONES:
  - Mismas que generate() para errores de parseo
  - SI client.sendPrompt falla -> propaga error del client
```

### 7.3 Contrato de validate()

```
PRECONDICIONES:
  - doc conforma la interfaz RequirementsDocument
  - doc.requirements es un Array (puede estar vacio)

POSTCONDICIONES:
  - RETORNA result: ValidationResult donde:
    - result.valid === (result.errors.length === 0)
    - result.errors contiene un entry por cada violacion encontrada:
      - REQ_EMPTY si requirements.length === 0
      - REQ_NO_ID si algun req.id es falsy
      - REQ_NO_TITLE si algun req.title es falsy
      - REQ_NO_STORY si algun req.userStory es falsy
      - REQ_NO_CRITERIA si algun req no tiene acceptanceCriteria o esta vacio
    - result.warnings contiene un entry por cada:
      - REQ_INVALID_EARS si algun ac.earsPattern no es miembro de EARSPattern enum

INVARIANTES:
  - validate() es funcion pura: mismo input produce mismo output
  - validate() es sincrona (no requiere await)
  - validate() no modifica el documento de entrada
  - validate() no requiere conexion a Claude
```

### 7.4 Invariante: generate -> validate

```
PARA TODO instructions: string NO VACIO
  SI generate(instructions) retorna doc (no lanza excepcion)
  ENTONCES validate(doc).valid === true

JUSTIFICACION:
  - generate() depende de parseResponse() que extrae JSON valido
  - El JSON debe contener "requirements" (o parseResponse lanza error)
  - Si Claude sigue el system prompt, cada requirement tendra id, title,
    userStory y acceptanceCriteria con earsPattern valido
  - NOTA: Este invariante depende de que Claude siga el system prompt.
    Si Claude genera requirements con campos faltantes, el invariante
    se rompe. Esto es un riesgo inherente al uso de LLM.
```

### 7.5 Invariante: refine preserva identidad

```
PARA TODO current: RequirementsDocument, feedback: string NO VACIO
  SI refine(current, feedback) retorna refined (no lanza excepcion)
  ENTONCES:
    - refined.id === current.id
    - refined.type === current.type
    - refined.createdAt === current.createdAt
    - refined.version === current.version + 1
    - refined.updatedAt >= current.updatedAt
```

---

## Anexos

### A. Glosario

| Termino | Definicion |
|---------|------------|
| EARS Pattern | Easy Approach to Requirements Syntax -- patron estructurado para escribir criterios de aceptacion no ambiguos |
| User Story | Formato "As a [role] I want [capability] so that [benefit]" para expresar requerimientos desde perspectiva del usuario |
| RequirementsDocument | Documento raiz que contiene array de Requirement[], cada uno con AcceptanceCriterion[] |
| Requirement | Unidad de requerimiento con id (REQ-N), title, userStory y acceptanceCriteria |
| AcceptanceCriterion | Criterio verificable con id (REQ-N.M), description en formato EARS, y earsPattern enum |
| ValidationResult | Resultado de validacion con flag `valid`, array de `errors` y array de `warnings` |
| Refinement | Proceso de mejorar un documento existente basado en feedback del usuario |
| System Prompt | Instrucciones de contexto enviadas a Claude para guiar la generacion de respuestas |

### B. Referencias

| Recurso | Ubicacion |
|---------|-----------|
| Implementacion | `src/requirements-generator.ts` |
| Tipos / Modelos | `src/types.ts` |
| Tests unitarios | `tests/unit/requirements-generator.test.ts` |
| Property tests | `tests/properties/document-generation.property.test.ts` |
| Arquitectura del proyecto | `agents.md` |
| EARS Pattern (referencia) | Mavin, Wilkinson et al. "Easy Approach to Requirements Syntax" (IEEE RE 2009) |

### C. Diagrama de Dependencias

```
                    +-------------------+
                    |   Orchestrator    |
                    +--------+----------+
                             |
                             | invoca
                             v
                +----------------------------+
                | RequirementsGenerator      |
                |                            |
                | + generate(instructions)   |
                | + refine(current, feedback)|
                | + validate(doc)            |
                | - parseResponse(response)  |
                +------------+---------------+
                             |
                             | usa (DI)
                             v
                    +-------------------+
                    | ClaudeSDKClient   |
                    | + sendPrompt()    |
                    +-------------------+
                             |
                    +--------+--------+
                    |                 |
                    v                 v
              API Mode          CLI Mode
          (Anthropic SDK)    (claude --print)
```

### D. Historial de Cambios

| Version | Fecha | Autor | Cambios |
|---------|-------|-------|---------|
| 1.0 | 2026-02-14 | Claude Opus 4.6 | Version inicial del contrato de especificacion |
