import { z } from 'zod';
import pool from '../config/db.js';
import { success } from '../utils/response.js';

// --------------- Validation Schemas ---------------

export const createCategorySchema = z.object({
  name: z.string().min(1, 'Category name is required').max(100),
  icon: z.string().max(50).optional(),
});

export const categoryIdParamSchema = z.object({
  id: z.coerce.number().int().positive('Invalid category ID'),
});

// --------------- Controllers ---------------

/**
 * GET /api/categories
 * Returns system presets (is_system = TRUE) alongside user's custom categories.
 */
export async function getCategories(req, res, next) {
  try {
    const [categories] = await pool.execute(
      `SELECT id, user_id, name, icon, is_system, created_at
       FROM categories
       WHERE (user_id IS NULL AND is_system = TRUE) OR user_id = ?
       ORDER BY is_system DESC, name ASC`,
      [req.user.id],
    );

    return success(res, { categories });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/categories
 * Creates a custom category owned by the authenticated user.
 */
export async function createCategory(req, res, next) {
  try {
    const { name, icon } = req.body;

    // Check if category with same name already exists for this user or in system presets
    const [existing] = await pool.execute(
      `SELECT id FROM categories
       WHERE LOWER(name) = LOWER(?) AND ((user_id IS NULL AND is_system = TRUE) OR user_id = ?)`,
      [name, req.user.id],
    );

    if (existing.length > 0) {
      return res.status(409).json({
        success: false,
        error: {
          message: 'A category with this name already exists.',
          code: 'CATEGORY_EXISTS',
        },
      });
    }

    const [result] = await pool.execute(
      `INSERT INTO categories (user_id, name, icon, is_system)
       VALUES (?, ?, ?, FALSE)`,
      [req.user.id, name, icon || null],
    );

    const [rows] = await pool.execute(
      `SELECT id, user_id, name, icon, is_system, created_at
       FROM categories WHERE id = ?`,
      [result.insertId],
    );

    return success(res, { category: rows[0] }, 201);
  } catch (err) {
    next(err);
  }
}

/**
 * DELETE /api/categories/:id
 * Deletes a user's custom category. System categories cannot be deleted.
 */
export async function deleteCategory(req, res, next) {
  try {
    const categoryId = req.params.id;

    const [rows] = await pool.execute(
      `SELECT id, user_id, is_system FROM categories WHERE id = ?`,
      [categoryId],
    );

    if (rows.length === 0 || (rows[0].user_id !== req.user.id && !rows[0].is_system)) {
      return res.status(404).json({
        success: false,
        error: {
          message: 'Category not found.',
          code: 'NOT_FOUND',
        },
      });
    }

    if (rows[0].is_system) {
      return res.status(403).json({
        success: false,
        error: {
          message: 'System preset categories cannot be deleted.',
          code: 'FORBIDDEN',
        },
      });
    }

    await pool.execute(
      `DELETE FROM categories WHERE id = ? AND user_id = ?`,
      [categoryId, req.user.id],
    );

    return success(res, { message: 'Category deleted successfully.' });
  } catch (err) {
    next(err);
  }
}
