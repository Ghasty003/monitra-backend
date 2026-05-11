import type { Request, Response, NextFunction } from "express";
import { ZodSchema, ZodError } from "zod";

// -------------------------------------------------------
// Zod validation middleware factory
//
// Usage:
//   router.post('/register', validate(registerSchema), handler)
//
// Validates req.body against the given schema.
// On failure returns 400 with structured field errors.
// On success, replaces req.body with the parsed (typed) value.
// -------------------------------------------------------

export function validate(schema: ZodSchema) {
  return (req: Request, res: Response, next: NextFunction): void => {
    try {
      req.body = schema.parse(req.body);
      next();
    } catch (err) {
      if (err instanceof ZodError) {
        res.status(400).json({
          error: "Validation failed",
          issues: err.issues.map((e) => ({
            path: e.path.join("."),
            message: e.message,
          })),
        });
        return;
      }
      next(err);
    }
  };
}
