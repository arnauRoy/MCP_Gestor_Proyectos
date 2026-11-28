export function isUniqueViolation(error: unknown): boolean {
  let current: unknown = error;

  for (let depth = 0; depth < 5; depth += 1) {
    if (current === null || typeof current !== 'object') {
      return false;
    }

    if ((current as { code?: unknown }).code === '23505') {//Codigo de error de uniqueValidation de posgre
      return true;//comprueba si en esta anidacion esta code
    }

    current = (current as { cause?: unknown }).cause;//si no lo encuentra salta a la siguiente anidacion del objeto
  }

  return false;
}