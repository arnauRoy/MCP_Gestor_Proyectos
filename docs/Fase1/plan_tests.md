# Plan de arquitectura de tests — devHub (Fase 1A)

> Documento de referencia para reorganizar los tests existentes y crear los tests que faltan
> (tools MCP y services de aplicación). Respeta `AGENTS.md` y la separación de capas del proyecto.

## 1. Contexto actual

| Capa | Archivos clave | Responsabilidad |
|------|---------------|-----------------|
| **MCP tools** | `src/mcp/tools/projects.tools.ts`, `tasks.tools.ts` | Registran tools MCP. Solo validan con Zod, llaman a `application/services`, formatean salida y envuelven en `runTool`. Usan `getActorContext()` y `pickIdentifier`. |
| **Aplicación (services)** | `src/application/services/project.service.ts`, `task.service.ts` | Lógica de negocio: transacciones `db.transaction`, repositorios, validaciones de dominio (`NotFoundError`, `VersionConflictError`, `ValidationError`), historial, bloqueo optimista, resolución `id` vs `keyPrefix`/`shortKey`. |
| **Dominio** | `src/domain/errors.ts`, `types.ts`, `enums.ts` | Errores de dominio, `ActorContext`, enums de estado/prioridad. |
| **Infraestructura** | `src/infrastructure/repositories/*.ts`, `database/connection.ts` | Drizzle, repositorios, conexión PostgreSQL. |
| **Tests existentes** | `src/tests/unit/mcp/schemas/*.test.ts` | 35 tests pasando, typecheck limpio. Solo cubren schemas Zod. |

**Brecha respecto al proyecto (Regla 2 - separación de capas):** no hay tests de **tools MCP**, **services de aplicación** ni **dominio/infraestructura**. Falta cobertura de `comments` e `history` (Fase 1A) cuando se implementen.

## 2. Plan A — Organización de carpetas de tests

Objetivo: respetar la **Regla 2** (separación de capas) y que un test nunca cruce capas sin ser explícito (unit vs integración).

### Estructura propuesta

```
src/tests/
├── unit/
│   ├── mcp/
│   │   ├── schemas/                 # ya existe (project, task, sharedSchema)
│   │   ├── tools/                   # NUEVO
│   │   │   ├── projects.tools.test.ts
│   │   │   └── tasks.tools.test.ts
│   │   ├── context.test.ts          # NUEVO (getActorContext)
│   │   └── errors.test.ts           # NUEVO (runTool wrapper, opcional)
│   ├── application/
│   │   └── services/                # NUEVO
│   │       ├── project.service.test.ts
│   │       └── task.service.test.ts
│   ├── domain/                      # NUEVO
│   │   ├── errors.test.ts
│   │   └── types.test.ts            # opcional
│   └── infrastructure/              # NUEVO (solo si se decide testear repos sin DB)
│       ├── repositories/
│       │   ├── project.repository.test.ts
│       │   ├── tasks.repository.test.ts
│       │   └── history.repository.test.ts
│       └── database/
│           ├── connection.test.ts
│           └── errors.test.ts
├── integration/                     # NUEVO: toca DB real en Docker
│   ├── projects.test.ts
│   └── tasks.test.ts
└── vitest.setup.ts                  # NUEVO: mocks globales, cleanMocks entre tests
```

### Por qué esta organización

1. **Un test de unit no toca PostgreSQL.** Los tests de `unit/` mockean repositorios y `db`. Los de `integration/` usan la BD de Docker.
2. **Espejo del código fuente.** `src/tests/unit/mcp/tools/` prueba `src/mcp/tools/`; `src/tests/unit/application/services/` prueba `src/application/services/`.
3. **Fácil de escalar.** Al añadir `comments` y `history`, se replican las mismas subcarpetas.
4. **`vitest.setup.ts` centraliza `vi.mock` y `vi.clearAllMocks()`** para que ningún test afecte a otro.

## 3. Plan B — Tests de Tools MCP (`src/mcp/tools/`)

Una tool MCP hace: **(1) validar con Zod** (ya cubierto por schemas), **(2) delegar al service**, **(3) formatear respuesta**. Los tests se centran en (2) y (3), mockeando el service y `getActorContext`.

### Mocks necesarios

| Qué se mockea | Por qué |
|--------------|---------|
| `project.service` / `task.service` | La tool no debe tocar la BD. |
| `formatProject` / `formatTask` | Ver que se formatea la salida. |
| `getActorContext` | La tool inyecta el actor; en test se fija a un valor constante. |
| `runTool` | Envuelve la ejecución; se puede mockear para pasar la función interna. |

### Casos por tool (projects)

| Tool | Caso válido | Caso inválido / borde |
|------|-------------|----------------------|
| `create_project` | Llama `createProject(input, actor)`. | Service lanza `ValidationError` → se propaga. |
| `get_project` | Por `id` → `getProjectById`. Por `keyPrefix` → `getProjectByPrefix`. | Ambos definidos → `ValidationError(IDENTIFIER_MESSAGE)`. |
| `update_project` | Con cambios → `pickIdentifier` + `updateProject(id, expectedVersion, changes, actor)`. | `changes` vacío → `NO_CHANGES_MESSAGE` antes de consultar BD. |
| `delete_project` | Llama `softDeleteProject(identifier, expectedVersion, actor)`. | Falta `expectedVersion` → schema lo rechaza. |
| `list_projects` | Pasa `input` a `listProjects(input)`. | — |

### Casos por tool (tasks)

| Tool | Caso válido | Caso inválido / borde |
|------|-------------|----------------------|
| `create_task` | Llama `createTask({...input, estimatedHours: String, dueDate: Date}, actor)`. | — |
| `update_task` | Con cambios → `pickIdentifier(input.id, input.shortKey)` + `updateTask(...)`. | `changes` vacío → `NO_CHANGES_MESSAGE`. |
| `get_task` | Por `id` → `getTaskById`. Por `shortKey` → `getTaskByKey`. | Ninguno → `ValidationError(IDENTIFIER_MESSAGE)`. |
| `delete_task` | Llama `softDeleteTask(identifier, expectedVersion, actor)`. | — |
| `list_tasks` | Pasa filtros a `listTasks(input)`. | `projectId` + `projectKey` → schema lo rechaza. |

## 4. Plan C — Tests de Services (`src/application/services/`)

Aquí vive la lógica de negocio: validaciones, transacciones, historial, bloqueo optimista, resolución de identificador. Se mockean los **repositorios** y `db.transaction`.

### Mocks necesarios

| Qué se mockea | Por qué |
|--------------|---------|
| `db.transaction` | Sustituir por función que ejecute el callback con un `tx` falso. |
| `findProjectById`, `findProjectByPrefix`, `createProjectRepo`, `updateWithOptimisticLock`, `softDeleteWithOptimisticLock`, `findProjects` | project.service. |
| `findTaskById`, `findTaskByKey`, `createTaskRepo`, `getNextNumber`, `updateWithOptimisticLock`, `softDeleteWithOptimisticLock`, `findTasks` | task.service. |
| `createHistoryRepo` | Ver historial CREATED/UPDATED/DELETED. |
| `isUniqueViolation` | Traducir error 23505 a `ValidationError`. |

### Casos por service (project.service.ts)

| Método | Caso | Resultado esperado |
|--------|------|-------------------|
| `createProject` | Prefijo duplicado | `ValidationError` |
| | Prefijo o nombre vacío | `ValidationError` |
| | Éxito | Retorna proyecto + `createHistoryRepo` action `CREATED` |
| | Unique violation (BD) | `ValidationError` con mensaje de conflicto |
| `getProjectById` / `getProjectByPrefix` | No encontrado | `NotFoundError` |
| `updateProject` | `changes` vacío | `ValidationError("No hay cambios...")` |
| | `expectedVersion` no coincide | `VersionConflictError` |
| | Proyecto no encontrado | `NotFoundError` |
| | Éxito | `createHistoryRepo` action `UPDATED`, nombre trimado |
| `softDeleteProject` | Versión conflictiva | `VersionConflictError` |
| | No encontrado | `NotFoundError` |
| | Éxito | `createHistoryRepo` action `DELETED` |

### Casos por service (task.service.ts)

| Método | Caso | Resultado esperado |
|--------|------|-------------------|
| `createTask` | Título vacío | `ValidationError` |
| | `projectId` + `projectKey` ambos | `ValidationError` |
| | Proyecto no encontrado | `NotFoundError` |
| | Unique violation | `ValidationError` (clave/número duplicado) |
| | Éxito | `shortKey = PREFIX-N`, history `CREATED`, `source` fallback a `actor.clientSource` |
| `getTaskById` / `getTaskByKey` | No encontrado | `NotFoundError` |
| `updateTask` | Sin cambios definidos | `ValidationError` |
| | Versión conflictiva | `VersionConflictError` |
| | No encontrado | `NotFoundError` |
| | Título vacío tras trim | `ValidationError` |
| `listTasks` | `limit` 0 → 1, `limit` 101 → 100 | Clampado |
| | `projectKey` → resuelve a `projectId` vía `getProjectByPrefix` | Llama servicio con `projectId` resuelto |
| `softDeleteTask` | Como `updateTask` pero action `DELETED` | — |

## 5. Cronograma por fases pequeñas y verificables

Cada fase termina con `npm run typecheck` + `npm test`.

| Fase | Qué se hace | Criterio de aceptación |
|------|-------------|------------------------|
| **Fase 0** | Crear `src/tests/vitest.setup.ts` y organizar `src/tests/unit/mcp/tools/` | `npm test` sigue pasando (35 tests). |
| **Fase 1** | Tests de `projects.tools.ts` (mockeando service) | Typecheck OK + tests de tools pasan. |
| **Fase 2** | Tests de `tasks.tools.ts` (mockeando service) | Idem. |
| **Fase 3** | Tests de `project.service.ts` (mockeando repos + `db.transaction`) | Idem. |
| **Fase 4** | Tests de `task.service.ts` (mockeando repos + `db.transaction`) | Idem. |
| **Fase 5** | Tests de `domain/errors.ts` y `context.ts` (opcional pero recomendado) | Idem. |
| **Fase 6** | Tests de integración contra Docker (`src/tests/integration/`) | Requieren DB levantada; se marcan aparte. |

## 6. Reglas obligatorias a respetar (AGENTS.md)

1. **STDIO limpio:** ningún `console.log` en tests. Solo `console.error` si se necesita depurar.
2. **Separación de capas:** los tests de `mcp/tools/` solo prueban delegación al service; los tests de `application/services/` prueban lógica de negocio; ninguno mezcla ambas sin mock explícito.
3. **Fase 1A:** solo `projects`, `tasks`, `comments`, `history`. Nada de `topics`, `features`, `fixes`, `git`.
4. **Identificadores:** usar UUID + `shortKey`/`keyPrefix`, `deleted_at`, `version` en los datos de prueba.
5. **Verificación:** `npm run typecheck` después de **cada** archivo de test nuevo.
