# Plan de finalización Fase 1 — devHub MVP

**Objetivo:** Cerrar el MVP definido en `docs/plan_proyecto_devHub.md` (Fases 1A, 2, 3 y 4 del plan v2.0), partiendo de que ya están implementados:

- Esquema BD (`projects`, `tasks`, `comments`, `history`, enums, FTS `search_vector`, `short_key`, `version`, `deleted_at`)
- Repositorios y servicios CRUD de `projects` y `tasks` (con auditoría transaccional, borrado lógico, bloqueo optimista)
- `src/mcp/server.ts`, `src/index.ts` (STDIO, cierre ordenado), `src/mcp/context.ts`, `src/mcp/errors.ts`
- Schemas Zod de proyectos y tareas, formateadores Markdown compactos, tests unitarios mockeados

> **Decisión:** No se implementan "restore normales" (sin control de versión). Todas las restauraciones usan `restoreWithOptimisticLock` con `expectedVersion`, siguiendo el mismo patrón que `softDeleteWithOptimisticLock` y `updateWithOptimisticLock`.

El plan se divide en **5 fases secuenciales y verificables**. Cada fase lista archivos concretos a crear o modificar siguiendo la arquitectura hexagonal (`domain/`, `application/`, `infrastructure/`, `mcp/`, `scripts/`, `tests/`), y su criterio de aceptación.

---

## Estado actual (baseline)

| Bloque | Ruta | Estado |
|--------|------|--------|
| Infraestructura | `docker-compose.yml`, `.env.example`, `drizzle.config.ts` | ✅ Hecho |
| Esquema BD 1A | `src/infrastructure/database/schema/{projects,tasks,comments,history,enums,index}.ts` | ✅ Hecho |
| Dominio | `src/domain/{enums,errors,types}.ts` | ✅ Hecho |
| Persistencia | `src/infrastructure/database/{connection,errors}.ts`, `src/infrastructure/repositories/{project,tasks,history,types}.ts` | ✅ Hecho |
| Aplicación | `src/application/services/{project,task}.service.ts` | ✅ Hecho (CRUD) |
| Servidor MCP | `src/mcp/{server,context,errors}.ts`, `src/index.ts` | ✅ Hecho |
| Tools MCP (10 aprox.) | `src/mcp/tools/{projects,tasks}.tools.ts` | ✅ Hecho (create/get/update/delete/list) |
| Schemas Zod | `src/mcp/schemas/{project,task,shared}.schema.ts` | ✅ Hecho |
| Formatters | `src/mcp/format/{project,task,format.utils}.ts` | ✅ Hecho |
| Tests unitarios | `tests/unit/{application,mcp}/...` | ✅ Hecho (mockeados) |

---

## Fase 0 — Baseline y Migraciones

**Propósito:** Verificar que el entorno de desarrollo está listo antes de escribir código nuevo.

### Archivos concretos a crear o modificar

| Acción | Archivo | Notas |
|--------|---------|-------|
| Verificar | `docker-compose.yml` | PostgreSQL 17, puerto `127.0.0.1:5432`, volumen `pgdata`, `restart: unless-stopped`. |
| Ejecutar migración | `drizzle.config.ts` | Ejecutar `npm run db:push` (o `db:migrate`) contra la BD en Docker para crear tablas, índices y enums. |
| Verificar tipos | `tsconfig.json` + todos los `src/**/*.ts` | Ejecutar `npm run typecheck` (`tsc --noEmit`). Debe terminar sin errores. |
| Verificar arranque | `src/index.ts`, `src/mcp/server.ts` | Ejecutar `node dist/index.js` (o `npm run dev`) y confirmar que el servidor STDIO se conecta y escucha sin escribir en `stdout`. |

### Criterio de aceptación (para cerrar Fase 0)

1. `docker compose up -d db` levanta PostgreSQL 17 en `127.0.0.1:5432`.
2. `npm run db:push` aplica el esquema contra el contenedor y las tablas `projects`, `tasks`, `comments`, `history` existen.
3. `npm run typecheck` finaliza con código de salida 0.
4. El servidor STDIO arranca, se conecta a la BD y no emite logs por `stdout` (solo por `stderr`).
5. Se puede insertar y leer un proyecto de prueba desde `psql` o Drizzle Studio.

---

## Fase 1 — Capa de Persistencia, Aplicación, Schemas Zod y Formatters pendientes

**Propósito:** Implementar la lógica de negocio y validación de las funcionalidades que faltan: comentarios, restauración lógica (solo con optimistic lock), búsqueda FTS, contexto de proyecto y priorización de tareas.

### 1.1 Comentarios (comments)

| Archivo | Tipo | Contenido esperado |
|---------|------|--------------------|
| `src/infrastructure/repositories/comment.repository.ts` | Crear | `createCommentRepo(comment, executor)`, `findCommentsByTaskId(taskId, executor)`, `softDeleteCommentRepo(id, executor)`. Repositorio Drizzle sobre tabla `comments`. |
| `src/application/services/comment.service.ts` | Crear | `createComment(input, actor)`, `addCommentToTask(taskIdOrKey, body, actor)`. Transacción: insertar comentario + `history` (acción `COMMENTED`). Opcional: actualizar `handoffNote` de la tarea si se pide. Validar que la tarea existe y no está borrada. |
| `src/mcp/schemas/comment.schema.ts` | Crear | `addCommentSchema` (Zod strict: `taskId` o `shortKey` exactamente uno, `body` texto no vacío, `handoffNote` opcional). Reutilizar `exactlyOneOf`, `pickIdentifier`, `nullable`. |
| `src/mcp/format/comment.format.ts` | Crear | `formatComment(comment)` y `formatCommentList(comments)` en Markdown compacto (autor, fecha, cuerpo). |

### 1.2 Restauración lógica (solo con `expectedVersion`)

> **No se implementan restauraciones sin control de versión.** Toda restauración usa `restoreWithOptimisticLock`, que verifica que la versión leída coincida con la actual en BD y que el registro siga borrado (`deleted_at IS NOT NULL`).

| Archivo | Tipo | Contenido esperado |
|---------|------|--------------------|
| `src/infrastructure/repositories/project.repository.ts` | Modificar | Añadir `restoreWithOptimisticLock(id, expectedVersion, executor)`: `deleted_at = NULL`, `version + 1`, `where version = expected AND deleted_at IS NOT NULL`. |
| `src/infrastructure/repositories/tasks.repository.ts` | Modificar | Añadir `restoreWithOptimisticLock(id, expectedVersion, executor)` igual que arriba para `tasks`. |
| `src/application/services/project.service.ts` | Modificar | Añadir `restoreProject(idOrKey, expectedVersion, actor)` con transacción + historial `RESTORED`. Regla de cascada controlada: restaurar un proyecto no resucita tareas que tenían `deleted_at` previo independiente. |
| `src/application/services/task.service.ts` | Modificar | Añadir `restoreTask(idOrKey, expectedVersion, actor)` con transacción + historial `RESTORED`. |
| `src/mcp/schemas/project.schema.ts` | Modificar | Añadir `restoreProjectSchema` (identificador + `expectedVersion`). |
| `src/mcp/schemas/task.schema.ts` | Modificar | Añadir `restoreTaskSchema` (identificador + `expectedVersion`). |

### 1.3 Búsqueda Full-Text (search_tasks)

| Archivo | Tipo | Contenido esperado |
|---------|------|--------------------|
| `src/infrastructure/repositories/tasks.repository.ts` | Modificar | Añadir `searchTasksRepository(query, projectId?, limit, executor)`: consulta contra `tasks.search_vector` usando `websearch_to_tsquery('spanish', $query)` y ordenación por `ts_rank(search_vector, query)`. Filtrar `deleted_at IS NULL` y `project_id` opcional. |
| `src/application/services/task.service.ts` | Modificar | Añadir `searchTasks(input, actor)` que llame al repositorio y devuelva tareas con score de relevancia. |
| `src/mcp/schemas/task.schema.ts` | Modificar | Añadir `searchTasksSchema` (Zod: `query` texto obligatorio, `projectId` / `projectKey` excluyentes, `limit`). |
| `src/mcp/format/task.format.ts` | Modificar | Añadir `formatSearchResults(tasks, query)` en Markdown: destacar coincidencias, mostrar `short_key`, título, proyecto, versión. |

### 1.4 Contexto y priorización

| Archivo | Tipo | Contenido esperado |
|---------|------|--------------------|
| `src/application/services/project.service.ts` | Modificar | Añadir `getProjectContext(idOrKey, actor)`: agrega proyecto, conteo de tareas por estado, última `handoffNote`, tareas bloqueadas (`status = BLOCKED`), historial reciente (últimos 5-10 entradas de `history`). |
| `src/application/services/task.service.ts` | Modificar | Añadir `getNextTasks(projectId?, limit, actor)`: selecciona tareas accionables (`status` en `TODO`, `IN_PROGRESS`, `IN_REVIEW`), excluyendo `BLOCKED`, ordenadas por `priority` (URGENT > HIGH > MEDIUM > LOW) y `created_at`. |
| `src/mcp/schemas/project.schema.ts` | Modificar | Añadir `getProjectContextSchema` (identificador opcional; si no se indica, contexto global). |
| `src/mcp/schemas/task.schema.ts` | Modificar | Añadir `getNextTasksSchema` (projectId/projectKey opcionales, limit). |
| `src/mcp/format/project.format.ts` | Modificar | Añadir `formatProjectContext(context)` en Markdown compacto. |
| `src/mcp/format/task.format.ts` | Modificar | Añadir `formatNextTasks(tasks)` en Markdown compacto. |

### Criterio de aceptación (para cerrar Fase 1)

1. `npm run typecheck` pasa sin errores tras añadir todo el código de esta fase.
2. Se puede crear un comentario en una tarea y verlo en `get_task` (comentarios e historial reciente incluidos).
3. Se puede restaurar una tarea y un proyecto borrados lógicamente (`deleted_at` vuelve a `NULL`), con registro en `history` y control de `expectedVersion`.
4. Restaurar un proyecto **no resucita** tareas que ya estaban borradas antes que el proyecto (regla de cascada controlada).
5. `search_tasks` devuelve resultados ordenados por relevancia (`ts_rank`) y filtra borrados.
6. `get_project_context` devuelve briefing compacto: estado, conteos, última `handoffNote`, tareas bloqueadas, historial reciente.
7. `get_next_tasks` devuelve tareas accionables ordenadas por prioridad, excluyendo `BLOCKED`.

---

## Fase 2 — Tools MCP faltantes y Registro en `src/mcp/server.ts`

**Propósito:** Exponer las nuevas capacidades como Tools MCP validadas con Zod, ejecutadas a través de `runTool` y registradas en el servidor.

### Archivos concretos a crear o modificar

| Archivo | Tipo | Contenido esperado |
|---------|------|--------------------|
| `src/mcp/tools/comments.tools.ts` | Crear | `registerCommentsTools(server)`: registrar `add_comment` (y opcionalmente `get_comments` si se decide). Usa `comment.service`, `comment.schema`, `comment.format`, `getActorContext`, `runTool`. |
| `src/mcp/tools/projects.tools.ts` | Modificar | Añadir registro de `restore_project` (schema `restoreProjectSchema`). |
| `src/mcp/tools/tasks.tools.ts` | Modificar | Añadir registro de `restore_task`, `search_tasks`, `get_next_tasks`. Usar `runTool` en todos los handlers. |
| `src/mcp/server.ts` | Modificar | Importar y llamar `registerCommentsTools(server)` dentro de `registerAllTools`. Asegurar que todas las tools del plan §7.1 están registradas: `create_project`, `get_project`, `update_project`, `delete_project`, `list_projects`, `restore_project`, `create_task`, `get_task`, `update_task`, `delete_task`, `restore_task`, `list_tasks`, `search_tasks`, `add_comment`, `get_project_context`, `get_next_tasks`. |
| `src/mcp/tools/tasks.tools.ts` (get_task) | Modificar | La salida de `get_task` debe incluir comentarios recientes e historial reciente de la tarea (formateados). |

### Criterio de aceptación (para cerrar Fase 2)

1. Todas las tools del núcleo (~11-15) están registradas en `src/mcp/server.ts` y visibles en MCP Inspector.
2. `add_comment` crea un comentario, registra historial y opcionalmente actualiza `handoffNote`.
3. `restore_task` y `restore_project` restauran borrados lógicos con `expectedVersion`.
4. `search_tasks`, `get_project_context` y `get_next_tasks` responden con Markdown compacto válido.
5. `get_task` incluye comentarios e historial reciente en su salida formateada.
6. Ninguna tool escribe en `stdout` (solo JSON-RPC); los errores se traducen a `[CODIGO] mensaje`.

---

## Fase 3 — Scripts operativos sobre Docker (seed, backup y restore)

**Propósito:** Herramientas operativas para pruebas rápidas y recuperación ante desastres, tal como exige el plan §8.4 y §13.

### Archivos concretos a crear

| Archivo | Tipo | Contenido esperado |
|---------|------|--------------------|
| `scripts/seed.ts` | Crear | Script idempotente con `tsx`: inserta proyectos de prueba (ej. `MCP`, `WEB`), tareas con distintos estados/prioridades, comentarios y historial. Usa `DATABASE_URL` del `.env`. No duplica datos si ya existen (usa `short_key` o `key_prefix` como clave de idempotencia). |
| `scripts/backup.sh` | Crear | Bash: `pg_dump` contra el contenedor `devhub-postgres`, comprime con `gzip`, guarda en `./backups/` con fecha (`devhub_backup_YYYYMMDD_HHMMSS.sql.gz`). Usa variables del `.env`. |
| `scripts/restore.sh` | Crear | Bash: recibe un archivo de backup, detiene conexiones si es necesario, `pg_restore` / `psql` contra un volumen Docker limpio y verifica que las tablas existen y contienen datos. |

### Criterio de aceptación (para cerrar Fase 3)

1. `npx tsx scripts/seed.ts` ejecuta sin errores y los datos son idempotentes (segunda ejecución no duplica).
2. `./scripts/backup.sh` genera un archivo `.sql.gz` válido en `./backups/`.
3. `./scripts/restore.sh <archivo>` restaura en un volumen Docker limpio y se puede consultar un proyecto/tarea restaurado.
4. Se documenta en el README cómo ejecutar cada script.

---

## Fase 4 — Tests de Integración contra PostgreSQL real y Contrato MCP/STDIO

**Propósito:** Pasar de tests unitarios mockeados a pruebas contra la BD real y validar el contrato STDIO (cero logs en `stdout`).

### Archivos concretos a crear o modificar

| Archivo | Tipo | Contenido esperado |
|---------|------|--------------------|
| `tests/unit/application/services/comment.service.test.ts` | Crear | Tests unitarios de `comment.service` (mockeados): creación con auditoría, actualización opcional de `handoffNote`, errores de dominio. |
| `tests/unit/mcp/tools/comments.tools.test.ts` | Crear | Tests unitarios de `add_comment` tool (servicio mockeado, `runTool` real). |
| `tests/unit/mcp/schemas/schemas.comment.test.ts` | Crear | Tests de validación Zod del schema de comentarios. |
| `tests/integration/seed.integration.test.ts` | Crear | Ejecutar `scripts/seed.ts` contra BD Docker real y verificar datos insertados. |
| `tests/integration/short-key.integration.test.ts` | Crear | Verificar unicidad de `short_key` y generación secuencial por proyecto. |
| `tests/integration/concurrency.integration.test.ts` | Crear | Dos actualizaciones simultáneas sobre la misma versión → segunda recibe `VERSION_CONFLICT`. |
| `tests/integration/audit.integration.test.ts` | Crear | Verificar atomicidad: ningún cambio de negocio sin registro en `history`; si falla history, se revierte todo. |
| `tests/integration/restore.integration.test.ts` | Crear | Borrado y restauración de tareas y proyectos; verificar que no se resucitan tareas previas al restaurar proyecto. |
| `tests/integration/fts.integration.test.ts` | Crear | Verificar relevancia de `search_tasks` (FTS con `websearch_to_tsquery` y `ts_rank`). |
| `tests/mcp/stdio-contract.test.ts` | Crear | Ejecutar el servidor compilado (`dist/index.js`) como proceso hijo, llamar a tools reales y verificar que `stdout` solo contiene JSON-RPC válido (cero líneas de log mezcladas). `stderr` puede contener logs. |

### Criterio de aceptación (para cerrar Fase 4)

1. `npm test` (o `vitest run`) pasa: todos los tests unitarios e integración están verdes.
2. Tests de integración contra PostgreSQL Docker real (no solo mockeados):
   - Unicidad de `short_key` respetada.
   - Concurrencia optimista: `VERSION_CONFLICT` detectado.
   - Atomicidad negocio + `history` verificada.
   - Borrado/restauración sin resucitar tareas previas.
   - `search_tasks` devuelve resultados relevantes.
3. Test de contrato STDIO: `stdout` del servidor compilado emite solo JSON-RPC válido; ningún log de Pino/custom mezcla en `stdout`.

---

## Fase 5 — Resources, Prompts y Documentación (README.md)

**Propósito:** Completar la experiencia MCP con Resources y Prompts (plan §7.3) y documentar la conexión de clientes.

### Archivos concretos a crear o modificar

| Archivo | Tipo | Contenido esperado |
|---------|------|--------------------|
| `src/mcp/resources/` | Crear | Registrar Resources: `project://{project_key}/overview`, `project://{project_key}/handoff`, `task://{short_key}`. Lectura únicamente, URI estable. |
| `src/mcp/prompts/` | Crear | Registrar Prompts: `revisar_proyecto`, `preparar_relevo`, `planificar_feature`. Plantillas reutilizables para el cliente. |
| `src/mcp/server.ts` | Modificar | Importar y registrar los recursos y prompts en `createMcpServer`. |
| `README.md` | Crear | Arquitectura del servidor, stack, comandos de desarrollo (`npm run dev`, `build`, `start`, `typecheck`, `test`), comandos Docker (`docker compose up -d db`, `down`, `logs`), comandos de backup/restore, y **guía exacta de conexión** para clientes MCP (Claude Desktop, Cursor, Opencode, VS Code) con su `MCP_CLIENT_NAME` (`claude-desktop`, `cursor`, `opencode`, `vscode`) y ejemplo de configuración de cliente. |

### Criterio de aceptación (para cerrar Fase 5)

1. Resources y Prompts aparecen en MCP Inspector y son invocables.
2. `README.md` existe y contiene:
   - Arquitectura y stack.
   - Comandos de desarrollo, Docker, migraciones y backup/restore.
   - Guía paso a paso para conectar al menos 4 clientes MCP con su `MCP_CLIENT_NAME`.
3. El MVP cumple la definición del plan §13: PostgreSQL en Docker, servidor STDIO sin logs en stdout, al menos dos clientes IA pueden compartir proyectos/tareas, `version` + historial atómicos, borrado lógico con restauración, búsqueda FTS, tests verdes, documentación de conexión y procedimiento de backup/restauración probado.

---

## Orden de ejecución recomendado

1. **Fase 0:** Levantar Docker, aplicar migraciones, `npm run typecheck`, verificar arranque STDIO.
2. **Fase 1:** Comentarios → Restauración (solo optimistic lock) → Búsqueda FTS → Contexto/Priorización. Verificar `typecheck` tras cada bloque.
3. **Fase 2:** Implementar y registrar tools en `server.ts` a medida que se crean (no dejar todo para el final).
4. **Fase 3:** Scripts `seed.ts`, `backup.sh`, `restore.sh`.
5. **Fase 4:** Tests unitarios nuevos, tests de integración contra Docker, test de contrato STDIO.
6. **Fase 5:** Resources, Prompts, `README.md`.

Cada fase debe cerrarse con su criterio de aceptación antes de pasar a la siguiente.
