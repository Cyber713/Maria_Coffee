// Menu: categories (read) and products (read for everyone, create/update/delete for admin).
import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db.js';
import { HttpError, validate, requireRole } from '../middleware.js';
import { verifyMxik } from '../services/tasnif.js';

const router = Router();
const admin = requireRole('admin');
const idParam = validate(z.object({ id: z.coerce.number().int().positive() }), 'params');

const columns = `id, name, description, price, category_id AS "categoryId", image_url AS "imageUrl",
  is_available AS "isAvailable", mxik, package_code AS "packageCode", mxik_name AS "mxikName"`;

router.get('/categories', async (req, res) => {
  const { rows } = await pool.query(`SELECT id, name FROM categories ORDER BY sort_order`);
  res.json(rows);
});

// ?all=1 (admin only) also returns hidden products
router.get('/products', async (req, res) => {
  const all = req.query.all === '1' && req.user?.role === 'admin';
  const { rows } = await pool.query(`SELECT ${columns} FROM products ${all ? '' : 'WHERE is_available'} ORDER BY category_id, price`);
  res.json(rows);
});

const productBody = validate(
  z.object({
    name: z.string().trim().min(2).max(80),
    description: z.string().trim().max(300).default(''),
    price: z.number().int().min(0).max(100_000_000), // tiyin
    categoryId: z.number().int().positive(),
    imageUrl: z.string().regex(/^\/img\/[\w-]+\.svg$/, 'Image must be /img/name.svg').default('/img/coffee.svg'),
    isAvailable: z.boolean().default(true),
    mxik: z.string().regex(/^\d{17}$/, 'MXIK must be 17 digits'),
    packageCode: z.string().regex(/^\d{1,12}$/, 'Package code must be digits'),
  }),
);

async function save(req, res, id) {
  const b = req.body;
  const mxikName = await verifyMxik(b.mxik, b.packageCode); // checked on tasnif.soliq.uz, 422 if wrong
  const values = [b.name, b.description, b.price, b.categoryId, b.imageUrl, b.isAvailable, b.mxik, b.packageCode, mxikName];
  try {
    const { rows } = id
      ? await pool.query(
          `UPDATE products SET name=$1, description=$2, price=$3, category_id=$4, image_url=$5, is_available=$6,
           mxik=$7, package_code=$8, mxik_name=$9 WHERE id=$10 RETURNING ${columns}`,
          [...values, id],
        )
      : await pool.query(
          `INSERT INTO products (name, description, price, category_id, image_url, is_available, mxik, package_code, mxik_name)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING ${columns}`,
          values,
        );
    if (!rows[0]) throw new HttpError(404, 'Product not found');
    res.status(id ? 200 : 201).json(rows[0]);
  } catch (err) {
    if (err.code === '23505') throw new HttpError(409, 'A product with this name already exists');
    if (err.code === '23503') throw new HttpError(422, 'Category does not exist');
    throw err;
  }
}

router.post('/products', admin, productBody, (req, res) => save(req, res));
router.put('/products/:id', admin, idParam, productBody, (req, res) => save(req, res, req.params.id));

router.delete('/products/:id', admin, idParam, async (req, res) => {
  try {
    const { rowCount } = await pool.query(`DELETE FROM products WHERE id = $1`, [req.params.id]);
    if (!rowCount) throw new HttpError(404, 'Product not found');
    res.status(204).end();
  } catch (err) {
    // order_items references it (ON DELETE RESTRICT): keep sales history, hide it instead
    if (err.code === '23503') throw new HttpError(409, 'This product was already ordered. Untick "On the menu" instead.');
    throw err;
  }
});

export default router;
