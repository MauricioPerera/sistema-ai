# Sistema AI con Claude SDK

Sistema de IA que orquesta la generacion de documentacion y ejecucion de tareas usando Claude SDK.
Flujo completo: Requirements -> Design -> Tasks -> Execution, con aprobacion del usuario en cada fase.

## Comandos

```bash
npm run build          # Compilar TypeScript a dist/
npm run start          # Ejecutar CLI (node dist/cli.js)
npm run test           # Ejecutar todos los tests (82 tests, 13 suites)
npm run test:unit      # Solo tests unitarios
npm run test:properties # Solo tests de propiedades (fast-check)
npm run test:coverage  # Tests con reporte de cobertura
```

### CLI

```bash
node dist/cli.js start               # Iniciar nuevo flujo (estado limpio)
node dist/cli.js start --mode=cli    # Forzar modo CLI (suscripcion Claude Code)
node dist/cli.js start --mode=api    # Forzar modo API (requiere ANTHROPIC_API_KEY)
node dist/cli.js resume              # Continuar desde estado guardado
node dist/cli.js status              # Ver progreso actual
```

## Estructura del proyecto

```
src/
  types.ts                  # Modelos de datos: Document, Requirement, Task, Phase, enums
  claude-sdk-client.ts      # Cliente dual (API / CLI) para comunicarse con Claude
  requirements-generator.ts # Genera RequirementsDocument desde instrucciones del usuario
  design-generator.ts       # Genera DesignDocument desde requirements aprobados
  task-generator.ts         # Genera TaskDocument desde design aprobado, con orden topologico
  task-validator.ts         # Valida resultados de tareas contra criterios de aceptacion
  task-executor.ts          # Ejecuta tareas secuencialmente, maneja estados
  state-manager.ts          # Persistencia de documentos y estado en .sistema-ai/
  traceability-manager.ts   # Mapeo bidireccional: requirements <-> design <-> tasks
  orchestrator.ts           # Controlador principal del flujo de fases
  cli.ts                    # Punto de entrada CLI con readline interactivo
  index.ts                  # Exportaciones publicas del modulo

tests/
  unit/                     # Tests unitarios (jest)
    claude-sdk-client.test.ts
    requirements-generator.test.ts
    design-generator.test.ts
    task-generator.test.ts
    task-validator.test.ts
    task-executor.test.ts
    orchestrator.test.ts
    state-manager.test.ts
    traceability-manager.test.ts
  properties/               # Tests de propiedades (fast-check)
    document-generation.property.test.ts
    task-execution.property.test.ts
    traceability.property.test.ts
    persistence.property.test.ts
```

## Arquitectura

### Flujo principal (Orchestrator)

1. **Requirements Phase** - El usuario describe lo que quiere, Claude genera un RequirementsDocument con criterios EARS
2. **Design Phase** - Claude genera un DesignDocument con componentes, interfaces y modelos de datos
3. **Task Generation Phase** - Claude genera un TaskDocument con tareas ordenadas por dependencias (Kahn's algorithm)
4. **Execution Phase** - Se ejecutan las tareas secuencialmente, Claude genera codigo para cada una

Cada fase: generar -> mostrar al usuario -> pedir aprobacion -> si rechaza, pedir feedback y refinar -> repetir

### Modelos clave (types.ts)

| Tipo | Descripcion |
|------|-------------|
| `RequirementsDocument` | Contiene `Requirement[]` con user stories y `AcceptanceCriterion[]` (patron EARS) |
| `DesignDocument` | Contiene `Component[]`, `DataModel[]`, `RequirementLink[]` |
| `TaskDocument` | Contiene `Task[]` con dependencias, y `DependencyGraph` |
| `SystemState` | Fase actual, documentos, estado de ejecucion, mapa de trazabilidad |

### Enums

| Enum | Valores |
|------|---------|
| `Phase` | `requirements`, `design`, `task_generation`, `execution`, `completed` |
| `TaskState` | `pending`, `in_progress`, `completed`, `failed`, `blocked` |
| `EARSPattern` | `ubiquitous`, `event_driven`, `state_driven`, `unwanted_event`, `optional`, `complex` |
| `DependencyType` | `hard`, `soft`, `conflict` |

### ClaudeSDKClient (claude-sdk-client.ts)

Dos modos de operacion:
- **API mode**: Usa `@anthropic-ai/sdk` con `ANTHROPIC_API_KEY`
- **CLI mode**: Ejecuta `claude --print` como subproceso via `spawn` + stdin pipe. Usa la suscripcion de Claude Code sin necesidad de API key

Auto-detecta: si hay API key usa API, si no usa CLI.

### Persistencia (state-manager.ts)

Directorio `.sistema-ai/` (relativo al cwd donde se ejecuta el comando):

```
.sistema-ai/
  state.json          # Estado global (fase actual, referencias)
  requirements.json   # Documento de requerimientos
  design.json         # Documento de diseno
  tasks.json          # Documento de tareas
  .history/           # Historial de versiones
    requirements/     # Versiones de requirements (v1_timestamp.json, v2_...)
    design/           # Versiones de design
    tasks/            # Versiones de tasks
```

## Contratos de Especificacion

Contratos formales que definen el comportamiento esperado de cada modulo. Ubicados en `contracts/`.

```
contracts/
  requirements-generator.contract.md  # RequirementsGenerator: generate, refine, validate
  design-generator.contract.md        # DesignGenerator: generate, refine, validate
  task-execution.contract.md          # TaskGenerator + TaskExecutor: DAG, estados, ejecucion
  state-traceability.contract.md      # StateManager + TraceabilityManager: persistencia, trazabilidad
```

### Estructura de cada contrato

Cada contrato sigue 7 secciones estandar:

| Seccion | Contenido |
|---------|-----------|
| **1. MUST DO** | Funcionalidades requeridas, flujos, inputs/outputs por metodo |
| **2. MUST NOT** | Anti-patterns prohibidos, limites de alcance, restricciones |
| **3. ACCEPTANCE** | Criterios Gherkin, casos de prueba tabulados, metricas de cobertura, Definition of Done |
| **4. ERROR HANDLING** | Codigos de error, estrategia de fallback, recuperacion |
| **5. ASSUMPTIONS** | Precondiciones por metodo, dependencias, datos de entrada esperados |
| **6. CONSTRAINTS** | Limites tecnicos, de negocio, de seguridad, gaps conocidos |
| **7. INVARIANTS** | Propiedades formales con precondiciones/postcondiciones/excepciones |

### Cobertura de modulos

| Contrato | Modulo(s) | Invariantes | Casos de prueba | Gaps identificados |
|----------|-----------|-------------|-----------------|-------------------|
| `requirements-generator.contract.md` | `RequirementsGenerator` | 2 (generate->validate, refine preserva identidad) | 14 (T01-T14) | 9 en validate() |
| `design-generator.contract.md` | `DesignGenerator` | 6 (INV-01 a INV-06) | 15 (T01-T15) | 9 limites de alcance |
| `task-execution.contract.md` | `TaskGenerator` + `TaskExecutor` | 9 (DAG, estados, secuencialidad) | 26 (TG-T01..T10 + TE-T01..T16) | DependencyType.SOFT/CONFLICT no usados |
| `state-traceability.contract.md` | `StateManager` + `TraceabilityManager` | 14 (SM-1..SM-6 + TM-1..TM-8) | 28 (SM-T01..T12 + TM-T01..T16) | 6 gaps de tests (GAP-01..GAP-06) |

### Uso de los contratos

- **Validar implementacion**: Los criterios de aceptacion (seccion 3) definen el comportamiento exacto esperado
- **Generar tests**: Los casos de prueba tabulados sirven como especificacion para tests unitarios y de propiedades
- **Identificar gaps**: La seccion de gaps conocidos (seccion 6) lista mejoras pendientes en validacion
- **Onboarding**: Los contratos documentan precondiciones, postcondiciones y limites de cada modulo

## Dependencias

- `@anthropic-ai/sdk` - SDK oficial de Anthropic (modo API)
- `@anthropic-ai/claude-code` - CLI de Claude Code (modo CLI)
- `typescript` - Lenguaje
- `jest` + `ts-jest` - Testing
- `fast-check` - Property-based testing

## Convenciones

- TypeScript estricto (`strict: true` en tsconfig)
- Target ES2022, modulos CommonJS
- Tests: Jest con `ts-jest`, timeout de 30s para property tests
- Cobertura minima: 65% branches, 80% functions/lines/statements
- Archivos de test siguen el patron `*.test.ts` (unit) y `*.property.test.ts` (properties)
