# Contexto y reglas del proyecto

Estamos construyendo un servidor MCP local en TypeScript para gestionar proyectos y tareas con PostgreSQL (en Docker), Drizzle ORM y Zod. La arquitectura completa está en `docs/plan_proyecto_devHub`.

## Perfil del desarrollador
- Domina SQL, pero está aprendiendo MCP, Drizzle, Zod y refrescando TypeScript.
- Antes de escribir código complejo, explica brevemente el "por qué" en español claro.
- Trabaja siempre en pasos pequeños y verificables.

## Reglas técnicas obligatorias
1. **STDIO limpio:** NUNCA uses `console.log()` en el código del servidor MCP. Todos los logs deben ir a `stderr` (usando `pino` o `console.error`).
2. **Separación de capas:** La lógica de negocio va en `src/application/`, Drizzle en `src/infrastructure/` y las tools MCP en `src/mcp/`. Las tools solo validan con Zod y llaman a servicios.
3. **MVP por fases:** Empieza SOLO por la Fase 1A (`projects`, `tasks`, `comments`, `history`). No crees tablas de `topics`, `features`, `fixes` ni Git todavía.
4. **Identificadores:** Las tareas usan UUID interno + `short_key` legible (ej. `MCP-1`), borrado lógico (`deleted_at`) y control de versión (`version`).
5. **Verificación:** Después de cada cambio en TypeScript, comprueba tipos (`npm run typecheck`) antes de dar la tarea por terminada.
